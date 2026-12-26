// Run with Windows Node and installed Chrome to measure the actual D3D adapter.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const uploads=process.env.UPLOADS || 'cache'
if(!['stock','cache','verify'].includes(uploads)) throw Error('Expected UPLOADS=stock, cache or verify')
const uncapped = process.argv.includes('--uncapped')
const args = process.argv.slice(2).filter(arg=>arg!=='--uncapped')
if(!args.length) args.push('js','wasm')
if(args.some(arg=>!['js','wasm'].includes(arg))) throw Error('Expected [--uncapped] [js|wasm]')

// FrameTiming reports mean stage times per two-second window. Weight each
// by its actual frame count. Model time is part of scene time.
function summarize(samples) {
  const totals = {frame:0,before:0,scene:0,models:0,after:0,finalDraw:0}
  let frames=0
  for (const sample of samples) {
    const match=sample.match(/FPS · ([\d.]+) ms \(before scene ([\d.]+), scene ([\d.]+) incl. models ([\d.]+), after scene ([\d.]+), final draw ([\d.]+), p95 [\d.]+ ms, (\d+) frames\)/)
    if(!match) throw Error('Unexpected frame report '+sample)
    const count=Number(match[7])
    frames+=count
    Object.keys(totals).forEach((key,i)=>totals[key]+=Number(match[i+1])*count)
  }
  if(!frames) throw Error('No combat frames')
  const result={frames, fps:1000*frames/totals.frame,finalPercent:100*totals.finalDraw/totals.frame}
  for(const [name,value] of Object.entries(totals)) result[name]=value/frames
  return Object.fromEntries(Object.entries(result).map(([key,value])=>[key,Number(value.toFixed(2))]))
}

async function run(engine) {
  const browser = await chromium.launch({channel:'chrome',headless:true,
    args:['--enable-gpu','--disable-software-rasterizer','--use-angle=d3d11']})
  try {
    const cdp = await browser.newBrowserCDPSession()
    const {gpu} = await cdp.send('SystemInfo.getInfo')
    console.log(engine,browser.version(),gpu.auxAttributes.glRenderer,gpu.featureStatus.webgl, {uncapped,uploads})
    const page = await browser.newPage({viewport:{width:1250,height:830},deviceScaleFactor:1})
    page.on('pageerror',e=>console.error(e.message))
    let enabled=false, verified=false, poses=false
    page.on('console',m=>{
      const line=m.text()
      if(!line.startsWith('[desktop]')) return
      console.log(line)
      if(line.includes('caching actors')) enabled=true
      if(line.includes('cache disabled')) enabled=false
      if(line.includes('verified actor uploads=')) verified=true
      if(line.includes('verified NPC pose reuses=')) poses=true
    })
    await page.addInitScript(()=>{
      const send=Worker.prototype.postMessage
      Worker.prototype.postMessage=function(data,...rest) {
        if(data?.wave) window.waveCommand=data
        return send.call(this,data,...rest)
      }
      window.adapters = new Map()
      for(const canvas of [HTMLCanvasElement,OffscreenCanvas]) {
        const original=canvas.prototype.getContext
        canvas.prototype.getContext = function(kind,...params) {
          const gl = original.call(this,kind,...params)
          if(gl && kind.includes('webgl') && !window.adapters.has(this)) {
            const ext = gl.getExtension('WEBGL_debug_renderer_info')
            window.adapters.set(this,ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))
          }
          return gl
        }
      }
    })
    await page.goto('http://127.0.0.1:8128/desktop.html?setup=skip&uploads='+uploads+'&plugins=lite&profile=1&uncapped='+Number(uncapped)+'&wasmGC='+(engine==='wasm'?1:0))
    await page.waitForFunction(()=>document.querySelector('#status').title.includes('controls=true') && window.fortisFrames.length>=4,null,{timeout:300000})
    const adapters = await page.evaluate(()=>Array.from(window.adapters,([c,name])=>[c.width,c.height,name]))
    console.log('adapters',JSON.stringify(adapters))
    const game = adapters.find(([w,h])=>w===765 && h===503)
    if(!game?.[2] || /swiftshader|llvmpipe|software|basic render/i.test(game[2]))
      throw Error('No hardware WebGL renderer on the fixed game canvas')
    const click = async (x,y)=>{
      await page.mouse.move(x,y,{steps:4})
      await page.waitForTimeout(300)
      await page.mouse.click(x,y,{delay:120})
      await page.waitForTimeout(600)
    }
    await click(326,368)
    console.log('setup',await page.evaluate(()=>window.fortisFrames.slice(-2)))
    const reports=[]
    for(let round=1;round<=3;round++) {
      await page.evaluate(()=>window.fortisFrames.length=0)
      await click(366,435)
      await page.waitForFunction(()=>document.querySelector('#status').title.includes('wave=10 phase=active'),null,{timeout:18000})
      const command=await page.evaluate(()=>window.waveCommand)
      if(!command?.south || !command.aggressive || command.wave!==10 || command.setup)
        throw Error('Unexpected wave settings '+JSON.stringify(command))
      console.log('combat',round,command,await page.locator('#status').getAttribute('title'))
      await page.waitForFunction(()=>window.fortisFrames.filter(x=>x.includes('wave 10 active')).length>=4 || !document.querySelector('#status').title.includes('phase=active'),null,{timeout:30000})
      const samples=await page.evaluate(()=>window.fortisFrames.filter(x=>x.includes('wave 10 active')))
      console.log('samples',engine,round,JSON.stringify(samples))
      if(samples.length!==4 || samples.some(x=>x.includes('target removed')!==uncapped || !x.includes('page focused · visible')))
        throw Error('Incomplete or inconsistent benchmark window')
      if(samples.some(x=>!x.includes('plugins=19 smoothing=false root=548 npcs=7 viewport=512x334 DPR=1') ||
          !x.includes('sync OFF, AA MSAA x2, distance 50')))
        throw Error('Wave, viewport or GPU settings changed during combat')
      reports.push(...samples)
      await click(553,510)
      await page.waitForFunction(()=>document.querySelector('#status').title.includes('phase=waiting'),null,{timeout:12000})
      await page.waitForTimeout(1500)
    }
    if(enabled!==(uploads!=='stock') || (uploads==='verify' && !verified))
      throw Error('Actor upload mode was not active as requested')
    if(engine==='wasm' && uncapped && uploads==='verify' && !poses)
      throw Error('No verified NPC pose reuses')
    console.log('summary',engine,summarize(reports))
  } finally { await browser.close() }
}
;(async()=>{for(const engine of args) await run(engine)})().catch(e=>{console.error(e);process.exitCode=1})
