/*!
 * Copyright (c) 2025, Adam <Adam@sigterm.info>
 * All rights reserved.
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice, this
 *    list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the documentation
 *    and/or other materials provided with the distribution.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
 * ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
 * WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR
 * ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
 * (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
 * LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
 * ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
 * (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
 * SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */
// RuneLite 1.13.10 Zone.renderAlpha and GpuPlugin.drawZoneAlpha.
// Static vertices are relative to the source zone. Temporary vertices
// already have world positions and the uploader has sorted their faces.
import {identity} from './scene'

type Model={
  vao:WebGLVertexArrayObject, first:number,count:number,
  zx:number,zz:number, x:number,y:number,z:number, level:number,roof:number,
  lx:number,lz:number,ux:number,uz:number, radius:number, faces:Int32Array|null,
  distance:number
}
type StaticOrder={
  buffer:WebGLBuffer, models:Model[], count:number, close:boolean,
  sy:number, cy:number, sp:number, cp:number
}
type Batch={mask:number,models:Model[]}
const key=(zx:number,zz:number)=>zx*65536+zz
const MAX_FACES=6500, MAX_DIAMETER=6000
const farther=(a:Model,b:Model)=>b.distance-a.distance

// Stable, descending depth buckets. Equal-depth faces keep upload order.
// The signed packed fields are 11, 10 and 11 bits, exactly as in Zone.
export class AlphaSorter {
  private buckets=new Int32Array(MAX_DIAMETER)
  private depths=new Int32Array(MAX_FACES)
  readonly indices=new Uint32Array(MAX_FACES*3)
  sort(faces:Int32Array,radius:number,first:number,sy:number,cy:number,sp:number,cp:number,offset=0) {
    const diameter=1+radius*2
    if (diameter>=MAX_DIAMETER || faces.length>MAX_FACES) return 0
    const {buckets,depths,indices}=this
    buckets.fill(0,0,diameter)
    for (let i=0;i<faces.length;i++) {
      const pack=faces[i],x=pack>>21,y=(pack<<11)>>22,z=(pack<<21)>>21
      const t=(z*cy-x*sy)>>16
      const depth=((y*sp+t*cp)>>16)+radius
      depths[i]=depth
      buckets[depth]++
    }
    let count=0
    for (let d=diameter-1;d>=0;d--) {
      const n=buckets[d]
      buckets[d]=count
      count+=3*n
    }
    for (let i=0;i<faces.length;i++) {
      const d=depths[i],j=offset+buckets[d],v=first+i*3
      indices[j]=v; indices[j+1]=v+1; indices[j+2]=v+2
      buckets[d]=j+3
    }
    return count
  }
}

export class AlphaPass {
  private readonly base:WebGLUniformLocation|null
  private readonly tint:WebGLUniformLocation|null
  private readonly projection:WebGLUniformLocation|null
  private elements:WebGLBuffer|null=null
  private sorter=new AlphaSorter()
  // Bounded to 128 * 6500 * 3 indices (under 10 MiB). A Model identifies
  // a single immutable registration, including its face centers and VAO.
  private orders=new Map<Model,StaticOrder>()
  reusedOrders=0
  uploadedOrders=0
  private statics=new Map<number,Model[]>()
  private batches=new Map<number,Batch>()
  private registering:Model[]=[]
  private vao:WebGLVertexArrayObject|null=null
  private faceOffset=0
  private cx=0; private cy=0; private cz=0
  private min=0; private current=0; private max=0
  private hidden:ReadonlySet<number>=new Set()
  private sy=0; private cosY=0; private sp=0; private cosP=0
  private h=0; private s=0; private l=0; private amount=0
  draws=0
  triangles=0
  dynamicDraws=0
  sortedFaces=0

