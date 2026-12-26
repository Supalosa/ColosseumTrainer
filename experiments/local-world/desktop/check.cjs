const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const assert = require('node:assert/strict')

// Record worker send times separately from intervals reported at the
// client's end-of-tick event. Slow hosts can skip a status sample.
async function checkTicks(page) {
  const server = page.workers().find(w=>w.url().includes('/server.js'))
  assert(server)
  await server.evaluate(()=>{
    const send = self.postMessage.bind(self)
    self.sentTicks = []
    self.postMessage = (...args)=>{
      self.sentTicks.push(performance.now())
      send(...args)
    }
  })
  await page.evaluate(()=>{
    const label = document.querySelector('#status')
    const samples = window.tickSamples = []
    const observer = new MutationObserver(()=>{
      const match = /server=(\d+) .*tickMs=(\d+)/.exec(label.title)
      if (match && samples.at(-1)?.id !== +match[1]) samples.push({id:+match[1],ms:+match[2]})
      if (samples.length >= 41) observer.disconnect()
    })
    observer.observe(label,{attributes:true,attributeFilter:['title']})
  })
  await page.waitForFunction(()=>window.tickSamples.length >= 41,null,{timeout:90000})
  const client = await page.evaluate(()=>window.tickSamples.slice(1).map(t=>t.ms))
  const sent = await server.evaluate(()=>self.sentTicks)
  const worker = sent.slice(1).map((t,i)=>t-sent[i])
  for (const [name,times] of [['worker',worker],['client',client]]) {
    const errors = times.map(t=>Math.abs(t-600)).sort((a,b)=>a-b)
    console.log(name,{samples:times.length,min:Math.min(...times),max:Math.max(...times),
      mean:times.reduce((a,b)=>a+b,0)/times.length,p95Error:errors[Math.ceil(times.length*.95)-1]})
  }
  assert.ok(worker.length >= 38)
  assert.ok(Math.abs((sent.at(-1)-sent[0])/worker.length-600)<10,'Worker drifted from 600 ms')
  assert.ok(client.every(ms=>ms>=300),'Queued snapshots were delivered too close together')
}

