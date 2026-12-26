// Graphics2D scene overlays use logical canvas pixels, with y increasing
// downward. Stage the commands in painter's order, then draw one triangle
// batch per clip before the scene resolves and RuneLite composites its UI.
type Stats={
  enabled:boolean,error:string,uiError:string,overlayError:string,
  overlayDraws:number,overlayShapes:number,overlayImages:number
}
type Point={x:number,y:number}
type Clip={x:number,y:number,w:number,h:number,start:number}
type Bitmap={x:number,y:number,w:number,h:number,data?:Uint8Array}
const SIZE=1024, STRIDE=6
const queues=new WeakMap<WebGL2RenderingContext,Overlays>()

function program(gl:WebGL2RenderingContext) {
  const p=gl.createProgram()
  if (!p) throw Error('Unable to allocate overlay shader')
  function attach(stage:number,source:string) {
    const s=gl.createShader(stage)
    if (!s) throw Error('Unable to allocate overlay shader stage')
    try {
      gl.shaderSource(s,source)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s,gl.COMPILE_STATUS)) throw Error(String(gl.getShaderInfoLog(s)))
      gl.attachShader(p!,s)
    } finally { gl.deleteShader(s) }
  }
  try {
    attach(gl.VERTEX_SHADER,`#version 300 es
precision highp float;
precision highp int;
layout(location=0) in vec2 position;
layout(location=1) in vec2 texel;
layout(location=2) in uint argb;
layout(location=3) in float coverage;
uniform vec2 canvas;
out vec2 uv;
out vec4 color;
void main() {
  gl_Position = vec4(position / canvas * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
  uv = texel / ${SIZE}.0;
  color = vec4((argb >> 16u) & 255u, (argb >> 8u) & 255u, argb & 255u, argb >> 24u) / 255.;
  color.a *= coverage;
}`)
    attach(gl.FRAGMENT_SHADER,`#version 300 es
precision highp float;
uniform sampler2D atlas;
in vec2 uv;
in vec4 color;
out vec4 pixel;
void main() {
  vec4 c=texture(atlas,uv)*color;
  pixel=vec4(c.rgb*c.a,c.a);
}`)
    gl.linkProgram(p)
    if (!gl.getProgramParameter(p,gl.LINK_STATUS)) throw Error(String(gl.getProgramInfoLog(p)))
    return p
  } catch (e) { gl.deleteProgram(p); throw e }
}

const cross=(a:Point,b:Point,c:Point)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)
const equal=(a:Point,b:Point)=>a.x===b.x && a.y===b.y
const offset=(p:Point,n:Point,r:number)=>({x:p.x+r*n.x,y:p.y+r*n.y})
const neg=(n:Point)=>({x:-n.x,y:-n.y})
function normal(a:Point,b:Point) {
  const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy)
  return {x:-dy/d,y:dx/d}
}

// Miter offset per unit of stroke radius. At a sharp turn use a bevel
// outside the join and keep the two inner endpoints shared.
type Join={p:Point,left:Point,right:Point}
function joins(path:Point[],closed:boolean,miter:number,r:number) {
  const list:Join[]=[]
  const last=path.length-1
  let a=normal(path[closed?last:0],path[closed?0:1])
  for (let i=0;i<=last;i++) {
    const p=path[i]
    if (!closed && (i===0 || i===last)) {
      // Square caps extend half a line width beyond each endpoint.
      list.push({p:offset(p,{x:a.y,y:-a.x},i===0?-r:r),left:a,right:neg(a)})
      continue
    }
    const b=normal(p,path[i===last?0:i+1])
    const d=1+a.x*b.x+a.y*b.y
    if (d<1e-7) return null // backtracking path
    const n={x:(a.x+b.x)/d,y:(a.y+b.y)/d}
    if (2<=miter*miter*d) list.push({p,left:n,right:neg(n)})
    else if (a.x*b.y>a.y*b.x) {
      list.push({p,left:n,right:neg(a)},{p,left:n,right:neg(b)})
    } else list.push({p,left:a,right:neg(n)},{p,left:b,right:neg(n)})
    a=b
  }
  return list
}

class Overlays {
  private readonly p:WebGLProgram
  private readonly vao:WebGLVertexArrayObject
  private readonly vbo:WebGLBuffer
  private readonly atlas:WebGLTexture
  private readonly canvas:WebGLUniformLocation|null
  private initialized=false
  private vertices=new Float32Array(STRIDE*4096)
  private words=new Uint32Array(this.vertices.buffer)
  private length=0
  private clips:Clip[]=[]
  private width=0
  private height=0
  private path:Point[]=[]
  private argb=0
  private stroke=0
  private miter=10
  private aa=false
  private bitmaps=new Map<number,Bitmap>()
  private dirty:Bitmap[]=[]
  private writing?:Uint8Array
  private pos=0
  private rowX=1
  private rowY=0
  private rowH=1
  private full=false
  private shapes=0
  private images=0
  ready=false

