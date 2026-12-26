import {ModelData,ModelPose,ModelUploader} from './models'
import {AlphaPass} from './alpha'

// Matches WebGLModels.java. Views live only for the duration of the bulk
// upload callback, before CheerpJ can reuse or grow its backing memory.
class Packet {
  private offset=0
  constructor(private buffer:ArrayBufferLike,private start:number,readonly size:number) {}
  peek() { return new Int32Array(this.buffer,this.start+this.offset,1)[0] }
  // Model data normally aliases CheerpJ scratch space. Retain only registered
  // poses and copy exactly their packet, excluding adjacent actors.
  copy(start:number) {
    return new Uint8Array(this.buffer,this.start+start,this.offset-start).slice()
  }
  get position() { return this.offset }
  get remaining() { return this.size-this.offset }
  private take(bytes:number) {
    if (bytes<0 || bytes>this.remaining) throw Error('Invalid model array length')
    const at=this.start+this.offset
    this.offset+=(bytes+3)&~3
    return at
  }
  ints(n:number) { return new Int32Array(this.buffer,this.take(n*4),n) }
  private floats(n:number) { return new Float32Array(this.buffer,this.take(n*4),n) }
  private bytes(n:number) { return new Int8Array(this.buffer,this.take(n),n) }
  read(h:Int32Array):ModelData {
    const [v,n,t,flags]=h
    const model:ModelData={
      vertexCount:v,faceCount:n,diameter:h[12],radius:h[13],transparency:h[14],
      hue:h[15],saturation:h[16],luminance:h[17],amount:h[18],
      vx:this.floats(v),vy:this.floats(v),vz:this.floats(v),
      i1:this.ints(n),i2:this.ints(n),i3:this.ints(n),
      c1:this.ints(n),c2:this.ints(n),c3:this.ints(n),
      t1:t?this.ints(t):null,t2:t?this.ints(t):null,t3:t?this.ints(t):null,
      textures:flags&32?new Int16Array(this.buffer,this.take(2*n),n):null,
      textureFaces:flags&64?this.bytes(n):null,transparencies:flags&4?this.bytes(n):null,
      bias:flags&8?this.bytes(n):null,priorities:flags&16?this.bytes(n):null
    }
    model.packet=new Uint8Array(this.buffer,h.byteOffset,this.start+this.offset-h.byteOffset)
    return model
  }
}

// Same 24-byte vertex format as RuneLite's dynamic VAO.
function bindStream(gl:WebGL2RenderingContext,vao:WebGLVertexArrayObject,vbo:WebGLBuffer) {
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER,vbo)
    for (let i=0;i<3;i++) gl.enableVertexAttribArray(i)
    gl.vertexAttribPointer(0,3,gl.FLOAT,false,24,0)
    gl.vertexAttribIPointer(1,1,gl.INT,24,12)
    gl.vertexAttribIPointer(2,4,gl.SHORT,24,16)
}

class Stream {
  readonly vao:WebGLVertexArrayObject
  private vbo:WebGLBuffer
  private data=new Int32Array(16384)
  length=0
  constructor(private gl:WebGL2RenderingContext) {
    const vao=gl.createVertexArray(),vbo=gl.createBuffer()
    if (!vao || !vbo) throw Error('Unable to allocate model stream')
    this.vao=vao
    this.vbo=vbo
    bindStream(gl,vao,vbo)
    gl.bindVertexArray(null)
    gl.bindBuffer(gl.ARRAY_BUFFER,null)
  }
  append(words:Int32Array) {
    if (this.length+words.length>this.data.length) {
      const next=new Int32Array(Math.max(this.data.length*2,this.length+words.length))
      next.set(this.data)
      this.data=next
    }
    this.data.set(words,this.length)
    this.length+=words.length
  }
  upload() {
    if (!this.length) return
    const gl=this.gl
    gl.bindBuffer(gl.ARRAY_BUFFER,this.vbo)
    gl.bufferData(gl.ARRAY_BUFFER,this.data,gl.STREAM_DRAW,0,this.length)
    gl.bindBuffer(gl.ARRAY_BUFFER,null)
  }
  dispose() {
    this.gl.deleteVertexArray(this.vao)
    this.gl.deleteBuffer(this.vbo)
  }
}

