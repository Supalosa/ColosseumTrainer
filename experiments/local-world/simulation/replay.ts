import type {Attempt,Replay} from './replay-codec'

// The worker's behaviour version. Bump it whenever the worker could compute a
// different frame from the same attempt and messages, including changes in the
// trainer, the SDK or loadouts.ts. Marks on maximum hits do not count, because
// frames are hashed without them. A replay from another version still plays if
// every frame matches, so this only explains one that does not.
export const SIM_VERSION = 14

// An attempt begins where the worker builds a fresh player from setup: at load,
// at a restart to setup and at a retry. The worker then resets its carried state
// and reseeds, so the attempt record below plus the messages that follow
// reproduce every later frame. A recording holds one attempt, never earlier ones,
// but a run that goes on after a clear is all one attempt.
let attempt:Attempt|null = null, events:[number,unknown][] = []
/** Whether live play went on from a replay in this attempt, so that its start was played before. */
let continued = false
let ticks = 0
export function countTick() { ticks++ }

// FNV-1a over every frame since the attempt began, chained across frames.
const BASIS = 0x811c9dc5
let check = BASIS
export function hashFrame(frame:Uint8Array) {
  let h = check
  for (let i = 0; i < frame.length; i++) h = Math.imul(h ^ frame[i], 0x01000193)
  check = h >>> 0
}

let waveStart = 0, previousPhase = ''
let finished:{attempt:Attempt|null, continued:boolean, events:[number,unknown][], count:number, start:number, ticks:number, check:number} | undefined

const startsWave = (data:any) => Number.isInteger(data?.wave) && !data.setup
// Start only launches the clock, and the others only a tutorial, which cannot be shared.
const ignored = (data:any) => data === 'start' || typeof data?.paused === 'boolean' || ['tutorialPause','dismiss','tab'].some(key => data?.[key] !== undefined)

export function recordMessage(data:any) {
  if (ignored(data)) return
  events.push([ticks, JSON.parse(JSON.stringify(data))])
  if (startsWave(data)) waveStart = ticks
}

/** A new attempt, or null for one a replay cannot hold. trigger is the message that began it; a retry's Start belongs to the attempt. */
export function beginAttempt(next:Attempt|null, trigger:unknown) {
  const start = startsWave(trigger) ? events.at(-1) : undefined
  attempt = next
  continued = false
  events = start ? [[0, start[1]]] : []
  ticks = waveStart = 0
  check = BASIS
}

/** Called after each tick's frame, so the recording's hash covers the frame that ended the wave. */
export function observePhase(phase = '') {
  if ((phase === 'cleared' || phase === 'dead') && (previousPhase === 'active' || previousPhase === 'countdown'))
    finished = {attempt, continued, events, count:events.length, start:waveStart, ticks, check}
  previousPhase = phase
}

/** The latest finished wave and everything before it in its attempt. trainer is the client's to fill in. An encoded replay leaves continued out. */
export function exportReplay():Replay & {continued:boolean} {
  if (!finished) throw Error('Finish a wave before sharing it')
  if (!finished.attempt) throw Error('A replay cannot hold a tutorial, or an item in this setup')
  const {attempt, continued, events, count, start, ticks, check} = finished
  return {trainer:0, continued, sim:SIM_VERSION, attempt, ticks, check, view:[start, ticks], events:events.slice(0, count)}
}

/** What a worker gives to play replays. */
export type Player = {
  /** Rebuild the attempt, and begin it with beginAttempt. */
  apply(attempt:Attempt):void
  handle(data:unknown):void
  tick():void
  /** Where each tick's frame goes. */
  output(to:(frame:Uint8Array) => void):void
  post(frame:Uint8Array):void
  /** A login and the first frame after it, for a client that saw none of the attempt. */
  open():Uint8Array[]
  /** The world as it stands, for a client that shows any other moment. Changes nothing that follows. */
  keyFrame():Uint8Array
  /** Go on as live play from here. */
  live():void
}

