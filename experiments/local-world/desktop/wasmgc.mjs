// In CheerpJ 5.1 WasmGC native callbacks receive primitive arguments directly,
// without the library argument used by the regular engine.
export function wasmBridge(natives, keybinds, worker) {
  let reply='', path='', next=0
  // Reuse one scratch array instead of allocating a string for every pair.
  const units = new Uint16Array(1024)
  let used=0
  function flush() {
    if (used) reply+=String.fromCharCode(...units.subarray(0,used))
    used=0
  }
  const files=new Map()
  let keys
  const pcm=new Int8Array(1024)
  const words=new DataView(pcm.buffer)
  const inbox=[]
  let current,open=false,status,settings,started
  return {
    enableFramePacing,
    app(classpath) {
      let login=[]
      return {
        connect(...frames) { login=frames },
        start(size,seed) {
          return new Promise(resolve=>{
            started=resolve
            cheerpjRunMain('WasmDesktop',classpath,String(size),seed,...login)
              .then(code=>{ throw Error('Java exited with code '+code) })
              .catch(error=>{ if(!status?.startsWith('Failed')) status='Failed '+error; resolve() })
          })
        },
        receive(frame) { inbox.push(frame) },
        openKeybinds() { open=true },
        status() { return status },
        frameSettings() { return settings }
      }
    },
    natives: {
      Java_WasmDesktop_pendingFrames() { return inbox.length },
      Java_WasmDesktop_nextLength() {
        current=inbox.shift()
        return current?.length ?? -1
      },
      Java_WasmDesktop_nextWord(i) {
        // Out-of-range bytes in the final word become zero under bitwise OR.
        return current[i] | current[i+1]<<8 | current[i+2]<<16 | current[i+3]<<24
      },
      Java_WasmDesktop_keybinds() { const value=open; open=false; return value },
      Java_WasmDesktop_publish(channel) {
        flush()
        if(channel===0) { status=reply; started?.(); started=null }
        else if(channel===1) settings=reply
        else worker.postMessage(JSON.parse(reply))
        reply=''
      },
      Java_WasmDesktop_chars(a,b,c,d) {
        if(used+8>units.length) flush()
        units[used++]=a; units[used++]=a>>>16
        units[used++]=b; units[used++]=b>>>16
        units[used++]=c; units[used++]=c>>>16
        units[used++]=d; units[used++]=d>>>16
      },
      Java_WasmDesktop_pair(a,b) {
        if(used+2>units.length) flush()
        units[used++]=a
        if(b>=0) units[used++]=b
      },
      Java_WasmFiles_pathChar(c) { path+=String.fromCharCode(c) },
      Java_WasmFiles_request(index) {
        const id=++next
        files.set(id,0)
        const data=index===-2 ? natives.Java_PluginHub_download(null,path) :
          index===-1 ? natives.Java_CacheSeed_read() : natives.Java_CacheSocket_readPage(null,index)
        path=''
        function mount(bytes) {
          if(!files.has(id)) return
          if(!bytes) return files.set(id,-1)
          cheerpOSAddStringFile('/str/fortis-'+id,new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength))
          files.set(id,1)
        }
        if(data instanceof Int8Array) mount(data)
        else data.then(mount).catch(error=>{
          console.error(error)
          if(files.has(id)) files.set(id,-1)
        })
        return id
      },
      Java_WasmFiles_state(id) { return files.get(id) },
      Java_WasmFiles_release(id) {
        if(files.get(id)===1) cheerpOSRemoveStringFile('/str/fortis-'+id)
        files.delete(id)
      },
      Java_Keybinds_loadKey(index) {
        // The wizard may still be open when the bridge is created.
        keys ??= keybinds.load() ?? []
        return keys[index] ?? -1
      },
      Java_Keybinds_saveKey(index,key) {
        keys[index]=key
        if(index===13) keybinds.save(null,keys)
      },
      Java_BrowserAudio_samples(i,a,b,c,d) {
        words.setInt32(i,a,true)
        words.setInt32(i+4,b,true)
        words.setInt32(i+8,c,true)
        words.setInt32(i+12,d,true)
      },
      Java_BrowserAudio_sample(i,a,b) { pcm[i]=a; pcm[i+1]=b },
      Java_BrowserAudio_play(length,channels) {
        natives.Java_BrowserAudio_submit(null,pcm,0,length,channels)
      }
    }
  }
}

// CheerpJ 5.1 queues its X11 swap synchronously after RuneLite resolves
// the scene framebuffer. Give the swap its own browser task so rendering
// can continue between display refreshes. Keep regular RAF for input,
// Swing, overlays and all work outside the synchronous blit/swap call.
function enableFramePacing() {
  if (!globalThis.scheduler?.postTask || !globalThis.WebGL2RenderingContext) return
  const timing=window.fortisPacing={swaps:0,waitMs:0,maxMs:0}
  const gl = WebGL2RenderingContext.prototype
  const blit = gl.blitFramebuffer
  function resolveScene(...args) {
    const result = blit.apply(this,args)
    if (document.hidden) return result
    const raf = window.requestAnimationFrame
    function swap(callback) {
      window.requestAnimationFrame = raf
      const start=performance.now()
      scheduler.postTask(() => {
        const now=performance.now()
        timing.swaps++
        timing.waitMs+=now-start
        timing.maxMs=Math.max(timing.maxMs,now-start)
        callback(now)
      })
      return 0
    }
    window.requestAnimationFrame = swap
    queueMicrotask(() => {
      if (window.requestAnimationFrame === swap) window.requestAnimationFrame = raf
    })
    return result
  }
  gl.blitFramebuffer = resolveScene
}
