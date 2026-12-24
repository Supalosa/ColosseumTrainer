const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const assert = require('node:assert/strict')

async function check() {
  const lite = process.argv.includes('--lite')
  const combat = process.argv.includes('--combat')
  const cacheHud = process.argv.includes('--hud')
  const webgl = cacheHud || combat || process.argv.includes('--webgl')
  const waves = webgl || lite || process.argv.includes('--waves')
  const title = process.argv.includes('--title')
  const browser = await chromium.launch({args:['--enable-unsafe-swiftshader']})
  const page = await browser.newPage({viewport:{width:1250, height:830}})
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
      if (/Client error|Unable to start plugin|Error instantiating plugin|Uncaught exception in event subscriber|Exception in thread|Assertion failed/.test(m.text()))
        unexpected.push(m.text().slice(0, 300))
    })
    await page.goto(origin + '/desktop.html' + (combat ? '?renderer=webgl&plugins=combat' :
      webgl ? '?renderer=webgl' : lite ? '?plugins=lite&profile=1' :
      title ? '?title=1' : waves ? '' : '?roam=1') + (cacheHud ? '&hud=cache' : ''))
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
    assert.match(await read(), combat ? /cache=[1-9]\d* plugins=22 smoothing=false/ :
      lite ? /cache=[1-9]\d* plugins=17 smoothing=false/ :
      /cache=[1-9]\d* plugins=129 smoothing=false/)
    for (const file of ['/desktop/cache.pack','/client-1.13.1.jar','/injected-client-1.13.1.jar'])
      assert(local.has(file), 'Missing ' + file)
    for (const file of ['/native.jar','/viewport.js','/three.module.min.js','/region.pack','/player.bin'])
      assert(!local.has(file), 'Unexpected ' + file)
    assert.equal(local.has('/server.js'), !title)
    assert.equal(local.has('/scene.bin'), webgl)
    if (waves) {
      const click = async (x,y) => {
        await page.mouse.move(x,y,{steps:4})
        await page.waitForTimeout(300)
        await page.mouse.down()
        await page.waitForTimeout(100)
        await page.mouse.up()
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
        await choose(818,560,2,/root=161 .*resized=true stones=0 viewport=765x503/)
        await capture('-classic')
        await click(475,316) // Select wave 11 before switching again.
        await choose(820,560,3,/root=164 .*resized=true stones=1 viewport=765x503/)
        await capture('-modern')
        await page.keyboard.press('F4',{delay:100})
        await waitFor(/tab=3 /)
        await click(705,408)
        await waitFor(/neck=33639 slot4=12002/)
        await click(789,680)
        await waitFor(/tab=11 /)
        await choose(838,517,1,/root=548 .*neck=33639 .*resized=false stones=0 viewport=512x334/)
        await click(366,435)
        await waitFor(/wave=11 phase=countdown/)
        await choose(818,560,2,/root=161 .*wave=11 .*resized=true stones=0 viewport=765x503/)
        await click(1116,184) // Maximize the RuneLite window.
        await waitFor(/wave=11 phase=active .*npcs=7 .*viewport=977x770/)
        await choose(927,694,3,/root=164 .*wave=11 phase=active .*npcs=7 .*resized=true stones=1 viewport=977x770/)
        await capture('-modern-combat')
        await click(700,643)
        await waitFor(/wave=11 phase=waiting .*npcs=0/)
        assert.deepEqual(unexpected, [])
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
      await click(479,320) // 10 -> 11 -> 1
      await click(479,320)
      await click(366,435)
      await waitFor(/wave=1 phase=countdown/)
      await waitFor(/wave=1 phase=active .*npcs=4 actors=12816.*12814.*12815.*12811/)
      // The warband advances into the three adjacent tiles.
      await page.waitForTimeout(5500)
      if (webgl) {
        const preview = page.locator('#fortis-webgl')
        assert(await preview.isVisible())
        const aligned = await preview.evaluate(canvas => {
          const rect = canvas.getBoundingClientRect()
          const target = document.elementFromPoint(rect.left + rect.width/2, rect.top + rect.height/2)
          if (!(target instanceof HTMLCanvasElement) || target === canvas) return false
          const input = target.getBoundingClientRect()
          return ['left','top','width','height'].every(key => Math.abs(rect[key]-input[key]) < 1)
        })
        assert(aligned, 'WebGL preview does not match the game input surface')
        assert.equal(await page.locator('#fortis-webgl').evaluate(canvas =>
          canvas.getContext('webgl2').getError()), 0)
      }
      if (lite || webgl) await waitFor(/phase=active .*timing=\d+ FPS .*incl. models/)
      if (cacheHud) {
        assert.match(await page.locator('#gpu').getAttribute('title'), /HUD reused [1-9]\d*\//)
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
      await click(386,360) // Attack the Fremennik to the east.
      await waitFor(/animation=9493 target=[1-9]/)
      await capture('-attack')
      await waitFor(/actors=.*1281[456]\/-?\d+\/\d+/)
      await capture('-hits')
      await click(553,510)
      await waitFor(/hp=99 .*wave=1 phase=waiting .*npcs=0/)
      if (webgl) assert(await page.locator('#fortis-webgl').isHidden())
      if (lite || webgl) assert.equal(await page.locator('#gpu').textContent(), 'GPU locked on')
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
    console.error(await status.textContent(), await read(), unexpected)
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
