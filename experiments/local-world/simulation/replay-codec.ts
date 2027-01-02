// Replay link format 3: deflate-raw of the body below, as base64url.
//
//   u8 format (3)            u8 trainer, numbered by the client
//   u32 SIM_VERSION, which only explains a replay that no longer matches
//   the attempt: u32 seed, varint wave, the last tile sent (2 signed varints),
//     session XP (u8 count, then skill and tenths), 39 gear IDs (11 worn, 28 carried),
//     the floor (varint count, then ID and tile), the setup's active potions as bits,
//     and the trainer's own numbers (u8 count, then signed varints)
//   varint ticks             u32 frame hash from the attempt's start through those ticks
//   varint view start        varint view end     (the ticks a viewer is shown)
//   the camera: u8 looks a tick, 0 for none, then that many for each tick a viewer is shown, as
//     varint count of looks the same as the last, then the next one's change from it: signed varint
//     turn, varint zigzag tilt<<1 | whether a signed varint zoom follows
//   actions: u8 opcode<<3 | tick delta (7 = a varint of delta-7 follows), then its fields
//
// Every message that can change the fight is stored exactly. One no opcode
// matches cannot be shared, so links never carry arbitrary JSON.
// A layout is text here. The client turns it into the worker's preconstructed
// wave and back, so links to layouts and to fights can share one encoding.
// Format 2 had no camera, and still decodes.
export const FORMAT = 3
const MAX_TICKS = 100_000, MAX_ACTIONS = 100_000, MAX_BYTES = 1 << 20, MAX_LAYOUT = 400

/** Where an attempt begins: what the worker builds from setup, then resets and reseeds. state is the trainer's own. */
export type Attempt = {
  seed:number, wave:number, tile:[number,number], xp:[string,number][], gear:number[], floor:[number,number,number][], potions:number, state:number[]
}
/** How the player saw the fight, which the worker neither knows nor checks. A client adds it to what exportReplay returns. */
export type Camera = {
  /** How many looks each tick has, evenly spaced from its start. */
  rate:number
  /** Turn (TURN to a full one), tilt in the same units, and zoom in the client's own. rate for each tick from the viewer's start through its end. */
  looks:[number,number,number][]
}
export const TURN = 2048
export type Replay = {
  trainer:number, sim:number, attempt:Attempt, ticks:number, check:number, view:[number,number], events:[number,any][], camera?:Camera
}
const GEAR = 39
export class ReplayError extends Error {}

// Places in these lists are part of the format. Append, and never reorder.
const NPC_TYPES = ['serpent-shaman','javelin-colossus','jaguar-warrior','manticore','minotaur','shockwave-colossus']
const SKILLS = ['attack','defence','strength','range','magic','hitpoint']
const INVOCATIONS = ['mantimayhem','reentry','blasphemy','relentless','quartet','totemic','doom','solarflare','myopia','frailty']
const ATTACKS = ['spear','shield','triple','grapple','phases']

class Writer {
  bytes:number[] = []
  u8(v:number) { this.bytes.push(v & 255) }
  u32(v:number) { this.bytes.push(v>>>24 & 255, v>>>16 & 255, v>>>8 & 255, v & 255) }
  uv(v:number) { while (v > 127) { this.u8(v & 127 | 128); v = Math.floor(v/128) } this.u8(v) }
  sv(v:number) { this.uv(v < 0 ? -2*v-1 : 2*v) }
  str(s:string) { const b = new TextEncoder().encode(s); this.uv(b.length); for (const x of b) this.u8(x) }
}
class Reader {
  i = 0
  constructor(readonly buf:Uint8Array) {}
  get done() { return this.i >= this.buf.length }
  u8() { if (this.i >= this.buf.length) throw new ReplayError('The replay link is cut short'); return this.buf[this.i++] }
  u32() { return (this.u8()<<24 | this.u8()<<16 | this.u8()<<8 | this.u8()) >>> 0 }
  uv() {
    let v = 0, m = 1, b
    do { b = this.u8(); v += (b & 127)*m; m *= 128; if (m > 2**42) throw new ReplayError('The replay link is damaged') } while (b & 128)
    return v
  }
  sv() { const v = this.uv(); return v & 1 ? -(v+1)/2 : v/2 }
  str() {
    const n = this.uv()
    if (this.i+n > this.buf.length) throw new ReplayError('The replay link is cut short')
    return new TextDecoder().decode(this.buf.subarray(this.i, this.i += n))
  }
}