type Resident={vao:WebGLVertexArrayObject,vbo:WebGLBuffer,solid:number,alpha:number}
type Saved={model:ModelData,priority:boolean,sorted:boolean}

export class DynamicPass {
  private saved=new Map<number,Saved>()
  private resident=new Map<string,Resident>()
  private gpuBytes=0
  private readonly spare:Resident[]=[]
  private scratch=new Int32Array(0)
  private recycle(mesh:Resident) {
    if(this.spare.length<16) this.spare.push(mesh)
    else this.free(mesh)
  }
  private batchTriangles=0
  private batchRefs=0
  references=0
  gpuHits=0
  gpuUploads=0
  private free(mesh:Resident) {
    this.gl.deleteBuffer(mesh.vbo)
    this.gl.deleteVertexArray(mesh.vao)
    this.gpuBytes-=(mesh.solid+mesh.alpha)*24
  }
  release(id:number) {
    this.snapshotLength=0
    if (id) {
      this.saved.delete(id)
      return // ids are unique until a full reset, VBOs expire by LRU
    }
    this.saved.clear()
    for(const mesh of this.spare) this.free(mesh)
    this.spare.length=0
    for (const mesh of this.resident.values()) this.free(mesh)
    this.resident.clear()
  }
  private geometry(id:number,saved:Saved,pose:ModelPose,preparing=false) {
    // RuneLite sorting, projection and texture UVs may all depend on the
    // camera. Rebuild from the local pose whenever any input changes.
    const key=[id,pose.x,pose.y,pose.z,pose.orientation].join('/')
    const cached=this.resident.get(key)
    if (cached) {
      this.resident.delete(key)
      this.resident.set(key,cached)
      this.gpuHits++
      return cached
    }
    const {opaque,alpha}=this.uploader.upload(saved.model,pose,preparing ? undefined : this.clip)
    const size=opaque.length+alpha.length
    // No draw ranges will reference this VAO. Avoid allocating a resident
    // buffer or retaining the contents of a recycled one for an empty pose.
    if (!size) return {vao:this.opaque.vao,solid:0,alpha:0}
    const gl=this.gl
    let mesh=this.spare.pop()
    if (!mesh) {
      const vao=gl.createVertexArray(),vbo=gl.createBuffer()
      if (!vao || !vbo) throw Error('Cannot allocate pose geometry')
      bindStream(gl,vao,vbo)
      gl.bindVertexArray(null)
      mesh={vao,vbo,solid:0,alpha:0}
    } else {
      this.gpuBytes-=(mesh.solid+mesh.alpha)*24
      gl.bindBuffer(gl.ARRAY_BUFFER,mesh.vbo)
    }
    // Single-stream poses are already contiguous in the uploader.
    let words=opaque.length ? opaque : alpha
    if (opaque.length && alpha.length) {
      if (this.scratch.length<size) this.scratch=new Int32Array(size)
      this.scratch.set(opaque)
      this.scratch.set(alpha,opaque.length)
      words=this.scratch
    }
    gl.bufferData(gl.ARRAY_BUFFER,words,gl.DYNAMIC_DRAW,0,size)
    gl.bindBuffer(gl.ARRAY_BUFFER,null)
    mesh.solid=opaque.length/6
    mesh.alpha=alpha.length/6
    this.gpuBytes+=size*4
    this.gpuUploads++
    if (preparing) this.recycle(mesh)
    else this.resident.set(key,mesh)
    return mesh
  }
  private uploader=new ModelUploader()
  private clip?:Float32Array
  set useWasm(enabled:boolean) { this.uploader.useWasm=enabled }
  get accelerated() { return this.uploader.accelerated }
  get culled() { return this.uploader.culled }
  private opaque:Stream
  private transparent:Stream
  private ranges:{vao:WebGLVertexArrayObject,first:number,end:number,priority:boolean}[]=[]
  private alphaRanges:Parameters<AlphaPass['add']>[]=[]
  // CheerpJ can reuse its own memory as soon as bufferData returns.
  // Alternate two owned buffers so the last submitted packet is already
  // the snapshot, including when pose warmup runs between live frames.
  private staging=new Uint8Array(0)
  private snapshot=new Int32Array(0)
  stage(data:ArrayBufferView) {
    if (this.staging.length<data.byteLength) this.staging=new Uint8Array(data.byteLength)
    this.staging.set(new Uint8Array(data.buffer,data.byteOffset,data.byteLength))
    return this.staging.subarray(0,data.byteLength)
  }
  private snapshotLength=0
  private sameCamera=false
  private reused=false
  private batchModels=0
  reuses=0
  private camera!:Pick<ModelPose,'cameraX'|'cameraY'|'cameraZ'|'pitch'|'yaw'>
  private base:WebGLUniformLocation|null
  private tint:WebGLUniformLocation|null
  models=0
  triangles=0
  draws=0
  constructor(private gl:WebGL2RenderingContext,private program:WebGLProgram,private alpha:AlphaPass) {
    this.opaque=new Stream(gl)
    this.transparent=new Stream(gl)
    this.base=gl.getUniformLocation(program,'base')
    this.tint=gl.getUniformLocation(program,'entityTint')
  }
  begin(cameraX:number,cameraY:number,cameraZ:number,pitch:number,yaw:number,clip?:Float32Array) {
    const prev=this.camera
    this.sameCamera=prev && prev.cameraX===cameraX && prev.cameraY===cameraY &&
      prev.cameraZ===cameraZ && prev.pitch===pitch && prev.yaw===yaw
    // Viewport resize and zoom change visibility even for a fixed camera.
    // The scene rewrites the same matrix in place before begin().
    if (clip) {
      if (!this.clip) { this.clip=new Float32Array(16); this.sameCamera=false }
      if (this.sameCamera) for (let i=0;i<16;i++) if (this.clip[i]!==clip[i]) {
        this.sameCamera=false
        break
      }
      this.clip.set(clip)
    } else if (this.clip) { this.clip=undefined; this.sameCamera=false }
    this.camera={cameraX,cameraY,cameraZ,pitch,yaw}
    // Never reuse an old projection if the camera moved on an empty frame.
    if (!this.sameCamera) {
      this.snapshotLength=0
      for (const mesh of this.resident.values()) this.recycle(mesh)
      this.resident.clear()
    }
    while (this.resident.size && (this.gpuBytes>32*1024*1024 || this.resident.size>192)) {
      const [key,mesh]=this.resident.entries().next().value!
      this.recycle(mesh)
      this.resident.delete(key)
      this.snapshotLength=0
    }
  }
  private matches(words:Int32Array) {
    if (!this.sameCamera || words.length!==this.snapshotLength) return false
    for (let i=0;i<words.length;i++) if (words[i]!==this.snapshot[i]) return false
    return true
  }
  prime(data:ArrayBufferView) {
    // Retain the local pose. Run the normal projection/upload path to prime
    // the uploader and buffer pool, without touching the visible draw lists.
    const copy=new Uint8Array(data.buffer,data.byteOffset,data.byteLength).slice()
    const packet=new Packet(copy.buffer,0,copy.length)
    const h=packet.ints(19), id=h[3]>>>8
    const model=packet.read(h)
    if (!id || packet.remaining || this.saved.has(id)) throw Error('Invalid warmup pose')
    const saved={model,priority:!!(h[3]&1),sorted:!!(h[3]&2)}
    const pose={...this.camera,x:h[4],y:h[5],z:h[6],orientation:h[7],
      sorted:saved.sorted,prioritySort:saved.priority}
    this.geometry(id,saved,pose,true)
    this.saved.set(id,saved)
  }
  consume(data:ArrayBufferView) {
    // The client often submits identical poses on successive frames.
    // Keep both streams on the GPU, but re-register their transparent
    // ranges for sorting alongside the current static scenery.
    const words=new Int32Array(data.buffer,data.byteOffset,data.byteLength/4)
    this.reused=this.matches(words)
    if (this.reused) {
      for (const range of this.alphaRanges) this.alpha.add(...range)
      this.models+=this.batchModels
      this.triangles+=this.batchTriangles
      this.references+=this.batchRefs
      this.gpuHits+=this.batchRefs
      this.reuses++
      return
    }
    this.batchTriangles=this.batchRefs=0
    this.ranges.length=this.alphaRanges.length=this.opaque.length=this.transparent.length=this.batchModels=0
    if (data.buffer===this.staging.buffer && !data.byteOffset) {
      this.staging=new Uint8Array(this.snapshot.buffer)
      this.snapshot=new Int32Array(data.buffer)
    } else {
      // Direct callers retain ownership of their source arrays.
      if (this.snapshot.length<words.length) this.snapshot=new Int32Array(words.length)
      this.snapshot.set(words)
    }
    this.snapshotLength=words.length
    const packet=new Packet(data.buffer,data.byteOffset,data.byteLength)
    while (packet.remaining) {
      const start=packet.position
      const reference=packet.peek()<0
      const h=packet.ints(reference?9:19)
      const id=reference ? -h[0] : h[3]>>>8
      const at=reference?1:4
      const x=h[at],y=h[at+1],z=h[at+2],orientation=h[at+3]
      let saved:Saved
      if (reference) {
        const found=this.saved.get(id)
        if (!found) throw Error('Unknown NPC pose '+id)
        saved=found
        this.batchRefs++
        this.references++
      } else {
        let model=packet.read(h)
        if (id) {
          const copy=packet.copy(start)
          const local=new Packet(copy.buffer,0,copy.length)
          model=local.read(local.ints(19))
        }
        saved={model,priority:!!(h[3]&1),sorted:!!(h[3]&2)}
        if (id) this.saved.set(id,saved)
      }
      const {priority,sorted}=saved
      const pose={...this.camera,x,y,z,orientation,sorted,prioritySort:priority}
      let vao=this.opaque.vao,alphaVao=this.transparent.vao
      let first=this.opaque.length/6,alphaFirst=this.transparent.length/6
      let solid,transparent
      if (id) {
        const mesh=this.geometry(id,saved,pose)
        vao=alphaVao=mesh.vao
        first=0
        alphaFirst=solid=mesh.solid
        transparent=mesh.alpha
      } else {
        const {opaque,alpha}=this.uploader.upload(saved.model,pose,this.clip)
        solid=opaque.length/6
        transparent=alpha.length/6
        this.opaque.append(opaque)
        this.transparent.append(alpha)
      }
      this.models++
      this.batchModels++
      this.batchTriangles+=(solid+transparent)/3
      this.triangles+=(solid+transparent)/3
      if (solid) {
        const end=first+solid,last=this.ranges[this.ranges.length-1]
        if (last?.priority===priority && last.vao===vao && last.end===first) last.end=end
        else this.ranges.push({vao,first,end,priority})
      }
      if (transparent) {
        const range:Parameters<AlphaPass['add']>=[h[at+4],h[at+5],h[at+6],x&1023,h[at+7],z&1023,alphaVao,
          alphaFirst,transparent]
        this.alphaRanges.push(range)
        this.alpha.add(...range)
      }
    }
  }
  draw(h:number,s:number,l:number,a:number) {
    const gl=this.gl
    if (!this.reused) this.transparent.upload()
    if (!this.ranges.length) return
    if (!this.reused) this.opaque.upload()
    const previous=gl.getParameter(gl.CURRENT_PROGRAM)
    gl.useProgram(this.program)
    gl.uniform3i(this.base,0,0,0)
    gl.uniform4i(this.tint,h,s,l,a)
    try {
      for (const {vao,first,end,priority} of this.ranges) {
        gl.bindVertexArray(vao)
        if (priority) {
          // Sorted renderables draw in painter order, followed by depth only.
          gl.depthMask(false)
          gl.drawArrays(gl.TRIANGLES,first,end-first)
          gl.depthMask(true)
          gl.colorMask(false,false,false,false)
          this.draws++
        }
        gl.drawArrays(gl.TRIANGLES,first,end-first)
        if (priority) gl.colorMask(true,true,true,true)
        this.draws++
      }
    } finally {
      gl.depthMask(true)
      gl.colorMask(true,true,true,true)
      gl.uniform4i(this.tint,0,0,0,0)
      gl.useProgram(previous)
    }
  }
  dispose() { this.release(0); this.opaque.dispose(); this.transparent.dispose() }
}

