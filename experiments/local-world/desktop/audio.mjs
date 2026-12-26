// One output line for the client's mixer. Web Audio resamples to the device rate.
const rate = 22050
let context, output, end = 0, silentEnd = 0

function unlock() {
  if (!context) {
    context = new AudioContext({latencyHint:'interactive'})
    reset()
  }
  if (context.state !== 'running') context.resume().catch(console.warn)
}
for (const event of ['pointerdown','keydown','touchend'])
  window.addEventListener(event,unlock,{capture:true,passive:true})

function reset() {
  end = silentEnd = 0
  output?.disconnect()
  if (context) {
    output = context.createGain()
    output.connect(context.destination)
  }
}

function silence(frames) {
  if (context?.state === 'running') {
    end = Math.max(end,context.currentTime) + frames/rate
  } else {
    silentEnd = Math.max(silentEnd,performance.now()/1000) + frames/rate
  }
}

export const audio = {
  Java_BrowserAudio_silence: silence,
  Java_BrowserAudio_reset() { reset() },
  Java_BrowserAudio_queued() {
    if (context?.state !== 'running')
      return Math.max(0,Math.round((silentEnd-performance.now()/1000)*rate))
    return Math.max(0,Math.round((end-context.currentTime)*rate))
  },
  Java_BrowserAudio_submit(lib,data,offset,length,channels) {
    const frames = length/(2*channels)
    // The client refills an empty line on every poll. Discard pre-gesture
    // samples but keep the same playback clock until Web Audio takes over.
    if (context?.state !== 'running') {
      silence(frames)
      return
    }
    silentEnd = 0
    const buffer = context.createBuffer(channels,frames,rate)
    for (let ch=0; ch<channels; ch++) {
      const samples = buffer.getChannelData(ch)
      for (let i=0, p=offset+2*ch; i<frames; i++, p+=2*channels)
        samples[i] = ((data[p]&255) | (data[p+1]<<8))/32768
    }
    const source = context.createBufferSource()
    source.buffer = buffer
    source.connect(output)
    const start = Math.max(end,context.currentTime)
    source.start(start)
    end = start + buffer.duration
  }
}
