import {widgetCalls} from './widgets'
import {flushOverlays} from './overlays'
// The shared program contains RuneLite's current UI scaling and colorblind
// shader variants. Recapture its locations whenever RuneLite recompiles it.
function capture(gl:WebGL2RenderingContext) {
  const scene=gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer|null
  const output=gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer|null
  const vao=gl.getParameter(gl.VERTEX_ARRAY_BINDING) as WebGLVertexArrayObject|null
  const texture=gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture|null
  const program=gl.getParameter(gl.CURRENT_PROGRAM) as WebGLProgram|null
  if (!scene || scene===output || !program || !texture || !vao)
    throw Error('Missing RuneLite UI resources')
  const sampler=gl.getUniformLocation(program,'tex')
  const overlay=gl.getUniformLocation(program,'alphaOverlay')
  if (!sampler || !overlay) throw Error('Unexpected RuneLite UI program')
  // GLSL optimizes away unused uniforms in several scaling modes.
  const source=gl.getUniformLocation(program,'sourceDimensions')
  const target=gl.getUniformLocation(program,'targetDimensions')
  const correction=gl.getUniformLocation(program,'colorblindIntensity')
  return {gl,scene,output,vao,texture,program,sampler,overlay,source,target,correction}
}

type Stats={widgetDraws:number,widgetError:string,uiFrames:number,uiError:string}

export function interfaceCalls(context:()=>WebGL2RenderingContext|undefined,stats:Stats) {
  let ui:ReturnType<typeof capture>|undefined
  const widgets=widgetCalls(()=>ui,stats)
  function fail(error:unknown) {
    ui=undefined
    stats.uiError=String(error)
    console.error('[WebGL] Using RuneLite UI compositor',error)
    return 0
  }
  return {
    ...widgets.natives,
    Java_SidePanel_reset:widgets.reset,
    Java_WebGLInterface_bind() {
      const gl=context()
      if (!gl || stats.uiError || gl.isContextLost()) return 0
      try {
        ui=capture(gl)
        return 1
      } catch (error) { return fail(error) }
    },
    Java_WebGLInterface_compose(color:number,width:number,height:number,w:number,h:number,
      linear:number,intensity:number) {
      const gl=context()
      if (!ui || gl!==ui.gl || gl.isContextLost()) return 0
      const {scene,output,texture,program,vao,sampler,source,target,overlay,correction}=ui
      try {
        // The plugin layer belongs above world geometry and beneath
        // overheads, widgets and menus. Resolve MSAA after drawing it.
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,scene)
        flushOverlays(gl,w,h,true)
        widgets.flush(width,height)
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,output)
        gl.clearColor(0,0,0,1)
        gl.clear(gl.COLOR_BUFFER_BIT)
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER,scene)
        gl.blitFramebuffer(0,0,w,h,0,0,w,h,gl.COLOR_BUFFER_BIT,gl.NEAREST)
        gl.viewport(0,0,w,h)
        // RuneLite's interface pixels use premultiplied alpha.
        gl.enable(gl.BLEND)
        gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
        gl.bindTexture(gl.TEXTURE_2D,texture)
        gl.useProgram(program)
        gl.uniform1i(sampler,0)
        gl.uniform2i(source,width,height)
        gl.uniform2i(target,w,h)
        gl.uniform4f(overlay,(color>>>16&255)/255,(color>>>8&255)/255,(color&255)/255,(color>>>24)/255)
        gl.uniform1f(correction,intensity)
        const filter=linear ? gl.LINEAR : gl.NEAREST
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,filter)
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,filter)
        gl.bindVertexArray(vao)
        gl.drawArrays(gl.TRIANGLE_FAN,0,4)
        stats.uiFrames++
        return 1
      } catch (error) { return fail(error) }
      finally {
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,output)
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER,output)
        gl.bindTexture(gl.TEXTURE_2D,null)
        gl.bindVertexArray(null)
        gl.useProgram(null)
        gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA)
        gl.disable(gl.BLEND)
      }
    }
  }
}
