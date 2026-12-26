declare const RUNE_SHADERS: Record<string,string>

// Translate the pinned scene shaders to GLSL ES 3.00. Desktop GLSL permits
// mixed integer/float arithmetic that WebGL rejects. Fail on an unknown
// include instead of silently omitting a rendering feature.
export function shaderSource(stage:'vert'|'frag', mode:number) {
  if (!Number.isInteger(mode) || mode<0 || mode>3) throw Error('Unsupported color correction')
  const includes: Record<string,string> = {
    texture_config:'#define TEXTURE_COUNT 256',
    colorblind_mode:'#define COLORBLIND_MODE '+mode,
    '"hsl_to_rgb.glsl"':RUNE_SHADERS.hsl_to_rgb,
    '"colorblind.glsl"':RUNE_SHADERS.colorblind,
  }
  // Match CheerpJ's translated RuneLite shaders. When the extension is
  // absent, fHsl keeps centroid sampling with perspective interpolation.
  const source=RUNE_SHADERS[stage]
    .replace('#version 330',`#version 300 es
#extension GL_NV_shader_noperspective_interpolation : enable
#ifndef GL_NV_shader_noperspective_interpolation
#define noperspective
#endif
// Fortis WebGL scene
precision highp float;
precision highp int;
precision highp sampler2DArray;`)
    .replace(/^#include (\S+)/gm,(_,key)=>{
      if (!Object.prototype.hasOwnProperty.call(includes,key)) throw Error('Unknown GLSL include '+key)
      return includes[key]
    })
    .replace(/(\d+\.\d*)f\b/g,'$1')
    .replace('vertf + base','vertf + vec3(base)')
    .replace('entityTint.xyz - hsl','vec3(entityTint.xyz) - hsl')
    .replace('* entityTint.w) / 128;', '* float(entityTint.w)) / 128.0;')
    .replace("((-expandedMapLoadingChunks * 8 + 1)", "(float(-expandedMapLoadingChunks * 8 + 1)")
    .replace("((104 + expandedMapLoadingChunks * 8 - 1)", "(float(104 + expandedMapLoadingChunks * 8 - 1)")
    .replace(/([+-]) drawDistance\)/g,'$1 float(drawDistance))')
    .replace('fogDepth * TILE_SIZE) * useFog','float(fogDepth) * TILE_SIZE) * float(useFog)')
  return "#version 300 es\n"+source.replace("#version 300 es","")
}

export function compileScene(gl:WebGL2RenderingContext, mode:number) {
  const program=gl.createProgram()
  if (!program) throw Error('Unable to create WebGL scene program')
  try {
    for (const stage of ['vert','frag'] as const) {
      const shader=gl.createShader(stage==='vert'?gl.VERTEX_SHADER:gl.FRAGMENT_SHADER)
      if (!shader) throw Error('Unable to create '+stage)
      try {
        gl.shaderSource(shader,shaderSource(stage,mode))
        gl.compileShader(shader)
        if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS))
          throw Error(stage+': '+gl.getShaderInfoLog(shader))
        gl.attachShader(program,shader)
      } finally { gl.deleteShader(shader) }
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(String(gl.getProgramInfoLog(program)))
    return program
  } catch (error) {
    gl.deleteProgram(program)
    throw error
  }
}