  constructor(private gl:WebGL2RenderingContext,private program:WebGLProgram) {
    this.base=gl.getUniformLocation(program,'base')
    this.tint=gl.getUniformLocation(program,'entityTint')
    this.projection=gl.getUniformLocation(program,'entityProj')
  }
  reset() {
    this.finish()
    for (const order of this.orders.values()) this.gl.deleteBuffer(order.buffer)
    this.orders.clear()
    this.statics.clear()
    this.batches.clear()
    this.registering=[]
    this.vao=null
  }
  dispose() {
    this.reset()
    if (this.elements) this.gl.deleteBuffer(this.elements)
    this.elements=null
  }
  begin(x:number,y:number,z:number,min:number,level:number,max:number,hidden:ReadonlySet<number>) {
    this.finish()
    this.batches.clear()
    this.cx=x|0; this.cy=y|0; this.cz=z|0
    this.min=min; this.current=level; this.max=max; this.hidden=hidden
  }
  orient(sy:number,cy:number,sp:number,cp:number,h:number,s:number,l:number,amount:number) {
    this.finish()
    this.sy=sy; this.cosY=cy; this.sp=sp; this.cosP=cp
    this.h=h; this.s=s; this.l=l; this.amount=amount
  }
  private boundVao():WebGLVertexArrayObject {
    const vao=this.gl.getParameter(this.gl.VERTEX_ARRAY_BINDING)
    if (!vao) throw Error('Missing alpha vertex array')
    return vao
  }
  register(zx:number,zz:number,handle:number) {
    this.vao=handle ? this.boundVao() : null
    this.registering=[]
    this.statics.set(key(zx,zz),this.registering)
    this.sourceX=zx; this.sourceZ=zz
  }
  private sourceX=0; private sourceZ=0
  model(level:number,x:number,y:number,z:number,first:number,count:number,roof:number,
    lx:number,lz:number,ux:number,uz:number,radius:number) {
    if (!this.vao) throw Error('Missing static alpha VAO')
    this.registering.push({vao:this.vao,first,count,zx:this.sourceX,zz:this.sourceZ,x,y,z,level,
      roof,lx,lz,ux,uz,radius,faces:new Int32Array(count/3),distance:0})
    this.faceOffset=0
  }
  faces(...values:number[]) {
    const target=this.registering[this.registering.length-1].faces!
    // WasmGC appends two internal arguments after the eight Java words.
    for (let i=0;i<8 && i<values.length;i++) {
      const value=values[i]
      if (this.faceOffset===target.length) break
      target[this.faceOffset++]=value
    }
  }
  private batch(id:number) {
    let batch=this.batches.get(id)
    if (!batch) this.batches.set(id,batch={models:[],mask:-1})
    return batch
  }
  add(zx:number,zz:number,level:number,x:number,y:number,z:number,
      vao:WebGLVertexArrayObject,first:number,count:number) {
    if (!count) return
    this.batch(key(zx,zz)).models.push({vao,first,count,zx,zz,x,y,z,level,
      roof:-1,lx:-1,lz:-1,ux:-1,uz:-1,radius:0,faces:null,distance:0})
  }
  temp(zx:number,zz:number,level:number,x:number,y:number,z:number,first:number,count:number) {
    this.add(zx,zz,level,x,y,z,this.boundVao(),first,count)
  }
  private distance(m:Model) {
    const dx=m.x+(m.zx<<10)-this.cx,dy=m.y-this.cy,dz=m.z+(m.zz<<10)-this.cz
    return (dx*dx+dy*dy+dz*dz)|0
  }
  private closest(m:Model) {
    let nearest=0x7fffffff,id=key(m.zx,m.zz)
    for (let x=m.lx>>3;x<=m.ux>>3;x++) for (let z=m.lz>>3;z<=m.uz>>3;z++) {
      const dx=((m.zx+x)<<10)+512-this.cx, dz=((m.zz+z)<<10)+512-this.cz
      const dist=(dx*dx+dz*dz)|0
      if (dist<nearest) {
        nearest=dist
        id=key(m.zx+x,m.zz+z)
      }
    }
    return id
  }
  private prepare(id:number,batch:Batch,statics:Model[]|undefined) {
    const pending=batch.models
    for (const m of pending) m.distance=this.distance(m)
    // Keep the previous static ordering for ties, like Java's stable sort.
    // Multizone copies use their original VAO and base, even in a new zone.
    if (statics?.length) {
      for (const m of statics) m.distance=this.distance(m)
      statics.sort(farther)
      batch.models=[]
      for (const m of statics) {
        const target=m.lx===-1 ? id : this.closest(m)
        if (target===id) batch.models.push(m)
        else this.batch(target).models.push(m)
      }
      batch.models.push(...pending)
    }
    batch.models.sort(farther)
    batch.mask=0
    for (const m of batch.models) {
      if (m.level>=this.min && m.level<=this.max &&
          (m.level<=this.current || !this.hidden.has(m.roof))) batch.mask|=1<<m.level
    }
  }
  draw(zx:number,zz:number,level:number) {
    const id=key(zx,zz),statics=this.statics.get(id)
    if (!statics?.length && !this.batches.has(id)) return 1
    const batch=this.batch(id)
    if (batch.mask===-1) this.prepare(id,batch,statics)
    if (batch.mask & (1<<level)) {
      const dx=this.cx-(zx<<10),dz=this.cz-(zz<<10)
      const close=((dx*dx+dz*dz)|0)<2048*2048 && this.amount<=0
      this.render(batch.models,level,close)
    }
    return 1 | (batch.mask<<1)
  }
  // Consecutive alpha callbacks share shader state. Restore it at the
  // pass boundary and before handing any zone back to RuneLite.
  private previous:WebGLProgram|null|undefined
  finish() {
    if (this.previous===undefined) return
    const gl=this.gl
    gl.depthMask(true)
    gl.uniform4i(this.tint,0,0,0,0)
    gl.useProgram(this.previous)
    this.previous=undefined
  }
  private render(models:Model[],level:number,close:boolean) {
    const gl=this.gl
    if (this.previous===undefined) {
      this.previous=gl.getParameter(gl.CURRENT_PROGRAM)
      gl.useProgram(this.program)
      gl.depthMask(false)
      gl.uniformMatrix4fv(this.projection,false,identity)
      gl.uniform4i(this.tint,this.h,this.s,this.l,this.amount)
    }
    for (let i=0;i<models.length;i++) {
      const m=models[i]
      if (m.level!==level || (level>this.current && this.hidden.has(m.roof))) continue
      gl.bindVertexArray(m.vao)
      gl.uniform3i(this.base,m.faces ? m.zx<<10 : 0,0,m.faces ? m.zz<<10 : 0)
      // Batch consecutive models sharing a source and base. Preserve
      // painter order even when their vertex ranges are discontiguous.
      const indices=this.sorter.indices
      const start=i
      let size=m.count
      for (;;) {
        const next=models[i+1]
        if (!next || next.vao!==m.vao || next.level!==level || size+next.count>indices.length ||
            (m.faces && (m.zx!==next.zx || m.zz!==next.zz)) ||
            (level>this.current && this.hidden.has(next.roof))) break
        size+=next.count
        i++
      }
      let order=m.faces ? this.orders.get(m) : undefined
      // Camera translation can reorder models, but only the two angles
      // affect sorting within a nearby model. Distant faces use VAO order.
      if (order && order.close===close && order.models.length===i-start+1 &&
          (!close || (order.sy===this.sy && order.cy===this.cosY &&
                      order.sp===this.sp && order.cp===this.cosP))) {
        let j=start
        while (j<=i && models[j]===order.models[j-start]) j++
        if (j>i) {
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,order.buffer)
          try { gl.drawElements(gl.TRIANGLES,order.count,gl.UNSIGNED_INT,0) }
          finally { gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,null) }
          this.reusedOrders++
          this.triangles+=order.count/3
          this.draws++
          continue
        }
      }
      let n=0,indexed=false
      for (let k=start;k<=i;k++) {
        const part=models[k]
        if (part.faces && close) {
          n+=this.sorter.sort(part.faces,part.radius,part.first,this.sy,this.cosY,this.sp,this.cosP,n)
          indexed=true
        } else {
          if (!indexed && part.first!==m.first+n) {
            for (let j=0;j<n;j++) indices[j]=m.first+j
            indexed=true
          }
          if (indexed) for (let j=0;j<part.count;j++) indices[n+j]=part.first+j
          n+=part.count
        }
      }
      if (!n) continue
      if (indexed) {
        if (m.faces) {
          if (!order) {
            const buffer=gl.createBuffer()
            if (!buffer) throw Error('Unable to allocate static alpha buffer')
            if (this.orders.size>=128) {
              const oldest=this.orders.keys().next().value!
              gl.deleteBuffer(this.orders.get(oldest)!.buffer)
              this.orders.delete(oldest)
            }
            order={buffer,models:[],count:0,close,sy:0,cy:0,sp:0,cp:0}
            this.orders.set(m,order)
          }
          order.close=close
          order.sy=this.sy; order.cy=this.cosY; order.sp=this.sp; order.cp=this.cosP
          order.models.length=i-start+1
          for (let j=start;j<=i;j++) order.models[j-start]=models[j]
          order.count=n
          this.uploadedOrders++
        } else if (!this.elements) {
          this.elements=gl.createBuffer()
          if (!this.elements) throw Error('Unable to allocate alpha element buffer')
        }
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,order ? order.buffer : this.elements)
        try {
          gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,order ? gl.DYNAMIC_DRAW : gl.STREAM_DRAW,0,n)
          gl.drawElements(gl.TRIANGLES,n,gl.UNSIGNED_INT,0)
        } finally { gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,null) }
        if (m.faces && close) this.sortedFaces+=n/3
      } else gl.drawArrays(gl.TRIANGLES,m.first,n)
      if (!m.faces) this.dynamicDraws++
      this.triangles+=n/3
      this.draws++
    }
  }
}

export function alphaNatives(get:()=>AlphaPass|undefined,fail:(error:unknown)=>number) {
  function call<K extends 'orient'|'register'|'model'|'faces'|'temp'|'draw'>(name:K) {
    return (...args:Parameters<AlphaPass[K]>)=>{
      const pass=get()
      if (!pass) return 0
      try { return Reflect.apply(pass[name],pass,args) }
      catch (e) { return fail(e) }
    }
  }
  return {
    Java_WebGLAlpha_orient:call('orient'),
    Java_WebGLAlpha_register:call('register'),
    Java_WebGLAlpha_model:call('model'),
    Java_WebGLAlpha_faces:call('faces'),
    Java_WebGLAlpha_temp:call('temp'),
    Java_WebGLAlpha_draw:call('draw')
  }
}
