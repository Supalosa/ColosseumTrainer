import {decodeReplay,encodeReplay,ReplayError,type Attempt,type Replay} from './replay-codec'

// The worker's behaviour version. Bump it whenever the worker could compute a
// different frame from the same attempt and messages, including changes in the
// trainer, the SDK or loadouts.ts. Replays play only on the same version.
export const SIM_VERSION = 6

// An attempt begins where the worker builds a fresh player from setup: at load,
// at a restart to setup and at a retry. The worker then resets its carried state
// and reseeds, so the attempt record below plus the messages that follow
// reproduce every later frame. A link holds one attempt, never earlier ones.
const params = new URLSearchParams(self.location?.search)
const replaying = params.has('replay')
const solarFlare = () => { const flare = Number(params.get('solarFlare')); return flare === 1 || flare === 2 ? flare : 0 }

let ticks = 0
const events:[number,unknown][] = []
export function countTick() { ticks++ }

// FNV-1a over every frame posted since the attempt began, chained across frames.
const BASIS = 0x811c9dc5
let check = BASIS
export function hashFrame(frame:Uint8Array) {
  let h = check
  for (let i = 0; i < frame.length; i++) h = Math.imul(h ^ frame[i], 0x01000193)
  check = h >>> 0
}

type Boundary = {attempt:Attempt|null, ticks:number, index:number}
let boundary:Boundary = {attempt:null, ticks:0, index:0}
// Starts since the boundary, the latest one's tick, and the attempt as it stood when its wave ended.
let starts = 0, waveStart = -1, previousPhase = ''
let finished:{boundary:Boundary, start:number, ticks:number, check:number, count:number, starts:number} | undefined

export function recordMessage(data:any) {
  // Start only launches the clock, which a replay drives itself.
  if (replaying || data === 'start') return
  events.push([ticks, JSON.parse(JSON.stringify(data))])
  if (Number.isInteger(data?.wave) && !data.setup) { starts++; waveStart = ticks }
}

/** A new attempt from setup. trigger is the message that began it; a retry's Start belongs to the attempt. */
export function beginAttempt(attempt:Attempt|null, trigger:any) {
  check = BASIS
  if (replaying) return
  const retry = Number.isInteger(trigger?.wave) && !trigger.setup
  boundary = {attempt, ticks, index:events.length - (retry ? 1 : 0)}
  starts = retry ? 1 : 0
}

/** Called after each tick's frame, so the snapshot's hash covers the frame that ended the wave. */
export function observePhase(phase:string|undefined) {
  const ended = (phase === 'cleared' || phase === 'dead') && (previousPhase === 'active' || previousPhase === 'countdown')
  if (ended && !replaying) finished = {boundary, start:waveStart, ticks, check, count:events.length, starts}
  previousPhase = phase ?? ''
}

/** The latest finished wave and the setup before it, as a link payload. Refuses anything it can't isolate. */
export async function exportWave(resumed:boolean):Promise<string> {
  if (resumed) throw new ReplayError('This session was restored after a reload, so its waves cannot be shared')
  if (!finished) throw new ReplayError('Finish a wave before copying its replay')
  const {boundary:{attempt, ticks:from, index}, start, ticks:end, check:hash, count, starts:started} = finished
  if (started !== 1) throw new ReplayError('This wave continued from the last one. Start a wave from setup to share it.')
  if (!attempt) throw new ReplayError('Replays cannot store tutorials or an item in this setup yet')
  return encodeReplay({sim:SIM_VERSION, solarFlare:solarFlare(), attempt, ticks:end-from, check:hash,
    view:[start-from, end-from], events:events.slice(index, count).map(([t,m]) => [t-from, m])})
}

/**
 * In replay mode the worker ignores live input. {verify: link payload} or {inflate: Replay}
 * rebuilds the attempt, plays its messages at once and posts {inflated} with whether every frame matched.
 */
export function replayHandler(handle:(data:unknown)=>void, tick:()=>void, apply:(attempt:Attempt)=>void) {
  return ({data}:{data:any}) => {
    if (data?.verify === undefined && data?.inflate === undefined) return
    const decoded:Promise<Replay> = data.verify !== undefined ? decodeReplay(String(data.verify)) : Promise.resolve(data.inflate)
    decoded.then(replay => {
      if (replay.sim !== SIM_VERSION) throw new ReplayError('This replay comes from another trainer version')
      if (replay.solarFlare !== solarFlare()) throw new ReplayError('This replay needs another Solar Flare setting')
      apply(replay.attempt)
      let t = 0, i = 0
      for (;;) {
        while (i < replay.events.length && replay.events[i][0] === t) handle(replay.events[i++][1])
        if (t >= replay.ticks) break
        tick()
        t++
      }
      self.postMessage({inflated:i === replay.events.length && check === replay.check})
    }).catch(error => self.postMessage({inflated:false, error:error.message}))
  }
}
