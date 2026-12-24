const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const assert = require('node:assert/strict')

async function check() {
  const forced = process.argv.includes('--force')
  const browser = await chromium.launch({args:['--enable-unsafe-swiftshader']})
  try {
    const page = await browser.newPage({viewport:{width:1050,height:690}})
    const errors = []
    let devices = 0
    page.on('pageerror', e => errors.push(e.message))
    page.on('console', m => {
      if (/Assertion failed|Error starting GPU/.test(m.text())) errors.push(m.text())
      if (/Using device:/.test(m.text())) devices++
      if (/GpuPlugin|Exception/.test(m.text())) console.log(m.text())
    })
    await page.addInitScript(() => { window.runGpuDiagnostic = true })
    await page.goto('http://127.0.0.1:8128/' + (forced ? '?gpu=force' : ''))
    const wait = async (pattern, frames=0) => {
      const state = await page.waitForFunction(([re,min]) => {
        const el = document.querySelector('#status')
        if (el.textContent.startsWith('Failed')) throw new Error(el.textContent)
        const s = el.dataset.engine || ''
        return new RegExp(re).test(s) && Number(s.match(/frames=(\d+)/)?.[1]) >= min && s
      },[pattern.source,frames],{timeout:90000})
      const s = await state.jsonValue()
      console.log(s)
      return {frames:Number(s.match(/frames=(\d+)/)[1]),blits:Number(s.match(/blits=(\d+)/)[1])}
    }
    const toggle = () => page.mouse.click(1025,223)
    const layer = page.locator('#display canvas.cjSwapped + canvas[style*="pointer-events: none"]')
    if (!forced) await wait(/starts=5 stops=0 .*gpu=off/,2)
    for (let i=0; i<(forced?1:2); i++) {
      if (!forced) await toggle()
      const on = new RegExp('starts='+(6+i)+' stops='+i+' .*gpu=on')
      const first = await wait(on)
      if (forced) {
        assert.match(await page.locator('#status').innerText(),/GPU locked/)
        await toggle()
      }
      if (!i) {
        await page.mouse.click(525,410)
        await wait(/tile=[2-9],.*gpu=on/)
      }
      assert.equal((await wait(on,first.frames+12)).blits,first.blits)
      assert(await layer.isVisible())
      if (process.env.SCREENSHOT) await page.screenshot({path:process.env.SCREENSHOT+'-gpu'+i+'.png'})
      if (forced) break
      await toggle()
      const off = new RegExp('starts='+(6+i)+' stops='+(1+i)+' .*gpu=off')
      const back = await wait(off)
      const later = await wait(off,back.frames+45)
      assert(later.blits > back.blits)
      assert(await layer.isHidden())
    }
    assert.equal(devices,1)
    assert.deepEqual(errors,[])
  } finally { await browser.close() }
}
check().catch(e=>{console.error(e);process.exitCode=1})
