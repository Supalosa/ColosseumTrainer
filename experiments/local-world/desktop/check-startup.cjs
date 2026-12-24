// Unlike the interaction test, leave Chromium's HTTP cache enabled. Observe
// local asset requests directly so a cache hit cannot mask another download.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const assert = require('node:assert/strict')

async function main() {
  const browser = await chromium.launch({args:['--enable-unsafe-swiftshader']})
  try {
    const page = await browser.newPage()
    const origin = 'http://127.0.0.1:8128'
    const seen = new Set()
    const unexpected = []
    let warm = false
    page.on('request', req => {
      const url = new URL(req.url())
      if (url.origin !== origin) {
        if (url.origin !== 'https://cjrtnc.leaningtech.com') unexpected.push(req.url())
        return
      }
      if (!/\.jar$|\/cache\.(idx|pack|seed)$/.test(url.pathname)) return
      const key = url.pathname+' '+(req.headers().range || '')
      // New parts of the world can still cause first-time pack reads.
      if (warm && seen.has(key)) unexpected.push(key)
      if (!warm) seen.add(key)
    })
    page.on('websocket', s => unexpected.push(s.url()))
    async function start() {
      if (warm) await page.reload({waitUntil:'commit'})
      else await page.goto(origin+'/desktop.html',{waitUntil:'commit'})
      const label = page.locator('#status')
      await page.waitForFunction(() => {
        const status = document.querySelector('#status')
        return status && (status.dataset.state==='Failed' ||
          /^LOGGED_IN .*gpu=true ready=true root=548 /.test(status.title))
      }, null, {timeout:300000})
      const result = await label.evaluate(el => ({
        state:el.dataset.state, message:el.textContent, seconds:(performance.now()/1000).toFixed(1),
        ...JSON.parse(el.dataset.assets || '{}')
      }))
      console.log(warm ? 'Reload' : 'First visit', result)
      assert.equal(result.state,'LOGGED_IN',result.message)
      return result
    }
    const cold = await start()
    assert(cold.fetched>0 && cold.hits===0)
    for (const file of ['/client-1.13.1.jar','/injected-client-1.13.1.jar','/desktop/cache.seed','/desktop/cache.pack'])
      assert([...seen].some(key=>key.startsWith(file+' ')), 'Missing '+file)
    // Allow the first visible player models and the initial map to settle.
    await page.waitForTimeout(7000)
    warm=true
    const reload = await start()
    assert(reload.hits>0 && reload.reused>0)
    assert.deepEqual(unexpected,[])
  } finally {
    await browser.close()
  }
}
main().catch(err => { console.error(err); process.exitCode=1 })