const int = (v:unknown):v is number => Number.isInteger(v) && (v as number) >= 0
const sint = (v:unknown):v is number => Number.isInteger(v)
const byte = (v:unknown) => int(v) && v < 256
const only = (m:any, ...k:string[]) => typeof m === 'object' && m !== null && !Array.isArray(m) && Object.keys(m).every(x => k.includes(x))
type Op = [(m:any) => ((w:Writer) => void) | false, (r:Reader) => unknown]
const slot = (field:string):Op => [
  m => only(m,field,'item') && byte(m[field]) && int(m.item) && (w => { w.u8(m[field]); w.uv(m.item) }),
  r => ({[field]:r.u8(), item:r.uv()})]
const flag = (field:string):Op => [m => only(m,field) && m[field] === true && (() => {}), () => ({[field]:true})]

// Opcodes are part of the format. Append new ones; never renumber.
const OPS:Op[] = [
  /*0 reserved: start is never recorded*/ [() => false, () => { throw new ReplayError('The replay link is damaged') }],
  /*1*/ [m => only(m,'target') && Array.isArray(m.target) && m.target.length === 2 && m.target.every(sint) && (w => { w.sv(m.target[0]); w.sv(m.target[1]) }),
         r => ({target:[r.sv(), r.sv()]})],
  /*2*/ [m => only(m,'attack') && int(m.attack) && (w => w.uv(m.attack)), r => ({attack:r.uv()})],
  /*3*/ [m => only(m,'prayer') && byte(m.prayer) && (w => w.u8(m.prayer)), r => ({prayer:r.u8()})],
  /*4*/ flag('quick'), /*5*/ flag('special'), /*6*/ flag('run'),
  /*7*/ [m => only(m,'spell') && int(m.spell) && (w => w.uv(m.spell)), r => ({spell:r.uv()})],
  /*8*/ slot('eat'), /*9*/ slot('equip'), /*10*/ slot('unequip'), /*11*/ slot('drop'),
  /*12*/ [m => only(m,'drag','to','item','other') && byte(m.drag) && byte(m.to) && int(m.item) && int(m.other) &&
            (w => { w.u8(m.drag); w.u8(m.to); w.uv(m.item); w.uv(m.other) }),
          r => ({drag:r.u8(), to:r.u8(), item:r.uv(), other:r.uv()})],
  /*13*/ [m => only(m,'take','item') && Array.isArray(m.take) && m.take.length === 2 && m.take.every(sint) && int(m.item) &&
            (w => { w.sv(m.take[0]); w.sv(m.take[1]); w.uv(m.item) }),
          r => ({take:[r.sv(), r.sv()], item:r.uv()})],
  /*14*/ [writeWave, readWave],
  /*15*/ [m => only(m,'loadout') && Array.isArray(m.loadout) && m.loadout.length < 256 && m.loadout.every(int) &&
            (w => { w.u8(m.loadout.length); for (const v of m.loadout) w.uv(v) }),
          r => ({loadout:Array.from({length:r.u8()}, () => r.uv())})],
  /*16*/ [m => only(m,'spawn') && int(m.spawn) && (w => w.uv(m.spawn)), r => ({spawn:r.uv()})],
  /*17*/ [m => only(m,'target','invertRun') && m.invertRun === true && Array.isArray(m.target) && m.target.length === 2 && m.target.every(sint) &&
            (w => { w.sv(m.target[0]); w.sv(m.target[1]) }),
          r => ({target:[r.sv(), r.sv()], invertRun:true})],
  /*18*/ [m => only(m,'withdraw','count') && int(m.withdraw) && byte(m.count) && (w => { w.uv(m.withdraw); w.u8(m.count) }),
          r => ({withdraw:r.uv(), count:r.u8()})],
  /*19*/ [m => only(m,'deposit','item','count') && byte(m.deposit) && int(m.item) && byte(m.count) &&
            (w => { w.u8(m.deposit); w.uv(m.item); w.u8(m.count) }),
          r => ({deposit:r.u8(), item:r.uv(), count:r.u8()})],
  /*20*/ flag('removeWorn'),
  /*21*/ [m => only(m,'loadout','potions') && [m.loadout,m.potions].every(list => Array.isArray(list) && list.length < 256 && list.every(int)) &&
            (w => { for (const list of [m.loadout,m.potions]) { w.u8(list.length); for (const v of list) w.uv(v) } }),
          r => ({loadout:Array.from({length:r.u8()}, () => r.uv()), potions:Array.from({length:r.u8()}, () => r.uv())})],
  /*22*/ [m => only(m,'solPhase') && byte(m.solPhase) && (w => w.u8(m.solPhase)), r => ({solPhase:r.u8()})],
  /*23*/ flag('skipEntrance'),
]

