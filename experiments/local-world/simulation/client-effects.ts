import type {ClientEffects} from '../../../src/content/colosseum/js/ClientEffects'

// Effects since the last frame. Each starts with its kind, in the order below.
const data:number[] = []
const splats:[number,number][] = []
const words = (...values:number[]) => { for (const value of values) data.push(value>>>8 & 255,value & 255) }
const tile = ({x,y}:{x:number,y:number}) => [1798+x,3132-y]

export const clientEffects:ClientEffects = {
  varbit(id,value) { data.push(0); words(id,value) },
  message(text) {
    const bytes = Array.from(new TextEncoder().encode(text))
    data.push(1)
    words(bytes.length)
    data.push(...bytes)
  },
  playerGraphic(id,slot,height,delay) { data.push(2); words(id,slot,height,delay) },
  tileGraphic(id,at,height,delay) { data.push(3); words(id,...tile(at),height,delay) },
  areaSound(id,at,radius,delay) { data.push(4); words(id,...tile(at),radius,delay) },
  location(id,at,rotation) { data.push(5); words(id,...tile(at),rotation) },
  varp(id,value) { data.push(6); words(id,value>>>16,value) },
  entrance(ticks) { data.push(7); words(ticks) },
  clearSolPools() { data.push(8) },
  // The player update carries these with the damage.
  hitsplat(type,value) { splats.push([type,value]) }
}

// The records above that change the world for good, so that a viewer can join at any frame. The last one of each counts.
const LASTING = {0:5,5:9,6:7} as Record<number,number>
const lasting = new Map<string,number[]>()
/** Forget them, for a world built anew. */
export function clearLasting() { lasting.clear() }
/** Forget the locations, which a client clears itself before each wave. */
export function clearLocations() { for (const key of [...lasting.keys()]) if (key.startsWith('5,')) lasting.delete(key) }
function keep(block:number[]) {
  for (let i=0; i<block.length;) {
    const kind = block[i]
    const length = kind === 1 ? 3+(block[i+1]<<8 | block[i+2]) : LASTING[kind] ?? {2:9,3:11,4:11,7:3,8:1,11:3}[kind]!
    const record = block.slice(i,i+length)
    // A varbit or varp is known by its ID, and a location by its tile.
    if (kind in LASTING) lasting.set([kind,...kind === 5 ? record.slice(3,7) : record.slice(1,3)].join(),record)
    i += length
  }
}
/**
 * Begin the next frame's effects by telling a client to forget all it showed and where the player stands, as it may have
 * skipped the frames that led here. Then everything it must know. Pools have their age in ticks.
 */
export function joinEffects(at:{x:number,y:number},pools:{location:{x:number,y:number},age:number}[] = []) {
  data.push(9)
  words(...tile(at))
  data.push(...[...lasting.values()].flat())
  for (const {location,age} of pools) { data.push(10); words(...tile(location),age) }
}

/** Show the item in the quiver's slot, or 0 for none. A teleport empties the slot on the client, so this follows one. */
export function quiverAmmo(id:number) { data.push(11); words(id) }

export const takeHitsplats = () => splats.splice(0)

/** The block for this frame, ending in its length, or nothing. */
export function effectsBlock() {
  if (!data.length) return []
  const block = data.splice(0)
  if (block[0] !== 9) keep(block)
  return [...block,block.length>>>8,block.length & 255]
}
