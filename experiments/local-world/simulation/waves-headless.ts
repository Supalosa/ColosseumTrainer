// Worker-facing subset of osrs-sdk used by WavesRegion and its NPCs.
import { Region } from '../../../../osrs-sdk/src/sdk/Region'
export { Player } from '../../../../osrs-sdk/src/sdk/Player'
export { Settings } from '../../../../osrs-sdk/src/sdk/Settings'
import { SettingsStore, type SettingsStoreOptions } from '../../../../osrs-sdk/src/sdk/SettingsStore'
export { createJsonSettingsStorage } from '../../../../osrs-sdk/src/sdk/SettingsStore'

// Workers have no localStorage. Keep the trainer's selected settings in the tab.
export function createSettingsStore<T extends object>({defaults}:SettingsStoreOptions<T>) {
  return new SettingsStore<T>({defaults})
}
export { DelayedAction } from '../../../../osrs-sdk/src/sdk/DelayedAction'
export { Projectile } from '../../../../osrs-sdk/src/sdk/weapons/Projectile'
export { LineOfSight } from '../../../../osrs-sdk/src/sdk/LineOfSight'
export { AttackIndicators } from '../../../../osrs-sdk/src/sdk/Mob'
export { Weapon } from '../../../../osrs-sdk/src/sdk/gear/Weapon'
export { EquipmentTypes } from '../../../../osrs-sdk/src/sdk/Equipment'
export { CollisionType } from '../../../../osrs-sdk/src/sdk/Collision'
export { LineOfSightMask } from '../../../../osrs-sdk/src/sdk/LineOfSight'
export { InvisibleMovementBlocker } from '../../../../osrs-sdk/src/content/MovementBlocker'
export { Button, Trainer, CacheRenderInstancedModel, TileMarkerModel } from '../headless'
export { GraphicsObject, EquipmentControls } from './sol'
export { Mob } from '../../../../osrs-sdk/src/sdk/Mob'
export { Random } from '../../../../osrs-sdk/src/sdk/Random'
export { Collision } from '../../../../osrs-sdk/src/sdk/Collision'
export { Pathing } from '../../../../osrs-sdk/src/sdk/Pathing'
export { Entity } from '../../../../osrs-sdk/src/sdk/Entity'
export { MagicWeapon } from '../../../../osrs-sdk/src/sdk/weapons/MagicWeapon'
export { MeleeWeapon } from '../../../../osrs-sdk/src/sdk/weapons/MeleeWeapon'
export { RangedWeapon } from '../../../../osrs-sdk/src/sdk/weapons/RangedWeapon'
export { CacheRenderReferences } from '../../../../osrs-sdk/src/sdk/rendering/CacheRenderReference'
export { cacheSound } from '../../../../osrs-sdk/src/sdk/audio/CacheSoundEffects'
export * from '../../../../osrs-sdk/src/sdk/Tutorial'
export { TileMarker } from '../../../../osrs-sdk/src/content/TileMarker'
export { Manticore, ManticoreAnimations } from '../../../../osrs-sdk/src/content/mobs/Manticore'
export { CACHE_ASSETS } from '../../../../osrs-sdk/src/assets/CacheAssets'
export { CacheRenderModel, CanvasSpriteModel, Sound, SoundCache, Viewport } from '../headless'

// WavesRegion supplies its own collision, spawn and tick logic. Only the
// dimensions are inherited from the Sol boss region in a headless session.
export abstract class ColosseumRegion extends Region {
  get width() { return 51 }
  get height() { return 57 }
}
