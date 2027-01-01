// Replay link format 1: deflate-raw of the body below, as base64url.
//
//   u8 format (1)            u8 trainer (1 = Colosseum)
//   u32 SIM_VERSION
//   u8 settings length, then the trainer's settings (Colosseum: solarFlare,
//     then the setup's active potions as bits)
//   the attempt: u32 seed, u8 wave | south<<4 | aggressive<<5 | reset<<6,
//     the last tile sent (2 signed varints), session XP (u8 count, then name and tenths),
//     39 gear IDs (11 worn, 28 carried) and the floor (varint count, then ID and tile)
//   varint ticks             u32 frame hash from the attempt's start through those ticks
//   varint view start        varint view end     (the ticks a viewer is shown)
//   actions: u8 opcode<<3 | tick delta (7 = a varint of delta-7 follows), then its fields
//
// Every message the worker handled is stored exactly. A message no opcode
// matches cannot be shared, so links never carry arbitrary JSON.
export const FORMAT = 1
export const COLOSSEUM = 1
const MAX_TICKS = 100_000, MAX_ACTIONS = 100_000, MAX_BYTES = 1 << 20

/** Where an attempt begins: what the worker builds from setup, then resets and reseeds. */
export type Attempt = {
  seed:number, wave:number, south:boolean, aggressive:boolean, reset:boolean,
  tile:[number,number], xp:[string,number][], gear:number[], floor:[number,number,number][], potions:number
}
export type Replay = {
  sim:number, solarFlare:number, attempt:Attempt,
  ticks:number, check:number, view:[number,number], events:[number,any][]
}
const GEAR = 39
export class ReplayError extends Error {}

const NPC_TYPES = ['serpent-shaman','javelin-colossus','jaguar-warrior','manticore','minotaur','shockwave-colossus']
const REINFORCEMENTS = ['none','jaguar','shaman-jaguar','minotaur','minotaur-shaman']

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
]

// The worker reads south===true, aggressive!==false and a truthy setup, and
// clients always send all three, so one byte holds a whole Start.
function writeWave(m:any) {
  if (!only(m,'wave','south','aggressive','setup','preconstructed') || !int(m.wave) || m.wave > 15) return false
  if (![m.south,m.aggressive,m.setup].every(v => typeof v === 'boolean')) return false
  const p = m.preconstructed
  if (p !== undefined && !preconstructedOk(p)) return false
  return (w:Writer) => {
    w.u8(m.wave | +m.south<<4 | +m.aggressive<<5 | +m.setup<<6 | +(p !== undefined)<<7)
    if (p === undefined) return
    w.u8(p.npcs.length | +p.countdown<<6 | +(p.player !== null)<<7)
    w.u8(p.reinforcements === undefined ? 0 : 1+REINFORCEMENTS.indexOf(p.reinforcements))
    if (p.player) { w.u8(p.player.x); w.u8(p.player.y) }
    for (const n of p.npcs) {
      w.u8(NPC_TYPES.indexOf(n.type) | +(n.attackPattern !== null)<<3); w.u8(n.x); w.u8(n.y)
      if (n.attackPattern !== null) w.str(n.attackPattern)
    }
  }
}
function preconstructedOk(p:any) {
  return only(p,'npcs','player','countdown','reinforcements') && Array.isArray(p.npcs) && p.npcs.length > 0 && p.npcs.length < 64 &&
    typeof p.countdown === 'boolean' && (p.reinforcements === undefined || REINFORCEMENTS.includes(p.reinforcements)) &&
    (p.player === null || (only(p.player,'x','y') && byte(p.player.x) && byte(p.player.y))) &&
    p.npcs.every((n:any) => only(n,'type','x','y','attackPattern') && NPC_TYPES.includes(n.type) && byte(n.x) && byte(n.y) &&
      (n.attackPattern === null || typeof n.attackPattern === 'string'))
}
function readWave(r:Reader) {
  const b = r.u8()
  const m:any = {wave:b & 15, south:!!(b & 16), aggressive:!!(b & 32), setup:!!(b & 64)}
  if (!(b & 128)) return m
  const h = r.u8(), rf = r.u8()
  const p:any = {npcs:[], player:null, countdown:!!(h & 64)}
  if (h & 128) p.player = {x:r.u8(), y:r.u8()}
  for (let i = 0; i < (h & 63); i++) {
    const t = r.u8()
    if ((t & 7) >= NPC_TYPES.length) throw new ReplayError('The replay link names an unknown NPC')
    p.npcs.push({type:NPC_TYPES[t & 7], x:r.u8(), y:r.u8(), attackPattern:t & 8 ? r.str() : null})
  }
  if (rf) {
    if (rf > REINFORCEMENTS.length) throw new ReplayError('The replay link is damaged')
    p.reinforcements = REINFORCEMENTS[rf-1]
  }
  m.preconstructed = p
  return m
}