async function check() {
  const wasmGC = process.argv.includes('--wasmgc')
  const lite = process.argv.includes('--lite') || (wasmGC && !process.argv.includes('--full'))
  const obligator = process.argv.includes('--obligator')
  const combat = process.argv.includes('--combat')
  const audio = process.argv.includes('--audio')
  const title = process.argv.includes('--title')
  const waves = !title && (process.argv.includes('--sidebar') || obligator || audio || combat || lite || process.argv.includes('--waves'))
  const browser = await chromium.launch({ignoreDefaultArgs:audio ? ['--mute-audio'] : [],args:['--enable-unsafe-swiftshader']})
  const page = await browser.newPage({viewport:{width:1250, height:830}})
  if (audio) await page.addInitScript(() => {
    // Sample the actual signal sent to the device, including the client's gain.
    window.peak = 0
    const connect = AudioNode.prototype.connect
    AudioNode.prototype.connect = function(destination,...args) {
      if (destination instanceof AudioDestinationNode) {
        const meter = this.context.createAnalyser()
        meter.fftSize = 8192
        connect.call(this,meter)
        const samples = new Float32Array(meter.fftSize)
        setInterval(() => {
          if (meter.context.state !== 'running') return
          meter.getFloatTimeDomainData(samples)
          for (const sample of samples) window.peak = Math.max(window.peak,Math.abs(sample))
        },50)
      }
      return connect.call(this,destination,...args)
    }
  })
  const status = page.locator('#status')
  const read = () => status.getAttribute('title')
  const unexpected = []
  const capture = async suffix => {
    if (process.env.SCREENSHOT)
      await page.screenshot({path:process.env.SCREENSHOT+suffix+'.png'})
  }
  try {
    const origin = 'http://127.0.0.1:8128'
    const local = new Set()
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
      if(m.text().includes('cache disabled')) unexpected.push(m.text())
      if (/MalformedURLException|Error initializing sound engine|Client error|Unable to start plugin|Error instantiating plugin|Uncaught exception in event subscriber|Exception in thread|Assertion failed/.test(m.text()))
        unexpected.push(m.text().slice(0, 300))
    })
    const url = new URL('/desktop.html?setup=skip', origin)
    if (process.argv.includes('--flare')) url.searchParams.set('solarFlare','1')
    if (title) url.searchParams.set('title','1')
    else if (!waves) url.searchParams.set('roam','1')
    if (wasmGC) url.searchParams.set('wasmGC','1')
    if (combat) url.searchParams.set('plugins','combat')
    else if (!wasmGC && lite) url.searchParams.set('plugins','lite')
    else if (wasmGC && !lite) url.searchParams.set('plugins','full')
    if (lite || combat) url.searchParams.set('profile','1')
    if (combat) url.searchParams.set('uncapped','1')
    await page.goto(url.href)
    const waitFor = async (pattern, timeout=25000) => {
      await page.waitForFunction(re => {
        const el = document.querySelector('#status')
        return el.dataset.state === 'Failed' || new RegExp(re).test(el.title)
      }, pattern.source, {timeout})
      const result = await read()
      console.log(result)
      assert.match(result, pattern)
    }
    const state = title ? /^LOGIN_SCREEN .*screen=0 settings=true gpu=true/
      : /^LOGGED_IN .*settings=true gpu=true ready=true root=548/
    const advance = async () => {
      const start = Number((await read()).match(/cycle=(\d+)/)[1])
      await page.waitForFunction(start =>
        Number(document.querySelector('#status').title.match(/cycle=(\d+)/)[1]) > start+50,
        start, {timeout:25000})
      assert.match(await read(), state)
    }
    await waitFor(state, 300000)
    assert.match(await read(), combat ? /cache=[1-9]\d* plugins=23 smoothing=false/ :
      lite ? /cache=[1-9]\d* plugins=19 smoothing=false/ :
      /cache=[1-9]\d* plugins=130 smoothing=false/)
    for (const file of ['/desktop/cache.pack','/desktop/client-1.13.10.jar','/desktop/injected-client-1.13.10.jar'])
      assert(local.has(file), 'Missing ' + file)
    for (const file of ['/native.jar','/region.pack','/player.bin','/desktop/renderer.mjs'])
      assert(!local.has(file), 'Unexpected ' + file)
    assert.equal(local.has('/server.js'), !title)
    if (waves) {
      if (lite || combat) {
        await waitFor(/phase=waiting .*timing=\d+ FPS .*p95 .*wave 10 waiting/,120000)
        await page.waitForFunction(() => document.querySelector('#gpu').title.includes('wave 10 waiting'))
        assert.match(await page.locator('#gpu').textContent(), /^RuneLite GPU · \d+ FPS/)
        const sample = await page.evaluate(() => window.fortisFrames.at(-1))
        const hooks = sample.match(/After scene \(ms\): scene hooks ([\d.]+), overhead hooks ([\d.]+), interface hooks ([\d.]+), layer hooks ([\d.]+), top hooks ([\d.]+), widget pass ([\d.]+), other ([\d.]+)/)
        assert.ok(hooks, sample)
        const parts = hooks.slice(1).map(Number)
        assert.ok(parts.slice(0, 5).some(ms => ms > 0), sample)
        const afterScene = Number(sample.match(/after scene ([\d.]+)/)[1])
        assert.ok(Math.abs(parts.reduce((a,b) => a+b) - afterScene) < 0.004, sample)
        const overlays = sample.match(/Scene overlays \(ms\) ([^·]+)/)
        assert.ok(overlays, sample)
        const costs = [...overlays[1].matchAll(/ ([\d]+\.\d{3})/g)].map(m => Number(m[1]))
        assert.ok(costs.length > 0 && costs.reduce((a,b) => a+b) <= parts[0] + 0.001 * costs.length, sample)
        assert.match(sample, /GPU config: unlock .*target .*sync /)
        assert.match(sample, /WebGL · .+/)
        if (/SwiftShader/i.test(sample))
          assert.match(await page.locator('#gpu').textContent(), /Software WebGL/)
        assert.doesNotMatch(sample, /target removed/)
      }
      if (process.argv.includes('--ticks')) {
        await waitFor(/server=[1-9]\d+ .*tickMs=/,60000)
        await checkTicks(page)
        assert.deepEqual(unexpected, [])
        if (!obligator) return
      }
      const click = async (x,y) => {
        await page.mouse.move(x,y,{steps:4})
        await page.waitForTimeout(300)
        await page.mouse.down()
        await page.waitForTimeout(100)
        await page.mouse.up()
      }
      if (process.argv.includes('--sidebar')) {
        await page.locator('#loading').waitFor({state:'detached',timeout:60000})
        console.log(await page.locator('#gpu').getAttribute('title'))
        // The navigation strip moves left when the settings panel closes.
        await click(1132,207)
        await waitFor(/settings=false gpu=true/)
        await click(885,207)
        await waitFor(/settings=true gpu=true/)
        await click(814,380)
        await waitFor(/tab=5 /)
        await click(748,380)
        await waitFor(/tab=3 /)
        await click(366,435)
        await waitFor(/wave=10 phase=active /,60000)
        assert.deepEqual(unexpected, [])
        console.log('Sidebar, prayer, inventory and wave start passed')
        return
      }
      await click(781,380) // First view of the equipment panel.
      await waitFor(/weapon=27275 .*wave=10 phase=waiting .*gearPending=0 controls=true boost=118/)
      await page.mouse.move(859,384)
      await capture('-gear')
      // Check actual native tab state, including F5 staying on this page.
      for (const [key,tab] of [['F2',6],['F1',4],['F3',5],['F5',0],['F4',3]]) {
        await page.keyboard.press(key,{delay:100})
        await waitFor(new RegExp('tab='+tab+' '))
      }
      await advance()
      await capture('-setup')
      if (process.argv.includes('--xp')) {
        await waitFor(/xpDrops=1 magicXp=13034431 /)
        await click(636,228)
        await waitFor(/xpDrops=0 /)
        await click(636,228)
        await waitFor(/xpDrops=1 /)
      }
      if (process.argv.includes('--keybinds')) {
        const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('fortis.keybinds.v1')))
        const grid = async () => {
          await click(782,678)
          await waitFor(/tab=11 /)
          await click(748,641)
          await waitFor(/options=true /)
          await click(158,330) // Controls
          await page.waitForTimeout(500)
          await click(315,251)
          await page.waitForTimeout(350)
          await page.keyboard.type('keybind',{delay:100})
          await page.waitForTimeout(1200)
        }
        const closeAndPress = async tab => {
          await click(604,215)
          await waitFor(/options=false /)
          await page.keyboard.press('F4',{delay:100})
          await waitFor(new RegExp('tab='+tab+' '))
        }
        await page.getByRole('button',{name:'Keybinds'}).click()
        await waitFor(/options=true /)
        await page.waitForTimeout(700)
        await capture('-key-grid')
        await click(432,330) // Prayer
        await page.waitForTimeout(450)
        await click(406,432) // F4, previously Inventory
        await page.waitForTimeout(1100)
        await capture('-key-changed')
        assert.deepEqual(await stored(),[5,4,0, 0,2,0, 0,0,0, 0,0,0, 1,0])
        await closeAndPress(5)
        await page.reload({waitUntil:'commit'})
        await waitFor(state,300000)
        await waitFor(/controls=true /)
        await click(781,380)
        await waitFor(/tab=4 /)
        await page.keyboard.press('F4',{delay:100})
        await waitFor(/tab=5 /)
        await grid()
        await click(529,499) // Restore default keybinds
        await page.waitForTimeout(1100)
        assert.deepEqual(await stored(),[5,3,0, 0,2,0, 0,0,0, 4,0,0, 1,0])
        await closeAndPress(3)
        assert.deepEqual(unexpected,[])
        return
      }
      if (process.argv.includes('--layouts')) {
        // Use the actual dropdown. Checking only the top-level ID misses
        // regressions where changing roots leaves the side panels empty.
        const choose = async (x,y,row,pattern) => {
          await click(x,y)
          await page.waitForTimeout(450)
          await click(x-75,y+18+15*(row-1))
          await waitFor(pattern)
        }
        await click(782,678)
        await waitFor(/tab=11 /)
        await click(810,416)
        await choose(818,560,2,/root=161 .*resized=true stones=0 .*viewport=765x503/)
        await capture('-classic')
        await click(475,316) // Select wave 11 before switching again.
        await choose(820,560,3,/root=164 .*resized=true stones=1 .*viewport=765x503/)
        await capture('-modern')
        await page.keyboard.press('F4',{delay:100})
        await waitFor(/tab=3 /)
        await click(705,408)
        await waitFor(/neck=33639 slot4=12002/)
        await click(789,680)
        await waitFor(/tab=11 /)
        await choose(838,517,1,/root=548 .*neck=33639 .*resized=false stones=0 .*viewport=512x334/)
        await click(366,435)
        await waitFor(/wave=11 phase=countdown/)
        await choose(818,560,2,/root=161 .*wave=11 .*resized=true stones=0 .*viewport=765x503/)
        await click(1116,184) // Maximize the RuneLite window.
        await waitFor(/wave=11 phase=active .*npcs=7 .*viewport=977x770/)
        await choose(927,694,3,/root=164 .*wave=11 phase=active .*npcs=7 .*resized=true stones=1 .*viewport=977x770/)
        await capture('-modern-combat')
        await click(700,643)
        await waitFor(/wave=11 phase=waiting .*npcs=0/)
        assert.deepEqual(unexpected, [])
        return
      }
      const checkSound = async action => {
        await page.waitForFunction(() => window.peak > 0.001,null,{timeout:10000})
        console.log(action,'audio peak',await page.evaluate(() => window.peak))
      }
      if (audio) {
        await page.evaluate(() => { window.peak = 0 })
        await click(662,286)
        await waitFor(/quick=1 /)
        await checkSound('Quick prayers')
        await click(662,286)
        await waitFor(/quick=0 /)
      }
      if (process.argv.includes('--sol')) {
        await click(479,320)
        await click(479,320)
        await capture('-sol-setup')
        await click(366,435)
        await waitFor(/wave=12 phase=countdown/)
        await waitFor(/tile=1825,3103 .*wave=12 phase=active .*npcs=1 actors=12821/)
        if (process.argv.includes('--flare')) await waitFor(/npcs=5 actors=.*12826/)
        await waitFor(/actors=.*12821.10883/)
        await capture('-sol-attack')
        await page.waitForTimeout(2020)
        await capture('-sol-slam')
        await click(558,504)
        await waitFor(/tile=1815,3108 .*wave=12 phase=waiting .*npcs=0/)
        assert.deepEqual(unexpected,[])
        return
      }
      if (process.argv.includes('--effects')) {
        await click(662,286)
        await waitFor(/quick=1 /)
        await click(662,286)
        await waitFor(/quick=0 /)
        await click(782,678)
        await waitFor(/tab=11 /)
        await click(748,641)
        await waitFor(/options=true /)
        await click(161,277)
        await advance()
        await capture('-game-settings')
        await click(604,215)
        await waitFor(/options=false /)
        await page.keyboard.press('F4',{delay:100})
        await waitFor(/tab=3 /)
        await click(686,638)
        await waitFor(/hp=89 .*divine=[1-5]\d\d /)
        await advance()
        await click(727,637)
        await waitFor(/hp=79 .*rangeTimer=[1-5]\d\d /)
        assert.deepEqual(unexpected, [])
        return
      }
      if (obligator) {
        await click(807,641)
        await waitFor(/weapon=34715 shield=-1 .*gearPending=0/)
        await capture('-obligator')
        await click(662,286)
        await waitFor(/quick=1 .*zeal=1 zealUnlocked=1/)
        await page.keyboard.press('F3',{delay:100})
        await waitFor(/tab=5 /)
        await page.mouse.move(711,610)
        await advance()
        await capture('-zeal')
        await click(662,286)
        await waitFor(/quick=0 .*zeal=0 zealUnlocked=1/)
        await click(711,610)
        await waitFor(/quick=0 .*zeal=1 zealUnlocked=1/)
        await click(711,610)
        await waitFor(/quick=0 .*zeal=0 zealUnlocked=1/)
        await page.keyboard.press('F4',{delay:100})
        await waitFor(/tab=3 /)
      }
      await click(326,368) // Force the same south spawn for the fixed combat clicks.
      await click(479,320) // 10 -> 11 -> 12 -> 1
      await click(479,320)
      await click(479,320)
      await click(366,435)
      await waitFor(/wave=1 phase=countdown/)
      await waitFor(/wave=1 phase=active .*npcs=4 actors=12816.*12814.*12815.*12811/)
      if (audio) {
        await page.evaluate(() => { window.peak = 0 })
        await checkSound('Wave 1')
        assert.deepEqual(unexpected, [])
        return
      }
      // The warband advances into the three adjacent tiles.
      await page.waitForTimeout(5500)
      if (lite || combat) {
        await waitFor(/phase=active .*timing=\d+ FPS .*incl. models/)
        const sample = await page.locator('#gpu').getAttribute('title')
        assert.match(sample, /RuneLite GPU · GPU config/)
        assert.equal(sample.includes('target removed'),combat)
      }
      await click(386,360) // Attack the Fremennik to the east.
      await waitFor(obligator ? /animation=15131 target=[1-9]/ : /animation=9493 target=[1-9]/)
      await capture('-attack')
      if (process.argv.includes('--xp')) {
        await waitFor(/xpDrops=1 magicXp=(?!13034431 )\d+ /)
        await page.waitForTimeout(700)
        await capture('-xp')
        assert.deepEqual(unexpected,[])
        return
      }
      await waitFor(/actors=.*1281[456]\/-?\d+\/\d+/)
      await capture('-hits')
      if (combat) {
        await page.mouse.click(385,355,{button:'right',delay:120})
        await page.waitForTimeout(450)
        await capture('-menu')
        await page.mouse.move(150,250)
        await page.waitForTimeout(450)
        await page.keyboard.press('F3',{delay:100})
        await waitFor(/tab=5 /)
        await page.keyboard.press('F4',{delay:100})
        await waitFor(/tab=3 /)
      }
      await click(553,510)
      await waitFor(/hp=99 .*wave=1 phase=waiting .*npcs=0/)
      if (lite || combat) {
        await waitFor(/phase=waiting .*timing=\d+ FPS .*wave 1 waiting/)
        await page.waitForFunction(() => document.querySelector('#gpu').title.includes('wave 1 waiting'))
        assert.doesNotMatch(await page.locator('#gpu').getAttribute('title'), /target removed/)
        assert.match(await page.locator('#gpu').textContent(), /^RuneLite GPU · \d+ FPS/)
      }
      const yaw = async () => Number((await read()).match(/yaw=(\d+)/)[1])
      const before = await yaw()
      await page.mouse.move(150,306)
      await page.mouse.down({button:'middle'})
      await page.waitForTimeout(250)
      await page.mouse.move(208,332,{steps:24})
      await page.waitForTimeout(350)
      await page.mouse.up({button:'middle'})
      await advance()
      assert.notEqual(await yaw(),before,'Middle drag did not turn the game camera')
      assert.match(await read(),/mouse=0/)
      assert.deepEqual(unexpected, [])
      return
    }
    await advance()
    // On a cold profile the scene and inventory models arrive after LOGGED_IN.
    if (!title) await waitFor(/server=[1-9]\d+ /)
    await capture('')
    // Verify RuneLite installs and removes the actual interpolation filter.
    await page.mouse.click(1089,381)
    await waitFor(/smoothing=true /)
    await advance()
    await page.mouse.click(1089,381)
    await waitFor(/smoothing=false /)
    // Find GPU through RuneLite's own search.
    await page.mouse.click(950,262)
    await page.keyboard.type('gpu',{delay:100})
    await advance()
    await capture('-gpu-search')
    // Attempt to disable GPU and check the plugin and the game stay active.
    await page.mouse.click(1089,306)
    await advance()
    // Swing renders inside CheerpJ's display. Compare just the labels and
    // digits, away from the pointer, focus border and animated game canvas.
    const labels = () => page.screenshot({clip:{x:905,y:288,width:95,height:110}})
    const distance = () => page.screenshot({clip:{x:1050,y:286,width:18,height:13}})
    const list = await labels()
    await page.mouse.click(1058,306) // GPU gear
    await advance()
    assert(!(await labels()).equals(list), 'GPU settings did not open')
    const before = await distance()
    await page.mouse.click(1084,288,{delay:80}) // increase draw distance
    await advance()
    assert(!(await distance()).equals(before), 'Draw distance did not change')
    await capture('-gpu-settings')
    await page.mouse.click(1090,257) // GPU stays on inside settings too
    await advance()
    await page.mouse.click(889,257) // Back
    await advance()
    assert((await labels()).equals(list), 'Back did not restore the plugin list')
    if (title) {
      await page.mouse.click(570,485)
      await page.keyboard.press('Enter')
      await advance()
    } else {
      await waitFor(/hp=99 prayer=99 melee=false food=4 player=Trainer tile=1823,3114/)
      // The fixed 765x503 game canvas begins at (106,194) in this viewport.
      const click = async (x,y) => {
        await page.mouse.move(106+x,194+y,{steps:3})
        await page.waitForTimeout(250)
        await page.mouse.down()
        await page.waitForTimeout(100)
        await page.mouse.up()
      }
      await click(574,232) // first shark
      await waitFor(/food=3 /)
      await click(570,265) // Twisted bow
      await waitFor(/weapon=20997 shield=-1 neck=29801 slot4=22325/)
      await click(675,186) // worn equipment
      await advance()
      await capture('-equipment')
      await click(586,306) // remove weapon
      await waitFor(/weapon=-1 /)
      await click(641,186) // inventory
      await click(703,265) // Blade of saeldor
      await waitFor(/weapon=23995 /)
      await click(621,265) // Dragon defender
      await waitFor(/weapon=23995 shield=12954 /)
      await click(665,265) // Amulet of fury
      await waitFor(/neck=6585 /)
      await click(570,265) // two-handed scythe returns the defender to inventory
      await waitFor(/weapon=22325 shield=-1 neck=6585 slot4=23995/)
      await click(709,186) // prayer tab
      await advance()
      await capture('-prayers')
      await click(679,342)
      await waitFor(/melee=true /)
      await waitFor(/prayer=9[0-8] melee=true /)
      await capture('-active')
      await click(679,342)
      await waitFor(/melee=false /)
      await click(641,186) // inventory tab
      await click(566,124) // run orb
      await waitFor(/run=1 energy=10000 /)
      await click(310,171) // floor east of spawn
      await waitFor(/tile=(?!1823,3114)\d+,\d+ run=1 energy=9\d{3} /)
      await advance()
      await capture('-run')
      await click(566,124)
      await waitFor(/run=0 /)
    }
    await page.mouse.click(1132,233) // XP Tracker
    await waitFor(/settings=false gpu=true/)
    await page.mouse.click(1132,207) // Configuration
    await waitFor(state)
    assert.deepEqual(unexpected, [])
  } catch (err) {
    console.error(err, unexpected)
    if (page.isClosed()) throw err
    console.error(await status.textContent(), await read())
    await capture('-error')
    throw err
  } finally {
    await browser.close()
  }
}

check().catch(err => {
  console.error(err)
  process.exitCode = 1
})
