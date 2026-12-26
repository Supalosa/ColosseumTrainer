export const InputController = {controller:{onWorldTick(){}}}
export const ControlPanelController = {controller:{onWorldTick(){}}}
export const XpDropController = {controller:{tick(){},registerXpDrop(){}}}
export const Viewport = {viewport:{tick(){},components:{push(){}}}}
export const Trainer = {} as {player:import("../../../osrs-sdk/src/sdk/Player").Player}
export const ImageLoader = {createImage(){return null}}
export const sounds:number[] = []
export function sound(id:number,delay=0) { sounds.push(id,delay) }
// The claws SDK schedules four sounds with browser timers. Queue them
// immediately with their native cycle delays, including in the Node VM.
let delayCycles = 0
export function scheduleSound(callback:()=>void,ms:number) {
  delayCycles = Math.round(ms/20)
  try { callback() } finally { delayCycles = 0 }
}
export class Sound {
  constructor(readonly src:string,readonly volume=1,readonly delayMs=0) {}
  play() { SoundCache.play(this) }
}
export const SoundCache = {
  preload(){},
  play(effect:Sound) {
    if (typeof effect?.src === 'string' && effect.src.startsWith('cache-sound:'))
      sound(Number(effect.src.slice(12)),delayCycles + Math.round((effect.delayMs || 0)/20))
  }
}
export class EmptyModel {}
export class CacheRenderModel {}
export class GLTFModel {}
export class Button {}
export const Assets = {getAssetUrl(){return null}}
export const MapController = {}
export class TileMarkerModel {}
export class BasicModel {}
export class CanvasSpriteModel {}
export class CacheRenderInstancedModel {}
export class ColosseumScene {}
export class LaserOrbModel {}
export class SandPoolModel {}
export class SolarFlareModel {}