// WasmGC cannot pass Java arrays to a custom native. LWJGL exposes the
// direct buffer as a typed view during bufferData. Consume only the marked
// transfer on the game context and avoid uploading the raw source to VRAM.
export function modelCalls(context:()=>WebGL2RenderingContext|undefined,get:()=>DynamicPass|undefined,
  stats:{models:number,modelDraws:number,modelTriangles:number,modelBytes:number,modelReuses:number,modelCulls:number,accelerated:number,useWasm:boolean,poseRefs:number,poseHits:number,poseUploads:number,modelMs:number},fail:(error:unknown)=>number) {
  let bytes=0,received:Uint8Array|undefined
  const proto=WebGL2RenderingContext.prototype
  const original=proto.bufferData
  proto.bufferData=function(...args:unknown[]) {
    const [target,data,usage]=args
    if (bytes && this===context() && target===this.ARRAY_BUFFER && usage===this.STREAM_DRAW &&
        ArrayBuffer.isView(data) && data.byteLength===bytes) {
      bytes=0
      try {
        const start=performance.now()
        // Stay out of GL while CheerpJ is inside LWJGL bufferData. The
        // browser may still be marshalling the source buffer at this point.
        received=get()?.stage(data)
        stats.modelMs+=performance.now()-start
        stats.modelBytes+=data.byteLength
      } catch(e) { fail(e) }
      return
    }
    Reflect.apply(original,this,args)
  }
  return {
    Java_WebGLPoses_release(id:number) { get()?.release(id) },
    Java_WebGLModels_stage(length:number) { bytes=length; received=undefined },
    Java_WebGLModels_prime() {
      bytes=0
      const pass=get()
      if (!pass || !received) return 0
      try {
        pass.prime(received)
        return 1
      } catch(e) {
        console.warn('[WebGL] Pose warmup failed',e)
        return 0
      }
    },
    Java_WebGLModels_submit(h:number,s:number,l:number,a:number) {
      bytes=0
      const pass=get()
      if (!pass || !received) return fail('Missing model buffer')
      try {
        const start=performance.now()
        pass.useWasm=stats.useWasm
        pass.consume(received)
        received=undefined
        stats.modelMs+=performance.now()-start
        pass.draw(h,s,l,a)
        stats.poseRefs=pass.references
        stats.poseHits=pass.gpuHits
        stats.poseUploads=pass.gpuUploads
        stats.models=pass.models
        stats.modelReuses=pass.reuses
        stats.modelCulls=pass.culled
        stats.accelerated=pass.accelerated
        stats.modelDraws=pass.draws
        stats.modelTriangles=pass.triangles
        return 1
      } catch(e) { return fail(e) }
    }
  }
}
