import type {ModelData,ModelPose} from './models'

declare const MODEL_WASM:string
type Kernel = {
  memory:WebAssembly.Memory
  input():number
  opaque():number
  alpha():number
  clip():number
  upload(...args:number[]):number
}

export function meshKernel() {
  if (typeof MODEL_WASM==='undefined' || !MODEL_WASM) return
  const bytes=Uint8Array.from(atob(MODEL_WASM),s=>s.charCodeAt(0))
  let kernel:Kernel
  try {
    kernel=new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports as Kernel
  } catch (error) {
    console.warn('[WebGL] Using TypeScript model uploader',error)
    return
  }
  const memory=kernel.memory.buffer
  const input=new Uint8Array(memory,kernel.input(),96*1024*4)
  const opaque=new Int32Array(memory,kernel.opaque(),8192*18)
  const alpha=new Int32Array(memory,kernel.alpha(),8192*18)
  const planes=new Float32Array(memory,kernel.clip(),16)
  return (m:ModelData,p:ModelPose,sin:number,cos:number,clip?:Float32Array)=>{
    if (!m.packet || m.packet.length>input.length) return
    input.set(m.packet)
    if (clip) planes.set(clip)
    const result=kernel.upload(p.x,p.y,p.z,sin,cos,p.cameraX,p.cameraY,p.cameraZ,
      Math.sin(p.yaw),Math.cos(p.yaw),Math.sin(p.pitch),Math.cos(p.pitch),Number(!!clip))
    if (result===-2) return
    const culled=result===-1
    return {culled,opaque:opaque.subarray(0,culled?0:(result&65535)*18),
      alpha:alpha.subarray(0,culled?0:(result>>>16)*18)}
  }
}