// A Start's three switches, then which of its choices follow. Missing switches mean what the worker takes them for.
function writeWave(m:any) {
  if (!only(m,'wave','south','aggressive','setup','preconstructed','invocations','southSpawns','entrance','withoutAttacks') || !byte(m.wave)) return false
  if (![m.south,m.aggressive,m.setup,m.entrance].every(v => v === undefined || typeof v === 'boolean')) return false
  const {preconstructed:layout, invocations, southSpawns:south, withoutAttacks:without} = m
  if (layout !== undefined && (typeof layout !== 'string' || !/^[ -~]+$/.test(layout) || layout.length > MAX_LAYOUT)) return false
  if (invocations !== undefined && (!only(invocations,...INVOCATIONS) || !Object.values(invocations).every(tier => byte(tier) && (tier as number) < 16))) return false
  if (south !== undefined && !(Array.isArray(south) && south.length < 16 && south.every(type => NPC_TYPES.includes(type)))) return false
  if (without !== undefined && !(Array.isArray(without) && without.every(attack => ATTACKS.includes(attack)))) return false
  return (w:Writer) => {
    w.u8(m.wave)
    w.u8(Number(m.south === true) | Number(m.aggressive !== false)<<1 | Number(m.setup === true)<<2 | Number(m.entrance === true)<<3 |
      Number(layout !== undefined)<<4 | Number(invocations !== undefined)<<5 | Number(south !== undefined)<<6 | Number(without !== undefined)<<7)
    if (layout !== undefined) w.str(layout)
    if (invocations !== undefined) {
      const chosen = Object.entries(invocations)
      w.u8(chosen.length)
      for (const [name,tier] of chosen) w.u8(INVOCATIONS.indexOf(name)<<4 | tier as number)
    }
    if (south !== undefined) { w.u8(south.length); for (const type of south) w.u8(NPC_TYPES.indexOf(type)) }
    if (without !== undefined) w.u8(ATTACKS.reduce((bits,attack,i) => without.includes(attack) ? bits | 1<<i : bits,0))
  }
}
function named(list:string[], i:number) {
  if (i >= list.length) throw new ReplayError('The replay link is damaged')
  return list[i]
}
function readWave(r:Reader) {
  const wave = r.u8(), b = r.u8()
  const m:any = {wave, south:!!(b & 1), aggressive:!!(b & 2), setup:!!(b & 4)}
  if (b & 8) m.entrance = true
  if (b & 16) {
    m.preconstructed = r.str()
    if (!/^[ -~]+$/.test(m.preconstructed) || m.preconstructed.length > MAX_LAYOUT) throw new ReplayError('The replay link is damaged')
  }
  if (b & 32) m.invocations = Object.fromEntries(Array.from({length:r.u8()}, () => { const v = r.u8(); return [named(INVOCATIONS,v>>4), v & 15] }))
  if (b & 64) m.southSpawns = Array.from({length:r.u8()}, () => named(NPC_TYPES,r.u8()))
  if (b & 128) { const bits = r.u8(); m.withoutAttacks = ATTACKS.filter((_,i) => bits & 1<<i) }
  return m
}

