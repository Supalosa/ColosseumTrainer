import {overlayNatives,discardOverlays} from './overlays'
import {frameCalls,setSceneUniforms} from './frame'
import {interfaceCalls} from './interface'
import {AlphaPass,alphaNatives} from './alpha'
import {DynamicPass,modelCalls} from './dynamic'
import {compileScene} from './shaders'
import {drawRanges,identity,projection,Zone} from './scene'

export {compileScene,drawRanges,projection}

// Reuse RuneLite's live texture array, camera UBO, scene FBO
// and immutable zone VAOs. No framebuffer readback or per-vertex JS calls.
class WebGLScene {
  readonly alpha:AlphaPass
  readonly dynamic:DynamicPass
  private program:WebGLProgram
  private locations=new Map<string,WebGLUniformLocation>()
  private matrix=new Float32Array(16)
  private zones=new Map<number,Zone>()
  private hidden=new Set<number>()
  private min=0
  private level=0
  private max=0
  private previous:WebGLProgram|null=null
  private base:WebGLUniformLocation
  private bound=false
  passes=0
  draws=0
  triangles=0
  constructor(private gl:WebGL2RenderingContext,readonly mode:number,animations:Float32Array) {
    const p=this.program=compileScene(gl,mode)
    const stock=gl.getParameter(gl.CURRENT_PROGRAM)
    gl.useProgram(p)
    try {
      this.alpha=new AlphaPass(gl,p)
      this.dynamic=new DynamicPass(gl,p,this.alpha)
      this.base=this.uniform('base')
      gl.uniformBlockBinding(p,gl.getUniformBlockIndex(p,'uniforms'),0)
      gl.uniform1i(this.uniform('textures'),1)
      gl.uniform2fv(this.uniform('textureAnimations[0]'),animations)
      gl.uniformMatrix4fv(this.uniform('entityProj'),false,identity)
      gl.uniform4i(this.uniform('entityTint'),0,0,0,0)
    } catch (error) {
      gl.deleteProgram(p)
      throw error
    } finally { gl.useProgram(stock) }
  }
  private uniform(key:string) {
    let location=this.locations.get(key)
    if (!location) {
      const result=this.gl.getUniformLocation(this.program,key)
      if (!result) throw Error('Missing scene uniform '+key)
      this.locations.set(key,location=result)
    }
    return location
  }
  begin(x:number,y:number,z:number,pitch:number,yaw:number,width:number,height:number,scale:number,
    min:number,level:number,max:number,sky:number,fog:number,distance:number,expanded:number,
    brightness:number,banding:number,light:number,tick:number,intensity:number) {
    const gl=this.gl
    if (!width || !height || gl.isContextLost()) return 0
    this.min=min; this.level=level; this.max=max
    this.hidden.clear()
    this.previous=gl.getParameter(gl.CURRENT_PROGRAM)
    if (!this.previous) return 0
    gl.useProgram(this.program)
    try {
      setSceneUniforms(gl,key=>this.uniform(key),projection(this.matrix,width,height,scale,x,y,z,pitch,yaw),
        this.mode,sky,fog,distance,expanded,brightness,banding,light,tick,intensity)
      this.alpha.begin(x,y,z,min,level,max,this.hidden)
      this.dynamic.begin(x,y,z,pitch,yaw,this.matrix)
    } finally { gl.useProgram(this.previous) }
    return 1
  }
  hide(id:number) { this.hidden.add(id) }
  register(key:number,a:number,b:number,c:number,d:number) {
    const vao=this.gl.getParameter(this.gl.VERTEX_ARRAY_BINDING)
    if (!vao) throw Error('Missing shared zone VAO')
    this.zones.set(key,{vao,levels:[a,b,c,d],roofs:[[],[],[],[]]})
  }
  roof(key:number,level:number,id:number,start:number,end:number) {
    this.zones.get(key)!.roofs[level].push({id,start,end})
  }
  private emit=(first:number,count:number)=>{
    this.gl.drawArrays(this.gl.TRIANGLES,first,count)
    this.draws++
    this.triangles+=count/3
  }
  draw(key:number,x:number,z:number) {
    const zone=this.zones.get(key)
    if (!zone) return 0
    const gl=this.gl
    if (!this.bound) {
      gl.useProgram(this.program)
      this.bound=true
      this.passes++
    }
    gl.uniform3i(this.base,x*1024,0,z*1024)
    gl.bindVertexArray(zone.vao)
    drawRanges(zone,this.min,this.level,this.max,this.hidden,this.emit)
    return 1
  }
  // RuneLite binds its own VAO at each draw but expects its scene shader
  // to remain current when it begins the actor and alpha passes.
  finish() {
    this.alpha.finish()
    if (this.bound) this.gl.useProgram(this.previous)
    this.bound=false
  }
  reset() { this.finish(); this.zones.clear(); this.alpha.reset() }
  dispose() { this.reset(); this.alpha.dispose(); this.dynamic.dispose(); this.gl.deleteProgram(this.program) }
}

