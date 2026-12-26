/*!
 * Copyright (c) 2022 Abex
 * Copyright 2010 JogAmp Community.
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

// RuneLite Mat4, column-major, preserving Java float rounding at each
// operation. The projection uses reversed depth and a near distance of 50.
const f=Math.fround
export const identity=new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1])
export function projection(out:Float32Array, width:number,height:number,scale:number,
  x:number,y:number,z:number,pitch:number,yaw:number) {
  const sx=f(scale*f(2/width)), sy=f(scale*f(-2/height))
  const sp=f(Math.sin(pitch)),cp=f(Math.cos(pitch)),sn=f(Math.sin(yaw)),cs=f(Math.cos(yaw))
  out[0]=f(sx*cs); out[1]=f(f(sy*sp)*sn); out[2]=0; out[3]=f(-cp*sn)
  out[4]=0; out[5]=f(sy*cp); out[6]=0; out[7]=sp
  out[8]=f(sx*sn); out[9]=f(f(-sy*sp)*cs); out[10]=0; out[11]=f(cp*cs)
  for (const i of [0,1,3]) out[12+i]=f(f(f(-x*out[i])+f(-y*out[4+i]))+f(-z*out[8+i]))
  out[14]=100
  return out
}

export type Roof={id:number,start:number,end:number}
export type Zone={vao:WebGLVertexArrayObject,levels:number[],roofs:Roof[][]}

// Zone offsets are in 32-bit words. The pinned static vertex format is
// 20 bytes. Merge adjacent ranges exactly as Zone.renderOpaque does.
export function drawRanges(zone:Zone,min:number,level:number,max:number,hidden:Set<number>,
  draw:(first:number,count:number)=>void) {
  let first=0, end=0
  function push(a:number,b:number) {
    if (a===b) return
    if (a!==end) {
      if (first<end) draw(first/5,(end-first)/5)
      first=a
    }
    end=b
  }
  for (let i=min;i<=max;i++) {
    let start=i===0?0:zone.levels[i-1]
    if (hidden.size && i>level) {
      for (const roof of zone.roofs[i]) {
        if (roof.id<=0) continue
        if (!hidden.has(roof.id)) push(roof.start,roof.end)
        start=roof.end
      }
    }
    push(start,zone.levels[i])
  }
  if (first<end) draw(first/5,(end-first)/5)
}