  constructor(private gl:WebGL2RenderingContext,readonly stats:Stats) {
    this.p=program(gl)
    this.canvas=gl.getUniformLocation(this.p,'canvas')
    const vao=gl.createVertexArray(),vbo=gl.createBuffer(),atlas=gl.createTexture()
    if (!vao || !vbo || !atlas) {
      gl.deleteProgram(this.p)
      gl.deleteVertexArray(vao); gl.deleteBuffer(vbo); gl.deleteTexture(atlas)
      throw Error('Unable to allocate overlay resources')
    }
    this.vao=vao; this.vbo=vbo; this.atlas=atlas
  }
  discard() {
    this.ready=false
    this.length=this.path.length=this.clips.length=this.shapes=this.images=0
    this.writing=undefined
  }
  begin(w:number,h:number) {
    this.discard()
    this.width=w; this.height=h
    // Evict only between frames so already queued glyphs remain valid.
    if (this.full) {
      this.bitmaps.clear()
      this.dirty.length=this.rowY=0
      this.rowX=this.rowH=1
      this.full=false
    }
    this.clip(0,0,w,h)
    return 1
  }
  clip(x:number,y:number,w:number,h:number) {
    const prev=this.clips[this.clips.length-1]
    if (prev && prev.x===x && prev.y===y && prev.w===w && prev.h===h) return
    const start=this.length/STRIDE
    if (prev && prev.start===start) this.clips.pop()
    this.clips.push({x,y,w,h,start})
  }
  private vertex(p:Point,coverage=1,u=.5,v=.5) {
    const i=this.length
    if (i===this.vertices.length) {
      const data=new Float32Array(i*2)
      new Uint32Array(data.buffer).set(this.words)
      this.vertices=data
      this.words=new Uint32Array(data.buffer)
    }
    const data=this.vertices
    data[i]=p.x; data[i+1]=p.y; data[i+2]=u; data[i+3]=v
    this.words[i+4]=this.argb
    data[i+5]=coverage
    this.length+=STRIDE
  }
  private quad(a:Point,b:Point,c:Point,d:Point,ab=1,cd=1) {
    this.vertex(a,ab); this.vertex(b,ab); this.vertex(c,cd)
    this.vertex(c,cd); this.vertex(d,cd); this.vertex(a,ab)
  }
  private strip(left:Point[],right:Point[],closed:boolean,inner=1,outer=1) {
    for (let i=closed?0:1;i<left.length;i++) {
      const j=i===0?left.length-1:i-1
      this.quad(left[j],left[i],right[i],right[j],inner,outer)
    }
  }
  private outline(closed:boolean) {
    const radius=this.stroke/2
    const offsets=joins(this.path,closed,this.miter,radius)
    if (!offsets) return 0
    const fringe=this.aa?.5:0
    const inside=Math.max(0,radius-fringe),outside=radius+fringe
    const left=offsets.map(j=>offset(j.p,j.left,inside))
    const right=offsets.map(j=>offset(j.p,j.right,inside))
    if (inside>0) this.strip(left,right,closed)
    if (fringe) {
      const opacity=Math.min(1,this.stroke)
      this.strip(left,offsets.map(j=>offset(j.p,j.left,outside)),closed,opacity,0)
      this.strip(right,offsets.map(j=>offset(j.p,j.right,outside)),closed,opacity,0)
    }
    return 1
  }
  private fill() {
    const path=this.path,n=path.length
    let area=0
    for (let i=1;i+1<n;i++) area+=cross(path[0],path[i],path[i+1])
    if (!area) return 0
    const sign=Math.sign(area)
    const convex=path.every((p,i)=>sign*cross(p,path[(i+1)%n],path[(i+2)%n])>=0)
    // Fill the interior up to the start of the AA ramp. Hard joins or a
    // concave outline can self-intersect when inset, so keep those exact.
    let core=path
    if (convex && this.aa) {
      const j=joins(path,true,10,0)
      if (j && j.length===n) {
        const inset=j.map(v=>offset(v.p,v.left,.5*sign))
        if (inset.every((p,i)=>sign*cross(p,inset[(i+1)%n],inset[(i+2)%n])>=0)) {
          core=inset
          this.strip(core,j.map(v=>offset(v.p,v.left,-.5*sign)),true,1,0)
        }
      }
    }
    if (convex) {
      for (let i=1;i+1<n;i++) {
        this.vertex(core[0]); this.vertex(core[i]); this.vertex(core[i+1])
      }
      return 1
    }
    // Simple concave polygons, e.g. a plugin's custom tile outline.
    // Roll back partial triangles if the path can't be triangulated.
    const start=this.length
    const ring=path.slice()
    while (ring.length>2) {
      const m=ring.length
      let i=0
      for (;i<m;i++) {
        const a=ring[(i+m-1)%m],b=ring[i],c=ring[(i+1)%m]
        if (sign*cross(a,b,c)<=0) continue
        if (ring.some(p=>p!==a && p!==b && p!==c &&
            sign*cross(a,b,p)>=0 && sign*cross(b,c,p)>=0 && sign*cross(c,a,p)>=0)) continue
        this.vertex(a); this.vertex(b); this.vertex(c)
        ring.splice(i,1)
        break
      }
      if (i===m) { this.length=start; return 0 }
    }
    return 1
  }
  polygon(argb:number,stroke:number,miter:number,aa:number) {
    this.path.length=0
    this.argb=argb; this.stroke=stroke; this.miter=miter; this.aa=!!aa
  }
  point(x:number,y:number) {
    // Java2D's default normalized stroke places paths at subpixel centers.
    if (this.stroke) {
      const center=this.aa?.25:.5
      x=Math.floor(x+.5-center)+center
      y=Math.floor(y+.5-center)+center
    }
    const prev=this.path[this.path.length-1]
    if (!prev || prev.x!==x || prev.y!==y) this.path.push({x,y})
  }
  endPath(closed:number) {
    const path=this.path
    if (!(this.argb>>>24) || !path.length) return 1
    if (closed && equal(path[0],path[path.length-1])) path.pop()
    if (path.length<(this.stroke?2:3)) return 0
    if (path.length>512) return 0
    const drawn=this.stroke ? this.outline(!!closed && path.length>2) : this.fill()
    if (drawn) this.shapes++
    return drawn
  }
  rect(x:number,y:number,w:number,h:number,argb:number,stroke:number,aa:number) {
    if (w<0 || h<0 || !(argb>>>24)) return
    if (stroke && (!w || !h)) return this.line(x,y,x+w,y+h,argb,stroke,aa)
    this.polygon(argb,stroke,10,aa)
    this.point(x,y); this.point(x+w,y); this.point(x+w,y+h); this.point(x,y+h)
    this.endPath(1)
  }
  line(x:number,y:number,u:number,v:number,argb:number,stroke:number,aa:number) {
    this.polygon(argb,stroke,10,aa)
    this.point(x,y); this.point(u,v)
    if (this.path.length===1) {
      const p=this.path[0]
      this.rect(p.x-stroke/2,p.y-stroke/2,stroke,stroke,argb,0,aa)
    } else this.endPath(0)
  }
  bitmap(id:number,w:number,h:number) {
    this.writing=undefined
    if (w<=0 || h<=0 || w>512 || h>128) return
    if (this.rowX+w>SIZE) {
      this.rowX=0; this.rowY+=this.rowH; this.rowH=0
    }
    if (this.rowY+h>SIZE) { this.full=true; return }
    const data=this.writing=new Uint8Array(w*h*4)
    const image={x:this.rowX,y:this.rowY,w,h,data}
    this.pos=0
    this.bitmaps.set(id,image); this.dirty.push(image)
    this.rowX+=w; this.rowH=Math.max(this.rowH,h)
  }
  pixels(values:number[]) {
    const data=this.writing
    if (!data) return
    // WasmGC appends two internal arguments after the eight Java words.
    for (let i=0;i<8 && i<values.length;i++) {
      const c=values[i]
      if (this.pos===data.length) break
      data[this.pos++]=c>>>16; data[this.pos++]=c>>>8; data[this.pos++]=c; data[this.pos++]=c>>>24
    }
  }
  image(id:number,x:number,y:number,w:number,h:number,argb:number) {
    if (!(argb>>>24) || !w || !h) return 1
    const img=this.bitmaps.get(id)
    if (!img) return 0
    this.argb=argb
    const a={x,y},b={x:x+w,y},c={x:x+w,y:y+h},d={x,y:y+h}
    const u=img.x,v=img.y,s=u+img.w,t=v+img.h
    this.vertex(a,1,u,v); this.vertex(b,1,s,v); this.vertex(c,1,s,t)
    this.vertex(c,1,s,t); this.vertex(d,1,u,t); this.vertex(a,1,u,v)
    this.images++
    return 1
  }
  private upload() {
    const gl=this.gl
    const pbo=gl.getParameter(gl.PIXEL_UNPACK_BUFFER_BINDING)
    const storage=[gl.UNPACK_ALIGNMENT,gl.UNPACK_ROW_LENGTH,gl.UNPACK_SKIP_ROWS,
      gl.UNPACK_SKIP_PIXELS,gl.UNPACK_FLIP_Y_WEBGL,gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL]
    const saved=storage.map(k=>gl.getParameter(k))
    try {
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,null)
      for (const key of storage) gl.pixelStorei(key,key===gl.UNPACK_ALIGNMENT?4:0)
      if (!this.initialized) {
        gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,SIZE,SIZE)
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST)
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST)
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
        // Solid geometry references this single opaque white texel.
        gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([255,255,255,255]))
      }
      for (const img of this.dirty) {
        gl.texSubImage2D(gl.TEXTURE_2D,0,img.x,img.y,img.w,img.h,gl.RGBA,gl.UNSIGNED_BYTE,img.data!)
        img.data=undefined
      }
      this.dirty.length=0
    } finally {
      storage.forEach((k,i)=>gl.pixelStorei(k,saved[i]))
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,pbo)
    }
  }
  // Standalone callers may have arbitrary GL state. The UI compositor owns
  // the next draw and sets its own program, VAO, viewport and blend factors.
  // Reading SCISSOR_BOX and blend parameters here can drain the GPU queue.
  private saveState() {
    const gl=this.gl
    const prevProgram=gl.getParameter(gl.CURRENT_PROGRAM),prevVao=gl.getParameter(gl.VERTEX_ARRAY_BINDING)
    const unit=gl.getParameter(gl.ACTIVE_TEXTURE)
    const viewport=gl.getParameter(gl.VIEWPORT),clip=gl.getParameter(gl.SCISSOR_BOX)
    const states=[gl.BLEND,gl.SCISSOR_TEST,gl.DEPTH_TEST,gl.CULL_FACE,gl.STENCIL_TEST]
    const enabled=states.map(s=>gl.isEnabled(s))
    const src=gl.getParameter(gl.BLEND_SRC_RGB),dst=gl.getParameter(gl.BLEND_DST_RGB)
    const srcA=gl.getParameter(gl.BLEND_SRC_ALPHA),dstA=gl.getParameter(gl.BLEND_DST_ALPHA)
    const rgb=gl.getParameter(gl.BLEND_EQUATION_RGB),alpha=gl.getParameter(gl.BLEND_EQUATION_ALPHA)
    const mask=gl.getParameter(gl.COLOR_WRITEMASK)
    return ()=>{
      gl.bindVertexArray(prevVao)
      gl.activeTexture(unit)
      gl.useProgram(prevProgram)
      gl.viewport(viewport[0],viewport[1],viewport[2],viewport[3])
      gl.scissor(clip[0],clip[1],clip[2],clip[3])
      gl.colorMask(mask[0],mask[1],mask[2],mask[3])
      gl.blendFuncSeparate(src,dst,srcA,dstA)
      gl.blendEquationSeparate(rgb,alpha)
      states.forEach((s,i)=>enabled[i] ? gl.enable(s) : gl.disable(s))
    }
  }
  flush(width:number,height:number,composing:boolean) {
    if (!this.ready || !this.length) return
    const gl=this.gl
    const restore=composing ? undefined : this.saveState()
    const array=gl.getParameter(gl.ARRAY_BUFFER_BINDING)
    gl.activeTexture(gl.TEXTURE0)
    const texture=gl.getParameter(gl.TEXTURE_BINDING_2D),sampler=gl.getParameter(gl.SAMPLER_BINDING)
    try {
      gl.useProgram(this.p)
      gl.uniform2f(this.canvas,this.width,this.height)
      gl.bindVertexArray(this.vao)
      gl.bindBuffer(gl.ARRAY_BUFFER,this.vbo)
      gl.bufferData(gl.ARRAY_BUFFER,this.vertices,gl.STREAM_DRAW,0,this.length)
      gl.bindTexture(gl.TEXTURE_2D,this.atlas)
      gl.bindSampler(0,null)
      if (this.dirty.length || !this.initialized) this.upload()
      if (!this.initialized) {
        for (let i=0;i<4;i++) gl.enableVertexAttribArray(i)
        gl.vertexAttribPointer(0,2,gl.FLOAT,false,STRIDE*4,0)
        gl.vertexAttribPointer(1,2,gl.FLOAT,false,STRIDE*4,8)
        gl.vertexAttribIPointer(2,1,gl.UNSIGNED_INT,STRIDE*4,16)
        gl.vertexAttribPointer(3,1,gl.FLOAT,false,STRIDE*4,20)
        this.initialized=true
      }
      gl.viewport(0,0,width,height)
      gl.enable(gl.BLEND); gl.enable(gl.SCISSOR_TEST)
      gl.disable(gl.CULL_FACE); gl.disable(gl.DEPTH_TEST); gl.disable(gl.STENCIL_TEST)
      gl.colorMask(true,true,true,true)
      gl.blendEquation(gl.FUNC_ADD)
      gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
      const sx=width/this.width,sy=height/this.height
      for (let i=0;i<this.clips.length;i++) {
        const {x,y,w,h,start}=this.clips[i]
        const count=(this.clips[i+1]?.start ?? this.length/STRIDE)-start
        if (!count || w<=0 || h<=0) continue
        const l=Math.max(0,Math.round(x*sx)),t=Math.max(0,Math.round(y*sy))
        const r=Math.min(width,Math.round((x+w)*sx)),b=Math.min(height,Math.round((y+h)*sy))
        if (r<=l || b<=t) continue
        gl.scissor(l,height-b,r-l,b-t)
        gl.drawArrays(gl.TRIANGLES,start,count)
        this.stats.overlayDraws++
      }
      this.stats.overlayShapes+=this.shapes
      this.stats.overlayImages+=this.images
    } finally {
      gl.bindSampler(0,sampler)
      gl.bindTexture(gl.TEXTURE_2D,texture)
      gl.bindBuffer(gl.ARRAY_BUFFER,array)
      if (restore) restore()
      else gl.disable(gl.SCISSOR_TEST)
    }
  }
}