const MAX_RATE = 10
const looksIn = ([start,end]:[number,number], rate:number) => (end-start+1)*rate
function writeCamera(w:Writer, {camera,view}:Replay) {
  w.u8(camera?.rate ?? 0)
  if (!camera) return
  const {rate,looks} = camera
  if (!int(rate) || rate < 1 || rate > MAX_RATE || looks.length !== looksIn(view,rate) || !looks.every(look => look.length === 3 && look.every(int) && look[0] < TURN))
    throw new ReplayError('This camera cannot be stored in a replay link')
  let last = [0,0,0], same = 0
  for (const look of looks) {
    const [turn,tilt,zoom] = look.map((v,i) => v-last[i])
    if (!turn && !tilt && !zoom) { same++; continue }
    w.uv(same)
    same = 0
    last = look
    // The short way round.
    w.sv((turn+TURN*1.5) % TURN - TURN/2)
    w.uv((tilt < 0 ? -2*tilt-1 : 2*tilt)*2 + Number(zoom !== 0))
    if (zoom) w.sv(zoom)
  }
  if (same) w.uv(same)
}
function readCamera(r:Reader, view:[number,number]):Camera|undefined {
  const rate = r.u8()
  if (!rate) return
  if (rate > MAX_RATE) throw new ReplayError('The replay link is damaged')
  const looks:Camera['looks'] = [], count = looksIn(view,rate)
  let last:Camera['looks'][number] = [0,0,0]
  while (looks.length < count) {
    const same = r.uv()
    if (same > count-looks.length) throw new ReplayError('The replay link is damaged')
    for (let i = 0; i < same; i++) looks.push(last)
    if (looks.length === count) break
    const turn = ((last[0]+r.sv()) % TURN + TURN) % TURN, v = r.uv(), tilt = Math.floor(v/2)
    last = [turn, last[1] + (tilt & 1 ? -(tilt+1)/2 : tilt/2), last[2] + (v & 1 ? r.sv() : 0)]
    if (!last.every(int)) throw new ReplayError('The replay link is damaged')
    looks.push(last)
  }
  return {rate,looks}
}

export function encodeBody(replay:Replay):Uint8Array {
  const w = new Writer(), a = replay.attempt
  w.u8(FORMAT); w.u8(replay.trainer); w.u32(replay.sim)
  if (a.gear.length !== GEAR || ![a.wave, a.potions, ...a.gear].every(int) || !a.state.every(sint) || !a.xp.every(([skill]) => SKILLS.includes(skill)))
    throw new ReplayError('This attempt cannot be stored in a replay link')
  w.u32(a.seed); w.uv(a.wave); w.sv(a.tile[0]); w.sv(a.tile[1])
  w.u8(a.xp.length)
  for (const [skill,tenths] of a.xp) { w.u8(SKILLS.indexOf(skill)); w.uv(tenths) }
  for (const id of a.gear) w.uv(id)
  w.uv(a.floor.length)
  for (const [id,x,y] of a.floor) { w.uv(id); w.sv(x); w.sv(y) }
  w.uv(a.potions); w.u8(a.state.length)
  for (const v of a.state) w.sv(v)
  w.uv(replay.ticks); w.u32(replay.check); w.uv(replay.view[0]); w.uv(replay.view[1])
  writeCamera(w,replay)
  let last = 0
  for (const [tick,message] of replay.events) {
    let write: ((w:Writer) => void) | false = false, op = 0
    for (; op < OPS.length && !(write = OPS[op][0](message)); op++);
    if (!write) throw new ReplayError('This replay contains an action that replay links cannot store yet')
    const delta = tick - last
    last = tick
    w.u8(op<<3 | Math.min(delta,7))
    if (delta >= 7) w.uv(delta-7)
    write(w)
  }
  return Uint8Array.from(w.bytes)
}