/**
 * The messages of a worker opened with ?replay, which takes no input until it is live.
 *   {check: Replay} plays it all at once and answers {matches, sim}, and error if it failed. sim is this worker's SIM_VERSION.
 *   {play: Replay}, with a port, does so too, answers on the port, and if it matches opens the fight where the viewer
 *     starts. 'start' runs it. The port gets {tick, ticks, actions} after each tick shown, counted from the viewer's
 *     start, with the messages the player sent before the next one.
 *   {seek: tick} shows that tick at once. {paused} and {speed} control the clock.
 *   {live: true} goes on as live play from the tick shown, and answers {live: true} on the port.
 */
export function replayHandler(player:Player) {
  let replay:Replay, at = 0, next = 0, port:MessagePort|undefined
  // What a viewer can see, from its start: each tick's frame, and the same moment as a key frame to jump to.
  let frames:Uint8Array[] = [], keys:Uint8Array[] = [], shown = 0
  let speed = 1, paused = false, running = false, timer:ReturnType<typeof setTimeout>|undefined, due = 0
  const load = (data:Replay) => { replay = data; at = next = 0; player.output(() => {}); player.apply(replay.attempt) }
  const advance = () => {
    while (next < replay.events.length && replay.events[next][0] === at) player.handle(replay.events[next++][1])
    player.tick()
    at++
  }
  const answer = (play:() => void) => {
    try {
      play()
      while (at < replay.ticks) advance()
      return {matches:next === replay.events.length && check === replay.check, sim:SIM_VERSION}
    } catch (failure) { return {matches:false, sim:SIM_VERSION, error:String((failure as Error)?.message ?? failure)} }
  }
  const last = () => keys.length-1
  // What the player did next while the tick shown stood.
  const actions = () => replay.events.filter(([tick]) => tick === replay.view[0]+shown).map(([,data]) => data)
  const report = () => port?.postMessage({tick:shown, ticks:last(), actions:actions()})
  const period = () => 600/speed
  const wake = () => {
    timer = undefined
    if (!running || paused || shown >= last()) return
    const now = performance.now()
    if (now >= due) {
      player.post(frames[shown++].slice())
      report()
      // As in live play, make up for timer jitter but not for a suspended tab.
      due = now-due > 150 ? now+period() : due+period()
    }
    timer = setTimeout(wake,Math.max(1,Math.ceil(due-performance.now())))
  }
  const resume = () => {
    clearTimeout(timer)
    due = performance.now()+period()
    wake()
  }
  function seek(tick:number) {
    shown = Math.max(0,Math.min(last(),tick))
    player.post(keys[shown].slice())
    report()
    resume()
  }
  return ({data,ports}:{data:any,ports?:readonly MessagePort[]}) => {
    if (data?.check) self.postMessage(answer(() => load(data.check)))
    else if (data?.play) {
      port = ports?.[0]
      let opening:Uint8Array[] = []
      const result = answer(() => {
        load(data.play)
        while (at < replay.view[0]) advance()
        opening = player.open()
        frames = []
        keys = [player.keyFrame()]
        player.output(frame => frames.push(frame))
        while (at < replay.view[1]) { advance(); keys.push(player.keyFrame()) }
        player.output(() => {})
      })
      port?.postMessage(result)
      if (!result.matches) return
      opening.forEach(player.post)
      shown = 0
      seek(0)
    } else if (!keys.length) return
    else if (data === 'start') { running = true; resume() }
    else if (Number.isInteger(data?.seek)) seek(data.seek)
    else if (typeof data?.paused === 'boolean') { paused = data.paused; resume() }
    else if ([0.5,1,2,4,8].includes(data?.speed)) { speed = data.speed; resume() }
    else if (data?.live === true) {
      running = false
      clearTimeout(timer)
      // The world stands at the end, so play it again up to the tick shown.
      if (at !== replay.view[0]+shown) {
        load(replay)
        while (at < replay.view[0]+shown) advance()
      }
      continued = true
      // A replay played to its end has already finished its fight.
      if (finished) finished.continued = true
      player.output(player.post)
      player.live()
      port?.postMessage({live:true})
    }
  }
}
