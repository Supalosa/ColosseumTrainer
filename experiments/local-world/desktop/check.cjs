const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const assert = require('node:assert/strict')

async function check() {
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
    await page.goto(origin + '/desktop.html' + (title ? '?title=1' : ''))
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
    assert.match(await read(), /cache=[1-9]\d* plugins=129 smoothing=false/)
    for (const file of ['/desktop/cache.pack','/client-1.13.1.jar','/injected-client-1.13.1.jar'])
      assert(local.has(file), 'Missing ' + file)
    for (const file of ['/native.jar','/viewport.js','/three.module.min.js','/region.pack','/player.bin'])
      assert(!local.has(file), 'Unexpected ' + file)
    assert.equal(local.has('/server.js'), !title)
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
