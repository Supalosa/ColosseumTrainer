const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const assert = require('node:assert/strict')

async function check() {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({viewport: {width:1050, height:690}})
    const requests = []
    const blocked = []
    let offline = false
    await page.context().route('**/*', route => {
      const url = new URL(route.request().url())
      if (offline) return route.abort("internetdisconnected")
      if (['http://127.0.0.1:8128','https://cjrtnc.leaningtech.com'].includes(url.origin)) {
        requests.push(url.href)
        return route.continue()
      }
      blocked.push(url.href)
      return route.abort()
    })
    page.on('websocket', socket => blocked.push(socket.url()))
    page.on('pageerror', console.error)
    page.on('console', m => { if (/Exception|Error/.test(m.text())) console.log(m.text()) })
    await page.goto('http://127.0.0.1:8128/native.html')
    const status = page.locator('#status')
    const read = () => status.evaluate(el => el.dataset.engine || el.textContent)
    const wait = async pattern => {
      await page.waitForFunction(re => {
        const el = document.querySelector('#status')
        return el.textContent.startsWith('Failed') || new RegExp(re).test(el.dataset.engine)
      }, pattern.source, {timeout:90000})
      const state = await read()
      console.log(state)
      assert.match(state,pattern)
    }
    await wait(/blits=[1-9].*draws=[1-9].*tile=1,-6/)
    assert(requests.some(url => url.endsWith('/region.pack')))
    assert(!requests.some(url => /three\.module|viewport\.js|scene\.bin/.test(url)))
    if (process.env.SCREENSHOT) await page.screenshot({path:process.env.SCREENSHOT+'.png'})
    await wait(/starts=5 stops=0 fps=true overlay=true/)
    // Toggle the stock FPS Control plugin twice to catch leaked registrations.
    for (let i = 1; i <= 2; i++) {
      await page.mouse.click(1025,173)
      await wait(new RegExp('starts=' + (4+i) + ' stops=' + i + ' fps=false overlay=false'))
      await page.mouse.click(1025,173)
      await wait(new RegExp('starts=' + (5+i) + ' stops=' + i + ' fps=true overlay=true'))
    }
    assert(requests.some(url => url.endsWith('/server.js')))
    offline = true
    await page.context().setOffline(true)
    await wait(/actor=6080,7488 .*hp=99 prayer=99 melee=false food=4/)
    await page.click('#hit')
    await wait(/hp=87 /)
    await page.click('#pray')
    await wait(/melee=true/)
    await page.click('#heal')
    await wait(/hp=99 .*melee=true food=3/)
    await wait(/prayer=9[0-8] melee=true/)
    await page.click('#pray')
    await wait(/melee=false food=3/)
    await page.mouse.click(525,410)
    await wait(/tile=[2-9],/)
    // East and two southeast steps. The native actor reaches the centre only
    // after intermediate positions, independently of the path head.
    await wait(/actor=(?!6080,|6464,)6[0-4]\d\d,/)
    await wait(/tile=4,-4 .*actor=6464,7232 /)
    assert.deepEqual(blocked,[])
    await page.mouse.click(1025,149)
    await page.mouse.move(440,365)
    await page.mouse.down({button:'right'})
    await page.mouse.move(492,390,{steps:4})
    await page.mouse.up({button:'right'})
    await wait(/camera=[1-9]/)
    await page.mouse.wheel(0,-120)
    await wait(/camera=\d+,\d+,(?!1950)\d+/)
    if (process.env.SCREENSHOT) await page.screenshot({path:process.env.SCREENSHOT+'-move.png'})
  } finally { await browser.close() }
}
check().catch(error => {console.error(error);process.exitCode=1})
