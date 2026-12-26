// Standalone Chromium test. No game assets or local HTTP server required.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const {buildSync}=require('../../../../../osrs-sdk/node_modules/esbuild')
const assert=require('node:assert/strict')
const path=require('node:path')

async function main() {
  const js=buildSync({entryPoints:[path.join(__dirname,'overlays.ts')],format:'iife',
    globalName:'overlays',bundle:true,write:false}).outputFiles[0].text
  const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']})
  try {
    const page=await browser.newPage()
    page.on('console',m=>{if (m.type()==='warning' || m.type()==='error') console.log(m.text())})
    await page.addScriptTag({content:js})
    for (const msaa of [false,true]) for (const composing of [false,true]) {
      const result=await page.evaluate(({msaa,composing})=>{
        const canvas=document.createElement('canvas')
        const w=canvas.width=128,h=canvas.height=128
        const gl=canvas.getContext('webgl2',{antialias:false})
        if (!gl) throw Error('WebGL2 unavailable')
        const stats={enabled:true,error:'',uiError:'',overlayError:'',overlayDraws:0,overlayShapes:0,overlayImages:0}
        const natives=overlays.overlayNatives(()=>gl,stats)
        const send=(fn,...args)=>natives['Java_WebGLOverlays_'+fn](...args)
        const check=(ok,message)=>{if (!ok) throw Error(message+' '+stats.overlayError)}
        const framebuffer=gl.createFramebuffer(),color=gl.createRenderbuffer()
        gl.bindFramebuffer(gl.FRAMEBUFFER,framebuffer)
        gl.bindRenderbuffer(gl.RENDERBUFFER,color)
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER,msaa?4:0,gl.RGBA8,w,h)
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.RENDERBUFFER,color)
        check(gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE,'Framebuffer incomplete')
        gl.clearColor(0,0,0,1)
        gl.clear(gl.COLOR_BUFFER_BIT)
        const oldVao=gl.createVertexArray(),buffer=gl.createBuffer(),pbo=gl.createBuffer()
        gl.bindVertexArray(oldVao)
        gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
        gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,pbo)
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true)
        gl.pixelStorei(gl.UNPACK_SKIP_ROWS,4)
        gl.viewport(2,3,12,13)
        gl.scissor(2,1,9,10)
        gl.enable(gl.DEPTH_TEST)
        gl.enable(gl.CULL_FACE)
        gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE)
        gl.colorMask(false,true,false,true)
        const oldTexture=gl.createTexture(),sampler=gl.createSampler()
        gl.bindTexture(gl.TEXTURE_2D,oldTexture)
        gl.bindSampler(0,sampler)
        gl.activeTexture(gl.TEXTURE1)
        const state=()=>JSON.stringify(['VIEWPORT','SCISSOR_BOX','COLOR_WRITEMASK','CULL_FACE',
          'BLEND','DEPTH_TEST','BLEND_SRC_RGB','BLEND_DST_RGB','BLEND_SRC_ALPHA','BLEND_DST_ALPHA',
          'ACTIVE_TEXTURE','UNPACK_SKIP_ROWS','UNPACK_FLIP_Y_WEBGL'].map(k=>gl.getParameter(gl[k])))
        const before=state()
        check(send('begin',64,64)===1,'begin')
        send('clip',2,2,60,60)
        send('rect',0,0,20,20,0xffff0000,0,0)
        send('polygon',0x8000ff00,0,10,1)
        send('points',10,10,30,10,30,30,10,30)
        check(send('endPath',1),'convex fill')
        send('polygon',0xff0000ff,2,10,1)
        send('points',32,8,42,8,42,22,32,22)
        check(send('endPath',1),'miter outline')
        send('line',8,40,20,40,0xff00ffff,3,0)
        send('polygon',0xffffff00,0,10,0)
        send('points',40,40,60,40,60,46,46,46)
        send('point',46,60); send('point',40,60)
        check(send('endPath',1),'concave fill')
        send('clip',0,0,64,64)
        check(send('image',8,45,5,16,16,-1)===0,'expected image miss')
        send('bitmap',8,4,4)
        // Two extra WasmGC arguments must not leak into the next row.
        for (const [a,b] of [[0xffffffff,0xffff0000],[0xff00ff00,0x800000ff]])
          send('pixels',a,a,b,b,a,a,b,b,6037248,14081644)
        check(send('image',8,45,5,16,16,-1)===1,'image')
        check(send('finish')===1,'finish')
        const get=gl.getParameter
        if (composing) gl.getParameter=function(key){
          if ([gl.SCISSOR_BOX,gl.BLEND_SRC_RGB,gl.BLEND_DST_RGB,gl.BLEND_SRC_ALPHA,
               gl.BLEND_DST_ALPHA,gl.BLEND_EQUATION_RGB,gl.BLEND_EQUATION_ALPHA].includes(key))
            throw Error('synchronous overlay state read')
          return get.call(this,key)
        }
        overlays.flushOverlays(gl,w,h,composing)
        gl.getParameter=get
        check(gl.getError()===0,'GL error')
        if (composing) {
          check(!gl.isEnabled(gl.SCISSOR_TEST),'UI would be clipped')
          check(gl.getParameter(gl.ACTIVE_TEXTURE)===gl.TEXTURE0,'wrong UI texture unit')
        } else {
          check(before===state(),'changed GL state')
          check(gl.getParameter(gl.VERTEX_ARRAY_BINDING)===oldVao,'changed VAO')
        }
        check(gl.getParameter(gl.ARRAY_BUFFER_BINDING)===buffer &&
          gl.getParameter(gl.PIXEL_UNPACK_BUFFER_BINDING)===pbo &&
          gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING)===framebuffer,'changed GL handles')
        gl.activeTexture(gl.TEXTURE0)
        check(gl.getParameter(gl.TEXTURE_BINDING_2D)===oldTexture &&
          gl.getParameter(gl.SAMPLER_BINDING)===sampler,'changed texture binding')
        overlays.flushOverlays(gl,w,h)
        check(stats.overlayDraws===2,'duplicate flush')
        send('begin',64,64)
        check(send('image',8,4,4,8,8,0xff00ffff)===1,'cache miss')
        send('finish')
        overlays.discardOverlays(gl)
        overlays.flushOverlays(gl,w,h)
        check(stats.overlayDraws===2,'stale commands')
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,null)
        gl.blitFramebuffer(0,0,w,h,0,0,w,h,gl.COLOR_BUFFER_BIT,gl.NEAREST)
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null)
        const pixels=new Uint8Array(w*h*4)
        gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
        check(gl.getError()===0,'readback failed')
        const rgb=(x,y)=>{
          const offset=((h-1-y*2)*w+x*2)*4
          return [...pixels.slice(offset,offset+3)]
        }
        return {stats,pixels:[[1,1],[3,3],[15,15],[32,15],[38,15],[12,40],[43,53],
          [54,53],[48,8],[57,8],[48,18],[57,18]].map(pair=>rgb(...pair))}
      },{msaa,composing})
      assert.deepEqual(result.pixels,[[0,0,0],[255,0,0],[127,128,0],[0,0,255],
        [0,0,0],[0,255,255],[255,255,0],[0,0,0],[255,255,255],[255,0,0],[0,255,0],[0,0,128]])
      assert.equal(result.stats.overlayShapes,5)
      assert.equal(result.stats.overlayImages,1)
      assert.equal(result.stats.overlayError,'')
      console.log('Overlay pixel, clipping, cache, order and GL state checks passed',{msaa,composing})
    }
  } finally { await browser.close() }
}
main().catch(e=>{console.error(e);process.exitCode=1})