export function encodeBody(replay:Replay):Uint8Array {
  const w = new Writer()
  w.u8(FORMAT); w.u8(COLOSSEUM); w.u32(replay.sim)
  w.u8(2); w.u8(replay.solarFlare); w.u8(replay.attempt.potions)
  const a = replay.attempt
  if (a.gear.length !== GEAR || a.xp.length > 255 || ![a.wave, ...a.gear].every(int) || a.wave > 15)
    throw new ReplayError('This attempt cannot be stored in a replay link')
  w.u32(a.seed); w.u8(a.wave | +a.south<<4 | +a.aggressive<<5 | +a.reset<<6)
  w.sv(a.tile[0]); w.sv(a.tile[1])
  w.u8(a.xp.length)
  for (const [skill,tenths] of a.xp) { w.str(skill); w.uv(tenths) }
  for (const id of a.gear) w.uv(id)
  w.uv(a.floor.length)
  for (const [id,x,y] of a.floor) { w.uv(id); w.sv(x); w.sv(y) }
  w.uv(replay.ticks); w.u32(replay.check); w.uv(replay.view[0]); w.uv(replay.view[1])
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
  if (format !== FORMAT) throw new ReplayError(format > FORMAT ? 'This replay needs a newer trainer version' : 'This replay link is damaged')
  if (r.u8() !== COLOSSEUM) throw new ReplayError('This replay is for another trainer')
  const sim = r.u32()
  const settings = r.u8()
  if (settings < 1) throw new ReplayError('The replay link is damaged')
  const solarFlare = r.u8()
  const potions = settings > 1 ? r.u8() : 0
  for (let i = 2; i < settings; i++) r.u8() // settings a later version added
  const seed = r.u32(), flags = r.u8()
  const tile:[number,number] = [r.sv(), r.sv()]
  const xp:[string,number][] = Array.from({length:r.u8()}, () => [r.str(), r.uv()])
  const gear = Array.from({length:GEAR}, () => r.uv())
  const floorCount = r.uv()
  if (floorCount > 1000) throw new ReplayError('The replay link is damaged')
  const floor = Array.from({length:floorCount}, () => [r.uv(), r.sv(), r.sv()] as [number,number,number])
  const attempt:Attempt = {seed, wave:flags & 15, south:!!(flags & 16), aggressive:!!(flags & 32), reset:!!(flags & 64), tile, xp, gear, floor, potions}
  const ticks = r.uv(), check = r.u32(), view:[number,number] = [r.uv(), r.uv()]
  if (attempt.wave < 1 || attempt.wave > 12 || solarFlare > 3 || ticks > MAX_TICKS || view[0] > view[1] || view[1] > ticks)
    throw new ReplayError('The replay link is damaged')
  const events:[number,any][] = []
  let t = 0
  while (!r.done) {
    const b = r.u8(), op = OPS[b >> 3]
    if (!op || events.length >= MAX_ACTIONS) throw new ReplayError('The replay link is damaged')
    t += (b & 7) === 7 ? 7 + r.uv() : b & 7
    if (t > ticks) throw new ReplayError('The replay link is damaged')
    events.push([t, op[1](r)])
  }
  return {sim, solarFlare, attempt, ticks, check, view, events}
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
  const binary = atob(text.replace(/-/g,'+').replace(/_/g,'/'))
  const bytes = Uint8Array.from(binary, c => c.charCodeAt(0))
  let body
  try { body = await pipe(bytes, new DecompressionStream('deflate-raw'), MAX_BYTES) }
  catch (e) { throw e instanceof ReplayError ? e : new ReplayError('The replay link is damaged') }
  return decodeBody(body)
}
