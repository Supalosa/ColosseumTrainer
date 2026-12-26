// The four static resizable-classic widgets are below slots, icons, menus
// and plugin graphics. Render into RuneLite's source texture, so the normal
// UI shader still handles stretching, colour correction and screen fades.
const WIDTH=241, HEIGHT=308

class UiBlit {
  private readonly framebuffer:WebGLFramebuffer
  private readonly texture:WebGLTexture
  private readonly program:WebGLProgram
  private target?:WebGLTexture
  private sampler:WebGLUniformLocation|null
  constructor(private gl:WebGL2RenderingContext,readonly width:number,readonly height:number,
    rgba:Uint8Array|null) {
    const fbo=gl.createFramebuffer(),tex=gl.createTexture(),program=gl.createProgram()
    if (!fbo || !tex || !program) throw Error('Cannot allocate panel')
    this.framebuffer=fbo
    this.texture=tex
    this.program=program
    const attach=(stage:number,source:string)=>{
      const shader=gl.createShader(stage)
      if (!shader) throw Error('Cannot allocate panel shader')
      gl.shaderSource(shader,source)
      gl.compileShader(shader)
      gl.attachShader(program,shader)
      gl.deleteShader(shader)
    }
    attach(gl.VERTEX_SHADER,`#version 300 es
out vec2 uv;
void main(){
  uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}`)
    attach(gl.FRAGMENT_SHADER,`#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D panel;
out vec4 pixel;
void main(){pixel=texture(panel,uv)${rgba?'':'.bgra'};}`)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program) || 'Panel shader')
    this.sampler=gl.getUniformLocation(program,'panel')
    const previous=gl.getParameter(gl.TEXTURE_BINDING_2D)
    const pbo=gl.getParameter(gl.PIXEL_UNPACK_BUFFER_BINDING)
    const keys=[gl.UNPACK_ROW_LENGTH,gl.UNPACK_SKIP_ROWS,gl.UNPACK_SKIP_PIXELS,
      gl.UNPACK_FLIP_Y_WEBGL,gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,gl.UNPACK_ALIGNMENT]
    const saved=keys.map(k=>gl.getParameter(k))
    try {
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,null)
      keys.forEach(k=>gl.pixelStorei(k,k===gl.UNPACK_ALIGNMENT?4:0))
      gl.bindTexture(gl.TEXTURE_2D,tex)
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,width,height,0,gl.RGBA,gl.UNSIGNED_BYTE,rgba)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST)
    } finally {
      keys.forEach((k,i)=>gl.pixelStorei(k,saved[i]))
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,pbo)
      gl.bindTexture(gl.TEXTURE_2D,previous)
    }
  }
  bind(target:WebGLTexture) {
    if (this.target===target) return
    const gl=this.gl
    const previous=gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING)
    try {
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,this.framebuffer)
      gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,target,0)
      if (gl.checkFramebufferStatus(gl.DRAW_FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)
        throw Error('Incompatible UI texture')
      this.target=target
    } finally { gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,previous) }
  }
  bindSource() {
    this.gl.bindTexture(this.gl.TEXTURE_2D,this.texture)
  }
  dispose() {
    this.gl.deleteTexture(this.texture)
    this.gl.deleteFramebuffer(this.framebuffer)
    this.gl.deleteProgram(this.program)
  }
  draw(width:number,height:number,backdrop:boolean) {
    const gl=this.gl
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,this.framebuffer)
    gl.viewport(width-this.width,height-this.height,this.width,this.height)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D,this.texture)
    gl.useProgram(this.program)
    gl.uniform1i(this.sampler,0)
    gl.bindVertexArray(null)
    if (backdrop) {
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE_MINUS_DST_ALPHA,gl.ONE)
    } else gl.disable(gl.BLEND)
    gl.drawArrays(gl.TRIANGLES,0,3)
    gl.disable(gl.BLEND)
    gl.bindTexture(gl.TEXTURE_2D,null)
  }
}

export function widgetCalls(getUI:()=>{gl:WebGL2RenderingContext,texture:WebGLTexture}|undefined,
  stats:{widgetDraws:number,widgetError:string}) {
  let stage:Uint8Array|undefined, panel:UiBlit|undefined, pending=false
  let upload:UiBlit|undefined, convert=false
  let x=0,y=0,w=0,h=0,offset=0,tile=false
  const put=(c:number)=>{
    if (offset>=w*h) return
    const i=offset++
    if (!c) return
    const dx=x+i%w,dy=y+Math.floor(i/w)
    const r=c>>>16&255,g=c>>>8&255,b=c&255
    for(let row=dy;row<(tile?281:dy+1);row+=h)
      for(let col=dx;col<(tile?220:dx+1);col+=w){
        const pos=(row*WIDTH+col)*4
        stage![pos]=tile?r*106>>8:r
        stage![pos+1]=tile?g*106>>8:g
        stage![pos+2]=tile?b*106>>8:b
        stage![pos+3]=tile?106:255
      }
  }
  return {
    reset() { pending=convert=false },
    flush(width:number,height:number) {
      if (convert) {
        convert=false
        upload!.draw(width,height,false)
      }
      if (!pending) return
      pending=false
      panel!.draw(width,height,true)
      stats.widgetDraws++
    },
    natives:{
      // Little-endian ARGB arrives as BGRA bytes. Swap channels in the
      // shader before drawing the panel or applying RuneLite UI scaling.
      Java_WebGLInterface_bindPixels(width:number,height:number) {
        convert=false
        const ui=getUI()
        if (!ui || ui.gl.isContextLost() || stats.widgetError) return 0
        try {
          if (upload && (upload.width!==width || upload.height!==height)) {
            upload.dispose()
            upload=undefined
          }
          upload??=new UiBlit(ui.gl,width,height,null)
          upload.bind(ui.texture)
          upload.bindSource()
          convert=true
          return 1
        } catch(e) {
          stats.widgetError=String(e)
          console.warn('[WebGL] Using RuneLite interface upload',e)
          return 0
        }
      },
      Java_SidePanel_sprite(left:number,top:number,width:number,height:number,repeat:number){
        if (repeat) stage=new Uint8Array(WIDTH*HEIGHT*4)
        x=left;y=top;w=width;h=height;offset=0;tile=!!repeat
      },
      Java_SidePanel_pixels(a:number,b:number,c:number,d:number,e:number,f:number,g:number,h:number){
        put(a);put(b);put(c);put(d);put(e);put(f);put(g);put(h)
      },
      Java_SidePanel_queue(){
        const ui=getUI()
        if (!ui || stats.widgetError || ui.gl.isContextLost()) return 0
        try {
          if (!panel && stage) {
            panel=new UiBlit(ui.gl,WIDTH,HEIGHT,stage)
            stage=undefined
          }
          if (!panel) return 0
          panel.bind(ui.texture)
          pending=true
          return 1
        } catch(e) {
          stats.widgetError=String(e)
          console.warn('[WebGL] Using Java widget backdrop',e)
          return 0
        }
      }
    }
  }
}
