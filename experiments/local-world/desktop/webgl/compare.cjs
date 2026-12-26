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
    if (/verified WebGL (?:poses|action|interpolation)|NPC poses|opening poses|Skipping WebGL warmup|WebGL pose cache disabled|Using client side panel/.test(m.text())) cacheLog.push(m.text().trim())
  })
  p.on('pageerror',e=>console.log(e.message))
  p.on('console',m=>{if(/\[desktop\]|\[WebGL\]/.test(m.text())) console.log(m.text().trim())})
  const {fortisPreset}=await import('../preset.mjs')
  const smooth=process.argv.includes('--smooth')
  await p.addInitScript(preset=>{
   localStorage.setItem('fortis.setup.v1','CLASSIC')
   sessionStorage.setItem('fortis.transfer.v1',JSON.stringify(preset))
  },[...fortisPreset('seer'),['runelite','animationsmoothingplugin',String(smooth)],['gpu','drawDistance','70'],['gpu','antiAliasingMode','DISABLED']])
  const url=new URL('/desktop.html?wasmGC=1&setup=skip&profile=1',process.env.TRAINER_URL||'http://127.0.0.1:8128')
  const opening=process.argv.includes('--opening')
  const throughput=process.argv.includes('--throughput')
  const quiet=process.argv.includes('--no-profile')
  const compareMesh=process.argv.includes('--compare-mesh')
  if (compareMesh) assert.ok(quiet,'Use --compare-mesh with --throughput --no-profile')
  if (quiet) {
    assert.ok(throughput && !process.argv.includes('--cpu'),'Use --no-profile with --throughput and without --cpu')
    url.searchParams.set('profile','0')
  }
  const views=process.argv.includes('--views')
  const trace=throughput && process.argv.includes('--trace-archives')
  const interpolation=process.argv.includes('--verify-interpolation')
  if (interpolation) {
    assert.ok(throughput && smooth,'Use --verify-interpolation with --throughput --smooth')
    url.searchParams.set('verifyInterpolation','1')
  }
  if (trace) url.searchParams.set('traceArchives','1')
  assert.ok(Number(views)+Number(throughput)+Number(opening)<=1,'Choose one benchmark mode')
  if (views) {
    // Compare the same Java minimap path and isolate scene rendering.
    url.searchParams.set('fastMinimap','0')
    url.searchParams.set('renderer','webgl')
  }
  if (throughput) {
    url.searchParams.set('uncapped','1')
    url.searchParams.set('renderer','webgl')
  }
  const verify=opening && process.argv.includes('--verify')
  if (verify) url.searchParams.set('uploads','verify')
  if (process.argv.includes('--no-warmup')) url.searchParams.set('warmPoses','0')
  await p.goto(url.href)
  await p.waitForFunction(quiet=>!document.querySelector('#loading') &&
    (quiet ? window.fortisWebGL?.uiFrames>10 : window.fortisFrames.length>=3),quiet,{timeout:300000})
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
   if (!quiet) await p.evaluate(()=>window.fortisFrames.length=0)
  }
  async function samples(phase,n) {
   await p.waitForFunction(([phase,n])=>window.fortisFrames.filter(s=>s.includes('wave 10 '+phase+' #')).length>=n,[phase,n],{timeout:60000}).catch(async e=>{console.log(await p.evaluate(()=>[document.querySelector("#status").title,window.fortisWebGL]));throw e})
   return p.evaluate(([phase,n])=>window.fortisFrames.filter(s=>s.includes('wave 10 '+phase+' #')).slice(0,n),[phase,n])
  }
  if (views) {
    await select('webgl')
    await samples('waiting',2)
    const yaw=()=>p.evaluate(()=>Number(document.querySelector('#status').title.match(/yaw=(\d+)/)[1]))
    const angles=new Set()
    for (let i=0;i<4;i++) {
      if (i) {
        await p.mouse.move(150,306)
        await p.mouse.down({button:'middle'})
        await p.waitForTimeout(250)
        await p.mouse.move(358,306,{steps:28})
        await p.waitForTimeout(350)
        await p.mouse.up({button:'middle'})
        await p.mouse.move(40,125)
        await p.waitForTimeout(850)
      }
      const angle=await yaw()
      assert.ok(!angles.has(angle),'Camera did not reach a new view')
      angles.add(angle)
      let first
      for (const mode of ['webgl','stock','webgl']) {
        await select(mode)
        await p.waitForTimeout(925)
        const image=await p.screenshot({path:out+'/'+i+'-'+mode+(first && mode==='webgl'?'-repeat':'')+'.png',
          clip:{x:106,y:194,width:765,height:503}})
        assert.equal(await yaw(),angle,'Camera moved during capture')
        if (first) assert.ok(image.equals(first),'Different screenshots at yaw '+angle+' ('+mode+')')
        first??=image
      }
      console.log('Matched view',i,'yaw',angle)
    }
    return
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
   const combat=await samples('active',warm?2:verify?5:3)
   const stats=await p.evaluate(()=>window.fortisWebGL)
   if (!warm) {
    const index=reports.length+1
    reports.push({index,mode,setup,combat,stats,before,archiveReads:(await archiveReads())-reads,pacing:await p.evaluate(()=>window.fortisPacing)})
    fs.writeFileSync(out+'/reports.json',JSON.stringify(reports,null,2))
    await p.screenshot({path:out+'/'+index+'.png',clip:{x:106,y:194,width:765,height:503}})
    for (const line of [...setup,...combat]){
     assert.ok(line.includes(mode==='webgl'?'GPU (WebGL)':'RuneLite GPU'))
     assert.ok(line.includes('smoothing='+smooth))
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
    if (verify && !process.argv.includes('--no-warmup')) {
      for (const action of [10892,10868,10869])
        assert.ok(cacheLog.some(line=>line.endsWith('verified WebGL action='+action)),
          'Missing live comparison for prepared attack '+action)
    }
    assert.ok(!cacheLog.some(line=>/disabled|Skipping WebGL warmup/.test(line)),cacheLog.join('\n'))
    assert.equal(cacheLog.some(line=>/prepared [1-9]\d* opening poses/.test(line)),url.searchParams.get('warmPoses')!=='0',cacheLog.join('\n'))
    return
  }
  if (throughput) {
    await select('webgl')
    if (quiet) {
      await wait('waiting')
      await p.waitForTimeout(4000)
      await measureUI()
    } else {
      await samples('waiting',2)
      await sustained(true)
    }
    fs.writeFileSync(out+'/cache.log',cacheLog.join('\n'))
    if (interpolation) for (const id of [12814,12815,12816])
      assert.ok(cacheLog.some(line=>line.endsWith('verified WebGL interpolation='+id)),
        'No sub-cycle vertex movement detected for NPC '+id)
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
  if (process.argv.includes('--sustained')) await sustained(false)
  // Time consecutive WebGL composites in the browser with the Java
  // profiler and chart off. Record each interval, including long frames.
  async function measureUI() {
    assert.ok(await p.evaluate(()=>!window.fortisFrames))
    for (let i=0;i<3;i++) {
      const moving=i===2,reads=await archiveReads()
      if (trace) await p.evaluate(()=>{ window.fortisArchiveReads={} })
      await click(366,435)
      await p.waitForFunction(()=>/wave=10 phase=active .*npcs=7\b/.test(document.querySelector('#status').title),null,{timeout:30000})
      if (moving) await p.keyboard.down('ArrowRight')
      const result=await p.evaluate(async compareMesh=>{
        const stats=window.fortisWebGL,label=document.querySelector('#status')
        const before={...stats},times=[],states=new Set()
        const mesh=compareMesh ? [{frames:0,ms:0,modelMs:0,accelerated:0},{frames:0,ms:0,modelMs:0,accelerated:0}] : null
        let lastModels=0,lastCount=0
        const observe=()=>states.add(label.title)
        const changes=new MutationObserver(observe)
        observe()
        changes.observe(label,{attributes:true,attributeFilter:['title']})
        let count=stats.uiFrames,blurred=!document.hasFocus() || document.hidden
        const blur=()=>{blurred=true}
        addEventListener('blur',blur)
        const done=new Promise(resolve=>{
          const timeout=setTimeout(()=>resolve(),16000)
          Object.defineProperty(stats,'uiFrames',{configurable:true,enumerable:true,
            get(){return count},set(value){
              count=value
              const now=performance.now()
              if (mesh) {
                // Alternate four-frame groups in ABBA order. The first
                // composite establishes the clock for the next interval.
                if (times.length) {
                  const row=mesh[Number(stats.useWasm)]
                  row.frames++
                  row.ms+=now-times[times.length-1]
                  row.modelMs+=stats.modelMs-lastModels
                  row.accelerated+=stats.accelerated-lastCount
                }
                lastModels=stats.modelMs
                lastCount=stats.accelerated
                const block=(times.length>>2)&3
                stats.useWasm=block===1 || block===2
              }
              times.push(now)
              if (now-times[0]>=8000) { clearTimeout(timeout); resolve() }
            }})
        })
        await done
        Object.defineProperty(stats,'uiFrames',{configurable:true,enumerable:true,value:count,writable:true})
        removeEventListener('blur',blur)
        changes.disconnect()
        if (mesh) stats.useWasm=true
        return {times,states:[...states],before,stats,blurred,mesh}
      },compareMesh)
      if (moving) await p.keyboard.up('ArrowRight')
      const {times,states,before,stats,blurred}=result
      assert.ok(!blurred && stats.active && stats.poseRefs>before.poseRefs && stats.overlayDraws>before.overlayDraws)
      assert.ok(!stats.error && !stats.uiError && !stats.overlayError && !stats.frameError && !stats.widgetError)
      assert.ok(states.length>1 && states.every(s=>/wave=10 phase=active .*npcs=7\b/.test(s) && s.includes('smoothing='+smooth)))
      if (moving) assert.ok(new Set(states.map(s=>s.match(/yaw=(\d+)/)[1])).size>1)
      const frames=times.length-1,ms=times[frames]-times[0],fps=1000*frames/ms
      assert.ok(ms>=8000 && frames===stats.uiFrames-before.uiFrames-1)
      const intervals=times.slice(1).map((t,j)=>t-times[j]).sort((a,b)=>a-b)
      const p95=intervals[Math.ceil(frames*.95)-1]
      if (compareMesh) {
        assert.equal(result.mesh[0].accelerated,0)
        assert.ok(result.mesh[1].accelerated>0,'Build with the Wasm model kernel')
        console.log('TypeScript / Wasm',result.mesh.map(r=>({fps:1000*r.frames/r.ms,modelMs:r.modelMs/r.frames})))
      }
      const groups=trace ? await p.evaluate(()=>window.fortisArchiveReads) : undefined
      reports.push({moving,frames,ms,fps,p95,times,mesh:result.mesh,groups,archiveReads:(await archiveReads())-reads,before,stats})
      fs.writeFileSync(out+'/composites.json',JSON.stringify(reports,null,2))
      console.log(['opening','warm','rotating'][i],fps.toFixed(2),'FPS, p95',p95.toFixed(2),'ms')
      if (await p.evaluate(()=>document.querySelector('#status').title.includes('phase=active'))) {
        await click(553,510)
        await wait('waiting')
      }
      await p.waitForTimeout(800)
    }
  }
  async function sustained(uncapped) {
    const fights=[]
    for(let i=0;i<3;i++){
      await p.evaluate(()=>window.fortisFrames.length=0)
      const moving=uncapped && i===2
      const reads=await archiveReads()
      const pacing=await p.evaluate(trace=>{
        if (trace) window.fortisArchiveReads={}
        return window.fortisPacing
      },trace)
      const before=await p.evaluate(()=>window.fortisWebGL)
      await click(366,435)
      await wait('active')
      if (moving) await p.keyboard.down('ArrowRight')
      const profiler=i===1 && process.argv.includes('--cpu') && await p.context().newCDPSession(p)
      if (profiler) {
        await profiler.send('Profiler.enable')
        await profiler.send('Profiler.setSamplingInterval',{interval:250})
        await profiler.send('Profiler.start')
      }
      await p.waitForFunction(n=>!document.querySelector('#status').title.includes('phase=active') ||
        window.fortisFrames.filter(s=>s.includes('wave 10 active #')).length>=n,uncapped?4:6,{timeout:24000}).catch(async e=>{console.log(await p.evaluate(()=>[document.querySelector('#status').title,window.fortisFrames.map(s=>s.split('\n')[0])]));throw e})
      const combat=await p.evaluate(()=>window.fortisFrames.filter(s=>s.includes('wave 10 active #')))
      if (profiler) {
        const {profile}=await profiler.send('Profiler.stop')
        await profiler.detach()
        fs.writeFileSync(out+'/warm.cpuprofile',JSON.stringify(profile))
      }
      if (moving) await p.keyboard.up('ArrowRight')
      if (uncapped) {
        const stats=await p.evaluate(()=>window.fortisWebGL)
        assert.ok(stats.uiFrames>before.uiFrames && stats.poseRefs>before.poseRefs)
        assert.ok(!stats.error && !stats.uiError && !stats.overlayError && !stats.frameError && !stats.widgetError)
        assert.ok(combat.length>=4,'Need eight seconds of active combat')
        if (moving) assert.ok(combat.some(line=>/Camera moved [1-9]/.test(line)))
        let frames=0,ms=0
        for (const line of combat) {
          assert.match(line,/FPS target removed/)
          const [,duration,count]=line.match(/· ([\d.]+) ms .*?, (\d+) frames/)
          frames+=Number(count)
          ms+=Number(duration)*Number(count)
        }
        const fps=1000*frames/ms
        const {end,groups}=await p.evaluate(()=>({end:window.fortisPacing,groups:window.fortisArchiveReads}))
        const swapWaitMs=pacing && end?.swaps>pacing.swaps
          ? (end.waitMs-pacing.waitMs)/(end.swaps-pacing.swaps) : undefined
        reports.push({moving,frames,ms,fps,archiveReads:(await archiveReads())-reads,groups,swapWaitMs,before,stats})
        fs.writeFileSync(out+'/throughput.json',JSON.stringify(reports,null,2))
        console.log(['opening','warm','rotating'][i],fps.toFixed(2),'FPS')
      }
      fights.push(combat)
      fs.writeFileSync(out+'/sustained.json',JSON.stringify(fights,null,2))
      assert.ok(combat.length)
      for(const line of combat){
        assert.match(line,/GPU \(WebGL\)/)
        assert.match(line,/page focused · visible/)
        assert.match(line,/npcs=7\b/)
        assert.ok(line.includes('smoothing='+smooth))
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
