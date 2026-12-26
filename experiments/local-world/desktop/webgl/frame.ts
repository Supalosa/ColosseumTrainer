import {identity,projection} from './scene'

// The WebGL and Java paths use distinct shaders. Keep RuneLite's program
// current and ready for fallback draws even on a frame started from JS.
export function setSceneUniforms(gl:WebGL2RenderingContext,
  uniform:(name:string)=>WebGLUniformLocation|null,matrix:Float32Array,mode:number,
  sky:number,fog:number,distance:number,expanded:number,brightness:number,banding:number,
  light:number,tick:number,intensity:number) {
  gl.uniformMatrix4fv(uniform('worldProj'),false,matrix)
  gl.uniform1i(uniform('useFog'),fog>0?1:0)
  gl.uniform1i(uniform('fogDepth'),fog)
  gl.uniform4f(uniform('fogColor'),(sky>>>16&255)/255,(sky>>>8&255)/255,(sky&255)/255,1)
  gl.uniform1i(uniform('drawDistance'),distance*128)
  gl.uniform1i(uniform('expandedMapLoadingChunks'),expanded)
  gl.uniform1f(uniform('brightness'),brightness)
  gl.uniform1f(uniform('smoothBanding'),banding)
  gl.uniform1f(uniform('textureLightMode'),light)
  gl.uniform1i(uniform('tick'),tick&127)
  if (mode) gl.uniform1f(uniform('colorblindIntensity'),intensity)
}

class Frame {
  private locations=new Map<string,WebGLUniformLocation|null>()
  private matrix=new Float32Array(16)
  // std140 pads the 5 camera floats to two vec4s.
  private camera=new Float32Array(8)
  private target:WebGLFramebuffer|null=null
  constructor(readonly gl:WebGL2RenderingContext,private program:WebGLProgram,
    private scene:WebGLFramebuffer,private ubo:WebGLBuffer) {}

  private uniform=(key:string)=>{
    let value=this.locations.get(key)
    if (value===undefined) {
      value=this.gl.getUniformLocation(this.program,key)
      this.locations.set(key,value)
    }
    return value
  }

  start(x:number,y:number,z:number,pitch:number,yaw:number,cameraYaw:number,cameraPitch:number,
    scale:number,viewX:number,viewY:number,width:number,height:number,cw:number,ch:number,
    sw:number,sh:number,dpiX:number,dpiY:number,sky:number,fog:number,distance:number,
    expanded:number,brightness:number,banding:number,light:number,tick:number,mode:number,intensity:number) {
    const gl=this.gl
    if (!(dpiX>0 && dpiY>0)) throw Error("Invalid viewport scale")
    // RuneLite leaves AWT's current draw target bound after presentation.
    this.target=gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING)
    this.camera[0]=cameraYaw
    this.camera[1]=cameraPitch
    this.camera[2]=x
    this.camera[3]=y
    this.camera[4]=z
    gl.bindBufferBase(gl.UNIFORM_BUFFER,0,this.ubo)
    gl.bufferData(gl.UNIFORM_BUFFER,this.camera,gl.DYNAMIC_DRAW)
    gl.bindBuffer(gl.UNIFORM_BUFFER,null)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,this.scene)

    const matrix=projection(this.matrix,width,height,scale,x,y,z,pitch,yaw)
    // Pad stretched viewports by one pixel on each side, as in 1.13.10.
    if (sw && sh) {
      const sx=sw/cw, sy=sh/ch
      viewX=Math.floor(viewX*sx)-1
      viewY=Math.floor(viewY*sy)-1
      width=Math.ceil(width*sx)+2
      height=Math.ceil(height*sy)+2
      ch=sh
    }
    gl.viewport(Math.trunc(viewX*dpiX),Math.trunc((ch-height-viewY)*dpiY),
      Math.trunc(width*dpiX),Math.trunc(height*dpiY))

    gl.useProgram(this.program)
    setSceneUniforms(gl,this.uniform,matrix,mode,sky,fog,distance,expanded,brightness,
      banding,light,tick,intensity)
    gl.uniformMatrix4fv(this.uniform('entityProj'),false,identity)
    gl.uniform4i(this.uniform('entityTint'),0,0,0,0)

    gl.enable(gl.CULL_FACE)
    gl.enable(gl.BLEND)
    gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE)
    gl.depthFunc(gl.GREATER)
    gl.enable(gl.DEPTH_TEST)
    gl.clearColor((sky>>>16&255)/255,(sky>>>8&255)/255,(sky&255)/255,1)
    gl.clearDepth(0)
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
  }

  finish() {
    const gl=this.gl
    gl.disable(gl.BLEND)
    gl.disable(gl.CULL_FACE)
    gl.disable(gl.DEPTH_TEST)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,this.target)
  }
}

export function frameCalls(context:()=>WebGL2RenderingContext|undefined,
  stats:{enabled:boolean,error:string,frameStarts:number,frameError:string}) {
  let frame:Frame|undefined
  function fail(error:unknown) {
    stats.frameError=String(error)
    console.warn('[WebGL] Using RuneLite frame setup',error)
    frame=undefined
    return 0
  }
  return {
    Java_WebGLFrame_retain() {
      frame=undefined
      const gl=context()
      if (!gl || stats.frameError || gl.isContextLost()) return 0
      try {
        const program=gl.getParameter(gl.CURRENT_PROGRAM)
        const fbo=gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING)
        const ubo=gl.getIndexedParameter(gl.UNIFORM_BUFFER_BINDING,0)
        if (!program || !fbo || !ubo) return 0
        frame=new Frame(gl,program,fbo,ubo)
        return 1
      } catch (e) { return fail(e) }
    },
    Java_WebGLFrame_start(...args:Parameters<Frame['start']>) {
      if (!frame || frame.gl!==context() || !stats.enabled || stats.error || frame.gl.isContextLost()) return 0
      try {
        frame.start(...args)
        stats.frameStarts++
        return 1
      } catch (e) {
        frame.finish()
        return fail(e)
      }
    },
    Java_WebGLFrame_finish() {
      if (!frame) return 0
      try {
        frame.finish()
        return 1
      } catch (e) { return fail(e) }
    }
  }
}
