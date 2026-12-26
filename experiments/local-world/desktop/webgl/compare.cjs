// In-session comparison. Use --rtx5090 with Windows Node and Chrome for hardware. Keep screenshots outside timed windows.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const fs=require('node:fs')
const assert=require('node:assert/strict')
const hardware=process.argv.includes('--rtx5090')
const out=process.env.BENCH_DIR || (hardware ? require('node:os').tmpdir()+'/fortis-5090' : '/tmp/fortis-software')
fs.mkdirSync(out,{recursive:true})
async function main(){
 const b=await chromium.launch(hardware ? {
   channel:'chrome',args:['--enable-gpu','--disable-software-rasterizer','--use-angle=d3d11']
 } : {args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
 try{
  if(hardware){
   const {gpu}=await (await b.newBrowserCDPSession()).send('SystemInfo.getInfo')
   console.log(b.version(),gpu.auxAttributes.glRenderer)
   assert.match(gpu.auxAttributes.glRenderer,/RTX 5090/i)
  }
  const p=await b.newPage({viewport:{width:1250,height:830}})
  const cacheLog=[]
  p.on('console',m=>{
    if (/verified WebGL poses|NPC poses|opening poses|Skipping WebGL warmup|WebGL pose cache disabled|Using client side panel/.test(m.text())) cacheLog.push(m.text().trim())
  })
  p.on('pageerror',e=>console.log(e.message))
  p.on('console',m=>{if(/\[desktop\]|\[WebGL\]/.test(m.text())) console.log(m.text().trim())})
  const {fortisPreset}=await import('../preset.mjs')
  await p.addInitScript(preset=>{
   localStorage.setItem('fortis.setup.v1','CLASSIC')
   sessionStorage.setItem('fortis.transfer.v1',JSON.stringify(preset))
  },[...fortisPreset('seer'),['gpu','drawDistance','70'],['gpu','antiAliasingMode','DISABLED']])
  const url=new URL('/desktop.html?wasmGC=1&setup=skip&profile=1',process.env.TRAINER_URL||'http://127.0.0.1:8128')
  const opening=process.argv.includes('--opening')
  const verify=opening && process.argv.includes('--verify')
  if (verify) url.searchParams.set('uploads','verify')
  if (process.argv.includes('--no-warmup')) url.searchParams.set('warmPoses','0')
  await p.goto(url.href)
  await p.waitForFunction(()=>!document.querySelector('#loading') && window.fortisFrames.length>=3,null,{timeout:300000})
  const reports=[]
  const click=async(x,y)=>{
   await p.mouse.move(x,y,{steps:3})
   await p.mouse.click(x,y,{delay:240})
   await p.mouse.move(40,125)
  }
  const wait=async phase=>p.waitForFunction(phase=>document.querySelector('#status').title.includes('wave=10 phase='+phase),phase,{timeout:30000})
  const select=async mode=>{
   await p.selectOption('#zone-mode',mode)
   await p.waitForFunction(m=>!window.fortisWebGL.pending && window.fortisWebGL.active===(m==='webgl'),mode,{timeout:20000})
   await p.mouse.move(40,125)
   await p.evaluate(()=>window.fortisFrames.length=0)
  }
  async function samples(phase,n) {
   await p.waitForFunction(([phase,n])=>window.fortisFrames.filter(s=>s.includes('wave 10 '+phase+' #')).length>=n,[phase,n],{timeout:60000}).catch(async e=>{console.log(await p.evaluate(()=>[document.querySelector("#status").title,window.fortisWebGL]));throw e})
   return p.evaluate(([phase,n])=>window.fortisFrames.filter(s=>s.includes('wave 10 '+phase+' #')).slice(0,n),[phase,n])
  }
  const archiveReads=()=>p.evaluate(()=>Number(document.querySelector('#status').title.match(/cache=(\d+)/)[1]))
  async function run(mode,warm=false){
   await wait('waiting')
   await select(mode)
   const setup=(await samples('waiting',warm || opening ? 2 : 4)).slice(1)
   await p.evaluate(()=>window.fortisFrames.length=0)
   const reads=await archiveReads()
   const before=await p.evaluate(()=>({stats:window.fortisWebGL,pacing:window.fortisPacing}))
   await click(366,435)
   await wait('active')
   const combat=await samples('active',warm?2:3)
   const stats=await p.evaluate(()=>window.fortisWebGL)
   if (!warm) {
    const index=reports.length+1
    reports.push({index,mode,setup,combat,stats,before,archiveReads:(await archiveReads())-reads,pacing:await p.evaluate(()=>window.fortisPacing)})
    fs.writeFileSync(out+'/reports.json',JSON.stringify(reports,null,2))
    await p.screenshot({path:out+'/'+index+'.png',clip:{x:106,y:194,width:765,height:503}})
    for (const line of [...setup,...combat]){
     assert.ok(line.includes(mode==='webgl'?'GPU (WebGL)':'RuneLite GPU'))
     assert.match(line,hardware ? /RTX 5090/i : /SwiftShader/i)
     assert.match(line,/page focused · visible/)
     assert.ok(line.includes('npcs='+(line.includes('wave 10 active')?7:0)))
    }
    assert.ok(!stats.error && !stats.uiError && !stats.overlayError && !stats.frameError && !stats.widgetError)
    if (mode==='webgl') {
      if (verify) assert.ok(cacheLog.some(line=>line.includes('verified WebGL poses=')),'Missing pose verification')
      else assert.ok(stats.poseRefs>before.stats.poseRefs && stats.poseHits>before.stats.poseHits,'No resident poses')
      assert.ok(stats.widgetDraws>before.stats.widgetDraws,'No native UI draws')
    }
   }
   console.log(warm?'warm':'run '+reports.length,mode, [...setup,...combat].map(s=>s.split(' (')[0]))
   if (!opening) {
     await click(553,510)
     await wait('waiting')
   }
  }
  // Fresh launch, without the usual unmeasured combat runs. Keep the
  // same time between choosing WebGL and starting Wave 10 in both modes.
  if (opening) {
    await run('webgl')
    fs.writeFileSync(out+'/cache.log',cacheLog.join('\n'))
    assert.ok(!cacheLog.some(line=>/disabled|Skipping WebGL warmup/.test(line)),cacheLog.join('\n'))
    assert.equal(cacheLog.some(line=>/prepared [1-9]\d* opening poses/.test(line)),url.searchParams.get('warmPoses')!=='0',cacheLog.join('\n'))
    return
  }
  await run('stock',true)
  await run('webgl',true)
  for (const mode of ['stock','webgl','webgl','stock']) await run(mode)
  for(const mode of ['stock','webgl']){
   await select(mode)
   await samples('waiting',2)
   await p.screenshot({path:out+'/'+mode+'.png',clip:{x:106,y:194,width:765,height:503}})
  }
  fs.writeFileSync(out+'/cache.log',cacheLog.join('\n'))
  assert.ok(cacheLog.some(line=>/NPC poses hit=[1-9]/.test(line)),'No WebGL pose cache hits')
  assert.ok(!cacheLog.some(line=>/disabled|Using client/.test(line)),cacheLog.join('\n'))

  // Check the fixed-layout backdrop and live items outside all timed windows.
  const panel=await p.evaluate(async pngs=>{
    const pixels=await Promise.all(pngs.map(async base64=>{
      const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0))
      const bitmap=await createImageBitmap(new Blob([bytes],{type:'image/png'}))
      const ctx=new OffscreenCanvas(200,281).getContext('2d')
      ctx.drawImage(bitmap,-544,-195)
      bitmap.close()
      return ctx.getImageData(0,0,200,281).data
    }))
    return pixels[0].every((v,i)=>v===pixels[1][i])
  },['stock','webgl'].map(mode=>fs.readFileSync(out+'/'+mode+'.png').toString('base64')))
  assert.ok(panel,'Classic inventory pixels differ')
  // Keep the short ABBA samples comparable. Then record full fights through
  // defeat (or 12 seconds), without pausing combat or changing player stats.
  if (process.argv.includes('--sustained')) {
    const fights=[]
    for(let i=0;i<3;i++){
      await p.evaluate(()=>window.fortisFrames.length=0)
      await click(366,435)
      await wait('active')
      await p.waitForFunction(()=>!document.querySelector('#status').title.includes('phase=active') ||
        window.fortisFrames.filter(s=>s.includes('wave 10 active #')).length>=6,null,{timeout:24000}).catch(async e=>{console.log(await p.evaluate(()=>[document.querySelector('#status').title,window.fortisFrames.map(s=>s.split('\n')[0])]));throw e})
      const combat=await p.evaluate(()=>window.fortisFrames.filter(s=>s.includes('wave 10 active #')))
      fights.push(combat)
      fs.writeFileSync(out+'/sustained.json',JSON.stringify(fights,null,2))
      assert.ok(combat.length)
      for(const line of combat){
        assert.match(line,/GPU \(WebGL\)/)
        assert.match(line,/page focused · visible/)
        assert.match(line,/npcs=7\b/)
        assert.match(line,hardware ? /RTX 5090/i : /SwiftShader/i)
      }
      console.log('sustained',i+1,combat.map(s=>s.split(' (')[0]))
      if(await p.evaluate(()=>document.querySelector('#status').title.includes('phase=active'))){
        await click(553,510)
        await wait('waiting')
      }
      await p.waitForTimeout(800)
    }
    await p.evaluate(()=>window.fortisFrames.length=0)
  }
  if (process.argv.includes('--target')) {
    await click(366,435)
    await wait('active')
    await samples('active',3)
    await p.mouse.move(465,434,{steps:5})
    await p.waitForTimeout(750)
    await p.mouse.click(465,434,{button:'right',delay:130})
    await p.waitForTimeout(550)
    await p.screenshot({path:out+'/target.png',clip:{x:106,y:194,width:765,height:503}})
  }
 } finally {await b.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