function fail(stats:Stats,error:unknown) {
  stats.overlayError=String(error)
  console.warn('[WebGL] Falling back to Java overlays',error)
  return 0
}
export function discardOverlays(gl:WebGL2RenderingContext|undefined) {
  if (gl) queues.get(gl)?.discard()
}
export function flushOverlays(gl:WebGL2RenderingContext,width:number,height:number,composing=false) {
  const q=queues.get(gl)
  if (!q) return
  try {
    if (q.stats.enabled && !q.stats.error && !q.stats.overlayError) q.flush(width,height,composing)
  } catch (e) { fail(q.stats,e) }
  finally { q.discard() }
}

export function overlayNatives(context:()=>WebGL2RenderingContext|undefined,stats:Stats) {
  let q:Overlays|undefined
  return {
    Java_WebGLOverlays_begin(width:number,height:number) {
      const gl=context()
      q=undefined
      discardOverlays(gl)
      if (!gl || !stats.enabled || stats.error || stats.uiError || stats.overlayError ||
          !width || !height || gl.isContextLost()) return 0
      try {
        q=queues.get(gl)
        if (!q) queues.set(gl,q=new Overlays(gl,stats))
        return q.begin(width,height)
      } catch (e) { return fail(stats,e) }
    },
    Java_WebGLOverlays_clip(...args:Parameters<Overlays['clip']>) { q?.clip(...args) },
    Java_WebGLOverlays_polygon(...args:Parameters<Overlays['polygon']>) { q?.polygon(...args) },
    Java_WebGLOverlays_point(x:number,y:number) { q?.point(x,y) },
    Java_WebGLOverlays_points(a:number,b:number,c:number,d:number,e:number,f:number,g:number,h:number) {
      q?.point(a,b); q?.point(c,d); q?.point(e,f); q?.point(g,h)
    },
    Java_WebGLOverlays_endPath(closed:number) { return q?.endPath(closed)??0 },
    Java_WebGLOverlays_rect(...args:Parameters<Overlays['rect']>) { q?.rect(...args) },
    Java_WebGLOverlays_line(...args:Parameters<Overlays['line']>) { q?.line(...args) },
    Java_WebGLOverlays_bitmap(...args:Parameters<Overlays['bitmap']>) { q?.bitmap(...args) },
    Java_WebGLOverlays_pixels(...values:number[]) { q?.pixels(values) },
    Java_WebGLOverlays_image(...args:Parameters<Overlays['image']>) { return q?.image(...args)??0 },
    Java_WebGLOverlays_discard() { q?.discard(); q=undefined },
    Java_WebGLOverlays_finish() {
      if (!q) return 0
      q.ready=true
      q=undefined
      return 1
    }
  }
}
