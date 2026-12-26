// Unlike the interaction test, leave Chromium's HTTP cache enabled. Observe
// local asset requests directly so a cache hit cannot mask another download.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const assert = require('node:assert/strict')

async function main() {
  const browser = await chromium.launch({channel:process.env.CHROME_CHANNEL,args:['--enable-unsafe-swiftshader']})
  try {
    const page = await browser.newPage()
    const origin = 'http://127.0.0.1:8128'
    const url = new URL('/desktop.html?setup=skip',origin)
    if (process.argv.includes('--js')) url.searchParams.set('wasmGC','0')
    if (process.argv.includes('--wasmgc')) url.searchParams.set('wasmGC','1')
    const mode = process.argv.find(arg=>arg.startsWith('--plugins='))?.slice(10)
    if (mode) url.searchParams.set('plugins',mode)
    const seen = new Set()
    const unexpected = []
    const startupPages = []
    page.on('pageerror',error=>unexpected.push(error.message))
    let warm = false
    page.on('request', req => {
      const url = new URL(req.url())
      if (url.origin !== origin) {
        if (url.origin !== 'https://cjrtnc.leaningtech.com') unexpected.push(req.url())
        return
      }
      if (!/\.jar$|\/cache\.(idx|pack|seed)$/.test(url.pathname)) return
      const key = url.pathname+' '+(req.headers().range || '')
      if (!warm && url.pathname==='/desktop/cache.pack') {
        const start = Number(req.headers().range.match(/^bytes=(\d+)-/)[1])
        startupPages.push(start)
        assert(!seen.has(key),'Duplicate page during startup: '+key)
      }
      // New parts of the world can still cause first-time pack reads.
      if (warm && seen.has(key)) unexpected.push(key)
      if (!warm) seen.add(key)
    })
    page.on('websocket', s => unexpected.push(s.url()))
    async function start() {
      if (warm) await page.reload({waitUntil:'commit'})
      else await page.goto(url.href,{waitUntil:'commit'})
      const label = page.locator('#status')
      await page.waitForFunction(() => {
        const status = document.querySelector('#status')
        return status && (status.dataset.state==='Failed' ||
          !document.querySelector('#loading'))
      }, null, {timeout:300000})
      const result = await label.evaluate(el => ({
        state:el.dataset.state, status:el.title, message:el.textContent, seconds:(performance.now()/1000).toFixed(1),
        ...JSON.parse(el.dataset.assets || '{}'), preload:JSON.parse(el.dataset.preload || 'null')
      }))
      const {status,...summary} = result
      console.log(warm ? 'Reload' : 'First visit', summary)
      assert.equal(result.state,'LOGGED_IN',result.message)
      assert.match(status,/^LOGGED_IN .*gpu=true ready=true root=548 .*controls=true .*rendered=true/)
      if (!mode && !process.argv.includes('--wasmgc')) assert.match(status,/ plugins=130 /)
      if (mode==='none') assert.match(status,/ plugins=1 .*settings=false /)
      if (mode==='full') assert.match(status,/ plugins=130 /)
      return result
    }
    const cold = await start()
    assert(cold.fetched>0 && cold.hits===0)
    const manifest = await page.evaluate(()=>fetch('/desktop/assets.json').then(r=>r.json()))
    if (process.argv.includes('--pages')) {
      console.log('Index',manifest.files['desktop/cache.idx'],'page size',manifest.pageSize)
      console.log('Pages',startupPages.map(start=>start/manifest.pageSize).join(','))
    }
    const total=manifest.preload.pages.length
    assert.deepEqual(cold.preload,{done:total,total,failed:0})
    if (total) {
      const fetched=new Set(startupPages.map(start=>start/manifest.pageSize))
      for(const page of manifest.preload.pages) assert(fetched.has(page),'Missing preload page '+page)
      const requests = [...seen]
      const seed = requests.findIndex(key=>key.startsWith('/desktop/cache.seed '))
      const pack = requests.findIndex(key=>key.startsWith('/desktop/cache.pack '))
      assert(pack>=0 && pack<seed,'Expected page warmup before Java requested the seed')
    }
    for (const file of ['/desktop/client-1.13.10.jar','/desktop/injected-client-1.13.10.jar','/desktop/cache.seed','/desktop/cache.pack'])
      assert([...seen].some(key=>key.startsWith(file+' ')), 'Missing '+file)
    // Allow the first visible player models and the initial map to settle.
    await page.waitForTimeout(7000)
    warm=true
    const reload = await start()
    assert.deepEqual(reload.preload,cold.preload)
    assert(reload.hits>0 && reload.reused>0)
    assert.deepEqual(unexpected,[])
  } finally {
    await browser.close()
  }
}
main().catch(err => { console.error(err); process.exitCode=1 })
