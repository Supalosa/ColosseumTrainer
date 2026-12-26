// The four static resizable-classic widgets are below slots, icons, menus
// and plugin graphics. Render into RuneLite's source texture, so the normal
// UI shader still handles stretching, colour correction and screen fades.
const WIDTH=241, HEIGHT=308

class Panel {
  private readonly framebuffer:WebGLFramebuffer
  private readonly texture:WebGLTexture
  private readonly program:WebGLProgram
  private target?:WebGLTexture
  private sampler:WebGLUniformLocation|null
  constructor(private gl:WebGL2RenderingContext,rgba:Uint8Array) {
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
void main(){pixel=texture(panel,uv);}`)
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
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,WIDTH,HEIGHT,0,gl.RGBA,gl.UNSIGNED_BYTE,rgba)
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
  draw(width:number,height:number) {
    const gl=this.gl
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,this.framebuffer)
    gl.viewport(width-WIDTH,height-HEIGHT,WIDTH,HEIGHT)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D,this.texture)
    gl.useProgram(this.program)
    gl.uniform1i(this.sampler,0)
    gl.bindVertexArray(null)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE_MINUS_DST_ALPHA,gl.ONE)
    gl.drawArrays(gl.TRIANGLES,0,3)
    gl.disable(gl.BLEND)
    gl.bindTexture(gl.TEXTURE_2D,null)
  }
}

export function widgetCalls(getUI:()=>{gl:WebGL2RenderingContext,texture:WebGLTexture}|undefined,
  stats:{widgetDraws:number,widgetError:string}) {
  let stage:Uint8Array|undefined, panel:Panel|undefined, pending=false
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
    reset() { pending=false },
    flush(width:number,height:number) {
      if (!pending) return
      pending=false
      panel!.draw(width,height)
      stats.widgetDraws++
    },
    natives:{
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
            panel=new Panel(ui.gl,stage)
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
