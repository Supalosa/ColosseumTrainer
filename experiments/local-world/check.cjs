const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const assert = require('node:assert/strict')

async function check() {
  const browser = await chromium.launch({args: ['--enable-unsafe-swiftshader']})
  try {
    const page = await browser.newPage({viewport: {width: 1050, height: 690}})
    page.on('pageerror', console.error)
    page.on('console', msg => {
      if (/Exception|Error/.test(msg.text())) console.error(msg.text())
    })
    await page.goto('http://127.0.0.1:8128/webgl.html')
    const log = page.locator('#log')
    await page.waitForFunction(() => document.querySelector('#log').dataset.state ||
      document.querySelector('#log').textContent.startsWith('Stopped'), null, { timeout: 90000 })
    const state = async () => (await log.getAttribute('data-state'))?.split(',')
    const changed = async (field, previous) => {
      await page.waitForFunction(([field, previous]) =>
        document.querySelector('#log').dataset.state.split(',')[field] !== previous,
        [field, previous], {timeout: 6000})
    }
    assert.equal((await state())?.[1], '100', await log.innerText())
    for (const [id, expected] of [['hit', '88'], ['heal', '100']]) {
      const before = await state()
      await page.click('#' + id)
      await changed(1, before[1])
      assert.equal((await state())[1], expected)
      assert.ok(Number((await state())[0]) > Number(before[0]))
    }
    console.log('Health and ticks passed')
    await page.mouse.click(1025, 150)
    await changed(4, 'false')
    await page.mouse.click(520, 430)
    await changed(2, '1')
    await page.waitForSelector('#arena[data-pose=walking]')
    console.log('Plugin toggle and movement passed')
    const camera = () => page.locator('#arena').getAttribute('data-camera')
    const before = await camera()
    await page.mouse.down({button: 'right'})
    await page.mouse.move(610, 390, {steps: 4})
    await page.mouse.up({button: 'right'})
    await page.waitForFunction(prev => document.querySelector('#arena').dataset.camera !== prev, before)
    const rotated = await camera()
    await page.mouse.wheel(0, -180)
    await page.waitForFunction(prev => document.querySelector('#arena').dataset.camera.split(',')[2] !== prev,
      rotated.split(',')[2])
    console.log('Orbit and zoom passed')
    if (process.env.SCREENSHOT) await page.screenshot({path: process.env.SCREENSHOT})
    await page.mouse.click(890, 105)
    await page.waitForTimeout(500)
    for (const key of "tile") await page.keyboard.press(key, {delay: 120})
    await page.waitForTimeout(1000)
    await page.mouse.click(1025, 150)
    await page.waitForTimeout(1200)
    assert.equal((await state())[4], "true", "Search should have filtered out Coordinates")
  } finally {
    await browser.close()
  }
}

check().catch(error => {
  console.error(error)
  process.exitCode = 1
})
