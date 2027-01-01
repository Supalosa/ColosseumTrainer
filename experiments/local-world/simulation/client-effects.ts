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

export const takeHitsplats = () => splats.splice(0)

/** The block for this frame, ending in its length, or nothing. */
export function effectsBlock() {
  if (!data.length) return []
  const block = data.splice(0)
  return [...block,block.length>>>8,block.length & 255]
}
