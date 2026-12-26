// Local server + PLAYWRIGHT_MODULE=... node desktop/webgl/check.cjs
// Capture only the resolved scene, before RuneLite composites widgets.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const assert = require('node:assert/strict')

async function main() {
  const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']})
  try {
    const page=await browser.newPage({viewport:{width:1250,height:830}})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.on('console',m=>{
      const s=m.text()
      if (/\[desktop\]|\[WebGL\]|GL_INVALID/.test(s)) console.log(s)
      if (/GL_INVALID|INVALID_OPERATION|INVALID_VALUE|Exception in thread|GPU \(WebGL\) disabled/.test(s))
        errors.push(s.slice(0,300))
    })
    const {fortisPreset}=await import('../preset.mjs')
    const settings=[...fortisPreset('seer'),['gpu','drawDistance','70']]
    const overlays=process.argv.includes('--overlays')
    if (overlays) settings.push(['runelite','groundmarkerplugin','true'],
      ['groundMarker','region_7216',JSON.stringify([{regionId:7216,regionX:34,regionY:42,z:0,
        color:'#FFFF00FF',label:'Pillar'}])],
      ['npcindicators','highlightHull','true'],['npcindicators','drawNames','true'])
    const banded=process.argv.includes('--banded')
    if (banded) settings.push(['gpu','smoothBanding','false'])
    if (process.argv.includes('--msaa')) settings.push(['gpu','antiAliasingMode','MSAA_2'])
    await page.addInitScript(settings=>{
      localStorage.setItem('fortis.setup.v1','CLASSIC')
      sessionStorage.setItem('fortis.transfer.v1',JSON.stringify(settings))
      const proto=WebGL2RenderingContext.prototype
      // During camera movement, compare both programs' actual world matrices
      // and check for a zone VAO submitted to both shaders in a single frame.
      const programs=new Map()
      const attach=proto.attachShader
      proto.attachShader=function(program,shader) {
        const source=this.getShaderSource(shader)
        if (source.includes('worldProj')) programs.set(source.includes('// Fortis WebGL scene')?'port':'stock',program)
        return attach.call(this,program,shader)
      }
      const draws=proto.drawArrays
      const used=new Map()
      const poses=new Set()
      const motion=window.motion={frames:0,poses:0,overlap:0,mismatch:0,samples:0}
      proto.drawArrays=function(...args) {
        if (window.audit) {
          const program=this.getParameter(this.CURRENT_PROGRAM)
          if (program===programs.get('port') || program===programs.get('stock')) {
            if (!used.size) motion.samples=this.getParameter(this.SAMPLES)
            const vao=this.getParameter(this.VERTEX_ARRAY_BINDING)
            if (used.has(vao) && used.get(vao)!==program) motion.overlap++
            used.set(vao,program)
          }
        }
        return draws.apply(this,args)
      }
      const blit=proto.blitFramebuffer
      window.captures={}
      proto.blitFramebuffer=function(...args) {
        const result=blit.apply(this,args)
        if (window.audit && [...used.values()].includes(programs.get('port'))) {
          const matrix=p=>this.getUniform(p,this.getUniformLocation(p,'worldProj'))
          const a=matrix(programs.get('stock')),b=matrix(programs.get('port'))
          const banding=p=>this.getUniform(p,this.getUniformLocation(p,'smoothBanding'))
          motion.banding=[banding(programs.get('stock')),banding(programs.get('port'))]
          poses.add(b.join(','))
          motion.frames++
          motion.poses=poses.size
          if (a.some((v,i)=>v!==b[i])) motion.mismatch++
        }
        used.clear()
        const name=window.capture
        if (name && window.fortisWebGL?.active===(name!=='stock')) {
          const gl=this
          const [,,,,,,w,h]=args
          const prior=gl.getParameter(gl.READ_FRAMEBUFFER_BINDING)
          gl.bindFramebuffer(gl.READ_FRAMEBUFFER,gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING))
          const image=new Uint8Array(w*h*4)
          gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,image)
          gl.bindFramebuffer(gl.READ_FRAMEBUFFER,prior)
          window.captures[name]={w,h,image,error:gl.getError()}
          window.capture=null
        }
        return result
      }
    },settings)
    const url=new URL('/desktop.html?renderer=webgl&wasmGC=1&profile=1&setup=skip',process.env.TRAINER_URL||'http://127.0.0.1:8128')
    if (process.argv.includes('--js')) {
      url.searchParams.set('wasmGC','0')
      url.searchParams.set('plugins','lite')
    }
    if (process.argv.includes('--sidebar')) url.searchParams.delete('renderer')
    await page.goto(url.href)
    await page.waitForFunction(()=>!document.querySelector('#loading') ||
      window.fortisWebGL?.error || document.querySelector('#status').dataset.state==='Failed',null,{timeout:300000})
    assert.equal(await page.locator('#loading').count(),0,await page.locator('#loading').allTextContents().then(a=>a.join(' ')))
    assert.equal(await page.evaluate(()=>window.fortisWebGL.error),'')
    if (process.argv.includes('--sidebar')) {
      assert.equal(await page.evaluate(()=>window.fortisWebGL.enabled),false)
      await page.mouse.click(950,262,{delay:120})
      await page.keyboard.type('webgl',{delay:120})
      await page.waitForTimeout(2000)
      if (process.env.SCREENSHOT) await page.screenshot({path:process.env.SCREENSHOT})
      await page.mouse.click(1089,306,{delay:150})
      await page.waitForFunction(()=>window.fortisWebGL.enabled &&
        document.querySelector('#zone-mode').value==='webgl',null,{timeout:30000})
    }
    await page.waitForFunction(()=>window.fortisWebGL.draws>0 && window.fortisFrames.length>=2,null,{timeout:90000})
    async function compare() {
      for (const name of ['stock','port']) {
        await page.selectOption('#zone-mode',name==='stock'?'stock':'webgl')
        await page.evaluate(id=>window.capture=id,name)
        await page.waitForFunction(()=>!window.capture,null,{timeout:30000})
      }
      const result=await page.evaluate(()=>{
        const {stock,port}=window.captures
        if (stock.error || port.error || stock.w!==port.w || stock.h!==port.h) throw Error('Invalid scene capture')
        let sum=0,changed=0
        const colors=new Set()
        for(let i=0;i<stock.image.length;i+=4) {
          let peak=0
          for(let j=i;j<i+3;j++) {
            const d=Math.abs(stock.image[j]-port.image[j])
            sum+=d
            peak=Math.max(peak,d)
          }
          if(peak>4) changed++
          colors.add((stock.image[i]<<16)|(stock.image[i+1]<<8)|stock.image[i+2])
        }
        const pixels=stock.w*stock.h
        return {width:stock.w,height:stock.h,colors:colors.size,changed:changed/pixels,meanError:sum/(3*pixels)}
      })
      console.log('Scene comparison',result)
      assert.ok(result.colors>100,'Missing scene colors')
      // Allow for idle animations and texture ticks.
      assert.ok(result.changed<0.02 && result.meanError<(banded ? 0.1 : 1),'Scene differs from RuneLite')
    }
    await compare()
    const yaw=()=>page.evaluate(()=>document.querySelector('#status').title.match(/yaw=(\d+)/)?.[1])
    const initial=await yaw()
    await page.evaluate(()=>window.audit=true)
    // Establish an actual pre-turn pose. SwiftShader may complete the
    // entire key press between two blits on a loaded machine.
    await page.waitForFunction(()=>window.motion.poses>0,null,{timeout:30000})
    await page.mouse.click(257,279,{delay:150}) // Inert setup panel background restores applet focus.
    await page.keyboard.down('ArrowLeft')
    await page.waitForFunction(()=>window.motion.poses>=2,null,{timeout:4500}).catch(error=>{
      if (error.name!=='TimeoutError') throw error
    })
    await page.keyboard.up('ArrowLeft')
    await page.waitForTimeout(1800)
    if (await yaw()===initial || await page.evaluate(()=>window.motion.poses<2)) {
      await page.mouse.move(150,306)
      await page.mouse.down({button:'middle'})
      await page.waitForTimeout(300)
      await page.mouse.move(230,310,{steps:20})
      await page.waitForTimeout(500)
      await page.mouse.up({button:'middle'})
      await page.waitForTimeout(1600)
    }
    assert.notEqual(await yaw(),initial,'Expected a second camera angle')
    // The yaw target updates before a slow renderer presents the new pose.
    await page.waitForFunction(()=>window.motion.poses>=2,null,{timeout:20000})
    const motion=await page.evaluate(()=>{window.audit=false;return window.motion})
    console.log('Camera motion',motion)
    assert.deepEqual(motion.banding,banded ? [1,1] : [0,0])
    if (process.argv.includes('--msaa')) assert.ok(motion.samples>=2,'Expected multisampled scene')
    assert.ok(motion.poses>=2 && !motion.overlap && !motion.mismatch)
    await compare()
    const before=await page.evaluate(()=>window.fortisWebGL)
    console.log('Setup',before)
    await page.mouse.move(366,435,{steps:4})
    await page.mouse.click(366,435,{delay:300})
    await page.waitForFunction(()=>window.fortisFrames.some(s=>s.includes(' active #') && s.includes('npcs=7') && s.includes('GPU (WebGL)')),null,{timeout:90000})
    if (process.env.COMBAT_SCREENSHOT) await page.screenshot({path:process.env.COMBAT_SCREENSHOT})
    const stats=await page.evaluate(()=>window.fortisWebGL)
    console.log('Wave 10',stats)
    assert.ok(stats.draws>before.draws && stats.triangles>0 && !stats.error)
    assert.ok(!stats.frameError && stats.frameStarts>before.frameStarts,'WebGL frame setup inactive')
    assert.ok(!stats.uiError && stats.uiFrames>before.uiFrames,'WebGL UI compositor inactive')
    assert.ok(stats.models>before.models && stats.modelTriangles>before.modelTriangles &&
      stats.modelDraws>before.modelDraws,'WebGL dynamic model pass inactive')
    assert.ok(stats.passes>0 && stats.passes<stats.draws,'Expected grouped zone draws')
    assert.ok(stats.dynamicAlphaDraws>before.dynamicAlphaDraws && stats.alphaDraws>before.alphaDraws,
      'WebGL transparency pass inactive')
    assert.ok(!stats.overlayError && stats.overlayDraws>before.overlayDraws && stats.overlayShapes>before.overlayShapes,
      'NPC Indicators did not render through the plugin overlay bridge')
    if (overlays) {
      assert.ok(before.overlayShapes>0 && before.overlayImages>0,'Labeled ground marker missing')
      assert.ok(stats.overlayImages>before.overlayImages,'NPC labels missing')
    }
    assert.deepEqual(errors,[])
    console.log('Wave 10 passed')
  } finally { await browser.close() }
}
main().catch(e=>{console.error(e);process.exitCode=1})
