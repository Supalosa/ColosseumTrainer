// Exercise the real WebGL widget pass without CheerpJ or the game cache.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const {buildSync}=require('../../../../../osrs-sdk/node_modules/esbuild')
const assert=require('node:assert/strict')
const path=require('node:path')
async function main(){
  const script=buildSync({entryPoints:[path.join(__dirname,'widgets.ts')],format:'iife',
    globalName:'widgets',bundle:true,write:false}).outputFiles[0].text
  const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']})
  try {
    const p=await browser.newPage()
    await p.addScriptTag({content:script})
    const result=await p.evaluate(()=>{
      const gl=document.createElement('canvas').getContext('webgl2')
      const texture=gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D,texture)
      gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,765,503)
      gl.texSubImage2D(gl.TEXTURE_2D,0,565,203,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([12,34,56,255]))
      const stats={widgetDraws:0,widgetError:''}
      const calls=widgets.widgetCalls(()=>({gl,texture}),stats)
      const send=(name,...args)=>calls.natives['Java_SidePanel_'+name](...args)
      send('sprite',20,0,88,60,1)
      for(let i=0;i<88*60;i+=8) send('pixels',...Array(8).fill(0x804020))
      send('sprite',2,10,2,1,0)
      send('pixels',0xff0033,0,0,0,0,0,0,0)
      send('queue')
      calls.reset()
      calls.flush(765,503)
      send('queue')
      calls.flush(765,503)
      calls.flush(765,503)
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING))
      const pixel=(x,y)=>{
        const rgba=new Uint8Array(4)
        gl.readPixels(x,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,rgba)
        return [...rgba]
      }
      const before=[[565,203],[544,195],[743,475],[744,475],[526,205],[527,205]].map(a=>pixel(...a))
      const bound=calls.natives.Java_WebGLInterface_bindPixels(765,503)
      gl.texSubImage2D(gl.TEXTURE_2D,0,565,203,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([73,42,17,255]))
      send('queue')
      calls.flush(765,503)
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING))
      return {stats,bound,pixels:before,converted:[pixel(565,203),pixel(544,195)],error:gl.getError()}
    })
    assert.deepEqual(result,{stats:{widgetDraws:2,widgetError:''},error:0,bound:1,converted:[[17,42,73,255],[53,26,13,106]],
      pixels:[[12,34,56,255],[53,26,13,106],[53,26,13,106],[0,0,0,0],[255,0,51,255],[0,0,0,0]]})
    console.log('Widget position, tile bounds, foreground ordering and reset passed')
  } finally {await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