export function decodeBody(buf:Uint8Array):Replay {
  const r = new Reader(buf)
  const format = r.u8()
  if (format !== 2 && format !== FORMAT) throw new ReplayError(format > FORMAT ? 'This replay needs a newer trainer version' : 'This replay link is damaged')
  const trainer = r.u8(), sim = r.u32(), seed = r.u32(), wave = r.uv()
  const tile:[number,number] = [r.sv(), r.sv()]
  const xp = Array.from({length:r.u8()}, () => [named(SKILLS,r.u8()), r.uv()] as [string,number])
  const gear = Array.from({length:GEAR}, () => r.uv())
  const floorCount = r.uv()
  if (floorCount > 1000) throw new ReplayError('The replay link is damaged')
  const floor = Array.from({length:floorCount}, () => [r.uv(), r.sv(), r.sv()] as [number,number,number])
  const potions = r.uv(), state = Array.from({length:r.u8()}, () => r.sv())
  const attempt:Attempt = {seed, wave, tile, xp, gear, floor, potions, state}
  const ticks = r.uv(), check = r.u32(), view:[number,number] = [r.uv(), r.uv()]
  if (wave < 1 || wave > 255 || ticks > MAX_TICKS || view[0] > view[1] || view[1] > ticks) throw new ReplayError('The replay link is damaged')
  const camera = format === 2 ? undefined : readCamera(r,view)
  const events:[number,any][] = []
  let t = 0
  while (!r.done) {
    const b = r.u8(), op = OPS[b >> 3]
    if (!op || events.length >= MAX_ACTIONS) throw new ReplayError('The replay link is damaged')
    t += (b & 7) === 7 ? 7 + r.uv() : b & 7
    if (t > ticks) throw new ReplayError('The replay link is damaged')
    events.push([t, op[1](r)])
  }
  return {trainer, sim, attempt, ticks, check, view, events, ...camera && {camera}}
}

const b64 = (bytes:Uint8Array) => {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
}
async function pipe(bytes:Uint8Array, stream:CompressionStream|DecompressionStream, limit:number) {
  const writer = stream.writable.getWriter()
  writer.write(bytes).catch(() => {})
  writer.close().catch(() => {})
  const reader = stream.readable.getReader(), chunks:Uint8Array[] = []
  let size = 0
  for (;;) {
    const {done, value} = await reader.read()
    if (done) break
    if ((size += value.length) > limit) { reader.cancel().catch(() => {}); throw new ReplayError('The replay link is damaged') }
    chunks.push(value)
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const c of chunks) { out.set(c, at); at += c.length }
  return out
}

export async function encodeReplay(replay:Replay):Promise<string> {
  return b64(await pipe(encodeBody(replay), new CompressionStream('deflate-raw'), Infinity))
}

export async function decodeReplay(text:string):Promise<Replay> {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) throw new ReplayError('The replay link is damaged')
  let body
  try {
    const bytes = Uint8Array.from(atob(text.replace(/-/g,'+').replace(/_/g,'/')), c => c.charCodeAt(0))
    body = await pipe(bytes, new DecompressionStream('deflate-raw'), MAX_BYTES)
  }
  catch (e) { throw e instanceof ReplayError ? e : new ReplayError('The replay link is damaged') }
  return decodeBody(body)
}
