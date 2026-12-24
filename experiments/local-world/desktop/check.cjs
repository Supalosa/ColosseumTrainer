const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const assert = require('node:assert/strict')

async function check() {
  const browser = await chromium.launch({args:['--enable-unsafe-swiftshader']})
  try {
    const page = await browser.newPage({viewport:{width:1250, height:830}})
    const origin = 'http://127.0.0.1:8128'
    const local = new Set()
    const unexpected = []
    await page.context().route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.origin === origin) local.add(url.pathname)
      else if (url.origin !== 'https://cjrtnc.leaningtech.com') {
        unexpected.push(url.href)
        return route.abort()
      }
      return route.continue()
    })
    page.on('websocket', s => unexpected.push(s.url()))
    page.on('pageerror', e => unexpected.push(e.message))
    page.on('console', m => {
      if (m.text().startsWith('[desktop]')) console.log(m.text())
      if (/Client error|Unable to start plugin|Exception in thread|Assertion failed/.test(m.text()))
        unexpected.push(m.text().slice(0, 300))
    })
    await page.goto(origin + '/desktop.html')
    const status = page.locator('#status')
    const read = () => status.getAttribute('title')
    const waitFor = async (pattern, timeout=15000) => {
      try {
        await page.waitForFunction(re => {
          const el = document.querySelector('#status')
          return el.textContent.startsWith('Failed') || new RegExp(re).test(el.title)
        }, pattern.source, {timeout})
      } catch (err) {
        console.error(await status.textContent(), await read(), unexpected)
        if (process.env.SCREENSHOT) await page.screenshot({path:process.env.SCREENSHOT+'-error.png'})
        throw err
      }
      const result = await read()
      console.log(result)
      assert.match(result, pattern)
      return result
    }
    const cycle = text => Number(text.match(/cycle=(\d+)/)[1])
    const advance = async () => {
      const start = cycle(await read())
      await page.waitForFunction(start =>
        Number(document.querySelector('#status').title.match(/cycle=(\d+)/)[1]) > start+50,
        start, {timeout:15000})
      assert.match(await read(), /^LOGIN_SCREEN .*screen=0 settings=true/)
    }
    await waitFor(/^LOGIN_SCREEN .*cache=[1-9]\d* plugins=17 screen=0 settings=true/, 150000)
    for (const file of ['/desktop/cache.pack','/client-1.13.1.jar','/injected-client-1.13.1.jar'])
      assert(local.has(file), 'Missing ' + file)
    for (const file of ['/server.js','/native.jar','/viewport.js','/three.module.min.js'])
      assert(!local.has(file), 'Unexpected ' + file)
    // The state changes before the first title frame reaches the X11 display.
    await advance()
    if (process.env.SCREENSHOT) await page.screenshot({path:process.env.SCREENSHOT+'.png'})

    // Fixed-size X11 display. Exercise Existing User and Enter without providing
    // credentials, then switch to Notes and back through the RuneLite toolbar.
    await page.mouse.click(570,485)
    await page.keyboard.press('Enter')
    await advance()
    await page.mouse.click(1132,259)
    await waitFor(/^LOGIN_SCREEN .*screen=0 settings=false/)
    if (process.env.SCREENSHOT) await page.screenshot({path:process.env.SCREENSHOT+'-notes.png'})
    await page.mouse.click(1132,207)
    await waitFor(/^LOGIN_SCREEN .*screen=0 settings=true/)
    assert.deepEqual(unexpected, [])
  } finally {
    await browser.close()
  }
}

check().catch(err => {
  console.error(err)
  process.exitCode = 1
})