export function installWebGL(wasmGC:boolean,standalone=false) {
  let requested=-1
  let context:WebGL2RenderingContext|undefined
  let animations:Float32Array|undefined
  let scene:WebGLScene|undefined
  let generation=0
  const stats={enabled:standalone,pending:false,active:false,frames:0,passes:0,draws:0,triangles:0,registrations:0,error:'',
    overlayDraws:0,overlayShapes:0,overlayImages:0,overlayError:'',
    frameStarts:0,frameError:'',uiFrames:0,uiError:'',widgetDraws:0,widgetError:'',models:0,modelDraws:0,modelTriangles:0,modelBytes:0,modelReuses:0,modelCulls:0,accelerated:0,useWasm:true,poseRefs:0,poseHits:0,poseUploads:0,modelMs:0,
    get reusedOrders(){return scene?.alpha.reusedOrders??0},
    get uploadedOrders(){return scene?.alpha.uploadedOrders??0},
    get alphaDraws(){return scene?.alpha.draws??0},
    get dynamicAlphaDraws(){return scene?.alpha.dynamicDraws??0},
    get sortedFaces(){return scene?.alpha.sortedFaces??0}}
  // CheerpJ owns the context. Identify it by RuneLite's 256 vec2 texture
  // animation upload, and copy that small table once per texture reload.
  const proto=WebGL2RenderingContext.prototype
  const upload=proto.uniform2fv
  proto.uniform2fv=function(location,data,offset=0,length=0) {
    upload.call(this,location,data,offset,length)
    if (!('length' in data) || (length||data.length-offset)!==512 || !location) return
    const program=this.getParameter(this.CURRENT_PROGRAM)
    if (!program || !this.getUniformLocation(program,'textureAnimations[0]')) return
    context=this
    animations=new Float32Array(512)
    for (let i=0;i<512;i++) animations[i]=data[offset+i]
    scene?.dispose()
    scene=undefined
  }
  function fail(error:unknown) {
    stats.active=false
    if (stats.error) return 0
    stats.error=String(error)
    console.error('[WebGL] Using stock RuneLite renderer',error)
    scene?.dispose()
    scene=undefined
    return 0
  }
  const calls={
    ...overlayNatives(()=>context,stats),
    ...frameCalls(()=>context,stats),
    ...interfaceCalls(()=>context,stats),
    ...alphaNatives(()=>scene?.alpha,fail),
    ...modelCalls(()=>context,()=>scene?.dynamic,stats,fail),
    Java_WebGLGpuPlugin_request() {
      const next=stats.error && stats.enabled ? 0 : requested
      requested=-1
      return next
    },
    Java_WebGLGpuPlugin_selected(value:number) {
      stats.pending=false
      stats.enabled=!!value
      if (!value) { stats.active=false; discardOverlays(context) }
    },
    Java_WebGLZones_begin(mode:number,...args:Parameters<WebGLScene['begin']>) {
      discardOverlays(context)
      stats.active=false
      if (!stats.enabled || stats.error || !context || !animations) return 0
      try {
        if (mode!==scene?.mode) {
          scene?.dispose()
          scene=new WebGLScene(context,mode,animations)
          generation++
        }
        const ready=scene.begin(...args)
        stats.frames+=ready
        return ready ? generation : 0
      } catch (e) { return fail(e) }
    },
    Java_WebGLZones_disable() { fail('Java scene adapter unavailable') },
    Java_WebGLZones_hide(id:number) { scene?.hide(id) },
    Java_WebGLZones_register(...args:Parameters<WebGLScene['register']>) {
      try { scene!.register(...args); stats.registrations++ } catch (e) { fail(e) }
    },
    Java_WebGLZones_roof(...args:Parameters<WebGLScene['roof']>) { scene?.roof(...args) },
    Java_WebGLZones_finish() { scene?.finish() },
    Java_WebGLZones_reset() { stats.active=false; scene?.reset() },
    Java_WebGLZones_draw(...args:Parameters<WebGLScene['draw']>) {
      if (!scene) return 0
      try {
        const result=scene.draw(...args)
        stats.active ||= result!==0
        stats.passes=scene.passes
        stats.draws=scene.draws
        stats.triangles=scene.triangles
        return result
      } catch (e) { return fail(e) }
    }
  }
  // Library mode supplies an extra library handle before the Java arguments.
  const natives=wasmGC ? calls : Object.fromEntries(Object.entries(calls).map(([name,fn])=>
    [name,(_lib:unknown,...args:unknown[])=>Reflect.apply(fn,null,args)]))
  return {natives,stats,select(enabled:boolean) { stats.pending=true; requested=enabled ? 1 : 0 }}
}
