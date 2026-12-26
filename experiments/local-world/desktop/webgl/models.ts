/*!
 * Copyright (c) 2018, Adam <Adam@sigterm.info>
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

import {meshKernel} from './mesh'

// Port of RuneLite 1.13.10 ModelUploader. The injected client reuses its
// backing arrays, so counts describe the active prefixes, not array lengths.
export interface ModelData {
  packet?:Uint8Array
  vertexCount:number
  faceCount:number
  vx:Float32Array
  vy:Float32Array
  vz:Float32Array
  i1:Int32Array
  i2:Int32Array
  i3:Int32Array
  c1:Int32Array
  c2:Int32Array
  c3:Int32Array
  textures?:Int16Array|null
  textureFaces?:Int8Array|null
  t1?:Int32Array|null
  t2?:Int32Array|null
  t3?:Int32Array|null
  priorities?:Int8Array|null
  transparencies?:Int8Array|null
  bias?:Int8Array|null
  diameter:number
  radius:number
  transparency:number
  hue:number
  saturation:number
  luminance:number
  amount:number
}

export interface ModelPose {
  x:number
  y:number
  z:number
  orientation:number // 2048 units per turn
  cameraX:number
  cameraY:number
  cameraZ:number
  pitch:number // radians, as in preSceneDraw
  yaw:number
  sorted:boolean
  prioritySort:boolean
}

const f=Math.fround
const UNIT=0.0030679615 // Perspective.UNIT, intentionally rounded by RuneLite
const VERTICES=6500, FACES=8192, DIAMETER=6000

function tint(color:number,m:ModelData) {
  let h=color>>10&63,s=color>>7&7,l=color&127
  if (m.hue!==-1) h+=m.amount*(m.hue-h)>>7
  if (m.saturation!==-1) s+=m.amount*(m.saturation-s)>>7
  if (m.luminance!==-1) l+=m.amount*(m.luminance-l)>>7
  return (h<<10 | s<<7 | l)&65535
}

function dot(x:number,y:number,z:number,a:number,b:number,c:number) {
  return f(f(f(x*a)+f(y*b))+f(z*c))
}

function det(a:number,b:number,c:number,d:number) {
  return f(f(a*b)-f(c*d))
}

// Float to int in Java clamps infinities, and produces zero for NaN.
function packUV(value:number) {
  return Math.min(2147483647,Math.max(-2147483648,value*256)) & 65535
}

class Stream {
  readonly words=new Int32Array(FACES*18)
  private readonly positions=new Float32Array(this.words.buffer)
  length=0

  vertex(x:number,y:number,z:number,color:number,texture:number,u:number,v:number) {
    const i=this.length
    this.positions[i]=x
    this.positions[i+1]=y
    this.positions[i+2]=z
    this.words[i+3]=color
    this.words[i+4]=u<<16 | (texture&65535)
    this.words[i+5]=v
    this.length=i+6
  }

  view() { return this.words.subarray(0,this.length) }
}

export class ModelUploader {
  private readonly opaque=new Stream()
  private readonly alpha=new Stream()
  private readonly x=new Float32Array(VERTICES)
  private readonly y=new Float32Array(VERTICES)
  private readonly z=new Float32Array(VERTICES)
  private readonly px=new Float32Array(VERTICES)
  private readonly py=new Float32Array(VERTICES)
  private readonly depth=new Int32Array(VERTICES)
  private readonly head=new Int16Array(DIAMETER)
  private readonly tail=new Int16Array(DIAMETER)
  private readonly next=new Int16Array(FACES)
  private readonly visible=new Uint16Array(FACES)
  private readonly sortedFaces=new Uint16Array(FACES)
  private readonly priorityFaces=Array.from({length:12},()=>new Uint16Array(FACES))
  private readonly counts=new Uint16Array(12)
  private readonly distances=new Uint16Array(FACES)
  private readonly sums=new Int32Array(10)
  private readonly u=new Uint16Array(3)
  private readonly v=new Uint16Array(3)

  private kernel=meshKernel()
  useWasm=true
  accelerated=0
  culled=0
  // Use the same homogeneous coordinates as the GPU. A model can be
  // rejected only if every vertex lies beyond one common clip plane.
  // Keep a unit of slack for GPU float rounding and ignore depth bias.
  private outside(count:number,m:Float32Array) {
    let planes=15
    for (let i=0;i<count;i++) {
      const x=this.x[i], y=this.y[i], z=this.z[i]
      const w=x*m[3]+y*m[7]+z*m[11]+m[15]+1
      const u=x*m[0]+y*m[4]+z*m[8]+m[12]
      const v=x*m[1]+y*m[5]+z*m[9]+m[13]
      planes&=(u < -w ? 1:0) | (u > w ? 2:0) | (v < -w ? 4:0) | (v > w ? 8:0)
      if (!planes) return false
    }
    return count>0
  }

  // The returned views are valid until the next upload on this instance.
  upload(m:ModelData,p:ModelPose,clip?:Float32Array) {
    const {orientation,x,y,z,sorted}=p
    this.opaque.length=this.alpha.length=0
    if (m.vertexCount>VERTICES || (!sorted && m.faceCount>FACES))
      throw Error('Model exceeds RuneLite upload capacity')
    if (sorted && m.diameter>=DIAMETER) return {opaque:this.opaque.view(),alpha:this.alpha.view()}

    // Texture projection uses the integer scene camera in model space.
    // CPU culling instead uses the fractional camera of IntProjection.
    let cx=(p.cameraX|0)-x,cz=(p.cameraZ|0)-z
    const cy=(p.cameraY|0)-y
    const sin=f(Math.sin(orientation*UNIT)),cos=f(Math.cos(orientation*UNIT))
    if (this.useWasm && this.kernel && sorted && !m.textureFaces && m.amount<=0 && m.faceCount<=FACES) {
      const result=this.kernel(m,p,sin,cos,clip)
      if (result) {
        this.accelerated++
        if (result.culled) this.culled++
        return result
      }
    }
    if (orientation!==0) {
      const inverse=((2048-orientation)&2047)*UNIT
      const invSin=Math.trunc(Math.sin(inverse)*65536),invCos=Math.trunc(Math.cos(inverse)*65536)
      const x0=cx
      cx=(cz*invSin+x0*invCos)>>16
      cz=(cz*invCos-x0*invSin)>>16
    }

    for (let i=0;i<m.vertexCount;i++) {
      const vx=m.vx[i],vz=m.vz[i]
      this.x[i]=x+(orientation===0 ? vx : f(f(vz*sin)+f(vx*cos)))
      this.y[i]=y+m.vy[i]
      this.z[i]=z+(orientation===0 ? vz : det(vz,cos,vx,sin))
    }
    if (clip && this.outside(m.vertexCount,clip)) {
      this.culled++
      return {opaque:this.opaque.view(),alpha:this.alpha.view()}
    }
    const count=sorted ? this.sort(m,p) : m.faceCount
    for (let i=0;i<count;i++) {
      const face=sorted ? this.sortedFaces[i] : i
      let c1=m.c1[face],c2=m.c2[face],c3=m.c3[face]
      if (c3===-2) continue
      if (c3===-1) c2=c3=c1
      const a=m.i1[face],b=m.i2[face],c=m.i3[face]
      const texture=m.textures ? m.textures[face]+1 : 0
      if (!texture && m.amount>0) {
        c1=tint(c1,m)
        c2=tint(c2,m)
        c3=tint(c3,m)
      }
      let alpha=m.transparencies ? m.transparencies[face]&255 : 0
      if (sorted) {
        const t=m.transparency&255
        if (t===255) alpha=255
        else if (t && alpha<253) alpha+=(253-alpha)*t>>8
      }
      const flags=alpha<<24 | (m.bias ? (m.bias[face]&255)<<16 : 0)
      const out=sorted && (flags|c1)>>>24 ? this.alpha : this.opaque
      const tf=m.textureFaces ? m.textureFaces[face] : -1
      if (tf===-1) {
        out.vertex(this.x[a],this.y[a],this.z[a],flags|c1,texture,0,0)
        out.vertex(this.x[b],this.y[b],this.z[b],flags|c2,texture,256,0)
        out.vertex(this.x[c],this.y[c],this.z[c],flags|c3,texture,0,256)
      } else {
        this.uv(m,tf&255,a,b,c,cx,cy,cz)
        out.vertex(this.x[a],this.y[a],this.z[a],flags|c1,texture,this.u[0],this.v[0])
        out.vertex(this.x[b],this.y[b],this.z[b],flags|c2,texture,this.u[1],this.v[1])
        out.vertex(this.x[c],this.y[c],this.z[c],flags|c3,texture,this.u[2],this.v[2])
      }
    }
    return {opaque:this.opaque.view(),alpha:this.alpha.view()}
  }

  private sort(m:ModelData,p:ModelPose) {
    const {px,py,depth,head,tail,next,sortedFaces}=this
    const sp=f(Math.sin(p.pitch)),cp=f(Math.cos(p.pitch))
    const sy=f(Math.sin(p.yaw)),cy=f(Math.cos(p.yaw))
    let zero=0,near=false
    // Project the origin first. Depth truncation before subtraction is
    // observable when animated faces fall close to a bucket boundary.
    for (let i=-1;i<m.vertexCount;i++) {
      const x=f((i<0?p.x:this.x[i])-p.cameraX)
      const y=f((i<0?p.y:this.y[i])-p.cameraY)
      const z=f((i<0?p.z:this.z[i])-p.cameraZ)
      const z1=det(z,cy,x,sy)
      const d=f(f(z1*cp)+f(y*sp))
      if (i<0) { zero=d|0; continue }
      depth[i]=(d|0)-zero
      if (d<50) { px[i]=-5000; near=true }
      else {
        px[i]=f(f(f(x*cy)+f(z*sy))/d)
        if (px[i]===-5000) near=true
        py[i]=f(det(y,cp,z1,sp)/d)
      }
    }

    const priorities=p.prioritySort ? m.priorities : null
    const n=Math.min(m.faceCount,FACES)
    let min=m.diameter,max=-1
    head.fill(-1,0,m.diameter)
    // Compact visible face indices first. The common case has no near
    // clipping and the winding sign can be accumulated without branching.
    const {i1,i2,i3,c3}=m
    const {visible}=this
    let length=0
    if (!near) {
      for (let i=0;i<n;i++) {
        const a=i1[i],b=i2[i],c=i3[i]
        const area=det(f(px[a]-px[b]),f(py[c]-py[b]),f(px[c]-px[b]),f(py[a]-py[b]))
        visible[length]=i
        length+=Number(c3[i]!==-2)&Number(!(area<=0))
      }
    } else {
      for (let i=0;i<n;i++) {
        if (c3[i]===-2) continue
        const a=i1[i],b=i2[i],c=i3[i]
        if (px[a]!==-5000 && px[b]!==-5000 && px[c]!==-5000 &&
            det(f(px[a]-px[b]),f(py[c]-py[b]),f(px[c]-px[b]),f(py[a]-py[b]))<=0) continue
        visible[length++]=i
      }
    }
    for (let j=0;j<length;j++) {
      const i=visible[j],a=i1[i],b=i2[i],c=i3[i]
      const d=m.radius+Math.trunc((depth[a]+depth[b]+depth[c])/3)
      if (d<0 || d>=m.diameter) throw Error('Model face outside depth buckets')
      if (head[d]<0) head[d]=i
      else next[tail[d]]=i
      tail[d]=i
      next[i]=-1
      if (d<min) min=d
      if (d>max) max=d
    }
    let count=0
    if (!priorities) {
      for (let i=max;i>=min;i--) {
        for (let face=head[i];face>=0;face=next[face]) sortedFaces[count++]=face
      }
      return count
    }
    const {counts,sums,priorityFaces,distances}=this
    counts.fill(0)
    sums.fill(0)
    for (let i=max;i>=min;i--) {
      for (let face=head[i];face>=0;face=next[face]) {
        const pri=priorities[face]
        priorityFaces[pri][counts[pri]++]=face
        if (pri<10) sums[pri]+=i
        else distances[face]=i
      }
    }
    // Priorities 10 and 11 are a single stream with three insertion
    // thresholds. Each priority preserves the stable depth order above.
    let special=10,index=0
    for (let pri=0;pri<=10;pri++) {
      if (pri===0 || pri===3 || pri===5 || pri===10) {
        const a=pri===0 ? 1 : pri===3 ? 3 : 6,b=a===6 ? 8 : a+1
        const avg=pri===10 ? -1 : Math.trunc((sums[a]+sums[b])/(counts[a]+counts[b] || 1))
        while (special<=11) {
          if (index===counts[special]) { special++; index=0; continue }
          const face=priorityFaces[special][index]
          if (distances[face]<=avg) break
          sortedFaces[count++]=face
          index++
        }
      }
      if (pri<10) for (let i=0;i<counts[pri];i++) sortedFaces[count++]=priorityFaces[pri][i]
    }
    return count
  }

  // Project camera rays onto the texture triangle before evaluating its
  // two axes. Preserve Java float rounding even on nearly edge-on faces.
  private uv(m:ModelData,tf:number,a:number,b:number,c:number,cx:number,cy:number,cz:number) {
    const {vx,vy,vz}=m
    const ta=m.t1![tf],tb=m.t2![tf],tc=m.t3![tf]
    const x=vx[ta],y=vy[ta],z=vz[ta]
    const tx=f(vx[tb]-x),ty=f(vy[tb]-y),tz=f(vz[tb]-z)
    const bx=f(vx[tc]-x),by=f(vy[tc]-y),bz=f(vz[tc]-z)
    const nx=det(ty,bz,tz,by),ny=det(tz,bx,tx,bz),nz=det(tx,by,ty,bx)
    const ux=det(by,nz,bz,ny),uy=det(bz,nx,bx,nz),uz=det(bx,ny,by,nx)
    const wx=det(ty,nz,tz,ny),wy=det(tz,nx,tx,nz),wz=det(tx,ny,ty,nx)
    const du=f(1/dot(ux,uy,uz,tx,ty,tz)),dv=f(1/dot(wx,wy,wz,bx,by,bz))
    for (let i=0;i<3;i++) {
      const k=i===0?a:i===1?b:c,t=i===0?ta:i===1?tb:tc
      const ax=vx[k],ay=vy[k],az=vz[k]
      const rx=f(cx-ax),ry=f(cy-ay),rz=f(cz-az)
      const scale=f(dot(f(vx[t]-ax),f(vy[t]-ay),f(vz[t]-az),nx,ny,nz)/dot(rx,ry,rz,nx,ny,nz))
      const dx=f(f(ax+f(rx*scale))-x),dy=f(f(ay+f(ry*scale))-y),dz=f(f(az+f(rz*scale))-z)
      this.u[i]=packUV(f(dot(ux,uy,uz,dx,dy,dz)*du))
      this.v[i]=packUV(f(dot(wx,wy,wz,dx,dy,dz)*dv))
    }
  }
}
