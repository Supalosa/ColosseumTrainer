import {arceuus} from './arceuus'
import {timers,RangingPotion,TimedPotion} from './effects'
import {sound} from '../headless'
import { Potion } from '../../../../osrs-sdk/src/sdk/gear/Potion'
import { SeekingDragonArrows } from '../../../../osrs-sdk/src/content/equipment/SeekingDragonArrows'
import { NecklaceOfRupture } from '../../../../osrs-sdk/src/content/equipment/NecklaceOfRupture'
import { VenatorBow } from '../../../../osrs-sdk/src/content/weapons/VenatorBow'
import type { Player } from '../../../../osrs-sdk/src/sdk/Player'
import { Obligator } from './obligator'
import { DinhsBulwark } from '../../../../osrs-sdk/src/content/weapons/DinhsBulwark'
import type { Item } from '../../../../osrs-sdk/src/sdk/Item'
import { parryClick } from './sol'
import { Equipment } from '../../../../osrs-sdk/src/sdk/Equipment'
import { Shark } from '../../../../osrs-sdk/src/content/items/Shark'
import { TorvaFullhelm } from '../../../../osrs-sdk/src/content/equipment/TorvaFullhelm'
import { InfernalCape } from '../../../../osrs-sdk/src/content/equipment/InfernalCape'
import { AmuletOfRancour } from '../../../../osrs-sdk/src/content/equipment/AmuletOfRancour'
import { OathplateChest } from '../../../../osrs-sdk/src/content/equipment/OathplateChest'
import { OathplateLegs } from '../../../../osrs-sdk/src/content/equipment/OathplateLegs'
import { FerociousGloves } from '../../../../osrs-sdk/src/content/equipment/FerociousGloves'
import { AvernicTreadsMax } from '../../../../osrs-sdk/src/content/equipment/AvernicTreadsMax'
import { UltorRing } from '../../../../osrs-sdk/src/content/equipment/UltorRing'
import { DragonArrows } from '../../../../osrs-sdk/src/content/equipment/DragonArrows'
import { DragonDefender } from '../../../../osrs-sdk/src/content/equipment/DragonDefender'
import { AmuletOfFury } from '../../../../osrs-sdk/src/content/equipment/AmuletOfFury'
import { ScytheOfVitur } from '../../../../osrs-sdk/src/content/weapons/ScytheOfVitur'
import { TwistedBow } from '../../../../osrs-sdk/src/content/weapons/TwistedBow'
import { BladeOfSaeldor } from '../../../../osrs-sdk/src/content/weapons/BladeOfSaeldor'
import { CACHE_ASSETS, SEMANTIC_POSE_MAP } from '../../../../osrs-sdk/src/assets/CacheAssets'
import { clientEffects, quiverAmmo, takeHitsplats } from './client-effects'
import { takeAnimation, hitsplats, targetIndex } from './combat'
import { container } from '../packets'

// Keep equipment and its bonuses on the same SDK player that runs movement
// and prayer drain. The first four inventory slots already contain sharks.
export function desktopLoadout(player:Player) {
  player.equipment = {
    helmet:new TorvaFullhelm(), cape:new InfernalCape(), necklace:new AmuletOfRancour(),
    weapon:new ScytheOfVitur(), chest:new OathplateChest(), legs:new OathplateLegs(),
    gloves:new FerociousGloves(), feet:new AvernicTreadsMax(), ring:new UltorRing(), ammo:new DragonArrows()
  }
  player.inventory.splice(4,4,new TwistedBow(),new DragonDefender(),new AmuletOfFury(),new BladeOfSaeldor())
  player.inventory[27] = new Obligator()
  player.equipmentChanged()
}

export function itemId(item:Item|null|undefined):number {
  if (!item) return 0
  if (item instanceof Shark) return 385 // SDK food has no cacheItemId.
  const id = item.cacheItemId
  if (typeof id !== 'number') throw Error('Missing local item ID')
  // The trainer uses fallback IDs for its older cache. This store has
  // the real items, charged bow and the lower-dose potion variants.
  if (item instanceof SeekingDragonArrows) return 33595
  if (item instanceof NecklaceOfRupture) return 33639
  if (item instanceof VenatorBow) return 27610
  if (item instanceof UltorRing) return 28307 // SDK ID 25485 is the beta item.
  if (item instanceof RangingPotion && item.doses<4) return 175-item.doses*2 // 169, 171 and 173.
  if (item instanceof Potion) return id + (4-item.doses)*(id===22461 || item instanceof TimedPotion ? 3 : 2)
  return id
}

// Appearance-only slots 6, 8 and 11 have no item container entry.
const slots = ['helmet','cape','necklace','weapon','chest','offhand',null,
  'legs',null,'gloves','feet',null,'ring','ammo'] as const
const QUIVER = 14 // The quiver's ammunition, which follows the container's slots.
export const equipmentSlot = (name:string) => slots.findIndex(slot => slot === name)

// Cache 2807 includes the Zeal effect from the recorded run.
const prayerSounds:Record<number,number> = {
  16:2678,21:2675,22:2677,23:2676,25:2680,33:2685,35:12645,36:2670
}

// One record per item on the floor: cache ID, then world X and Y.
export function groundItems(player:Player):number[] {
  const records:number[] = []
  for (const [x,column] of Object.entries(player.region.groundItems))
    for (const [y,items] of Object.entries(column))
      for (const item of items) records.push(itemId(item),1798+Number(x),3132-Number(y))
  return records
}

type Action = {
  spell?:number, quick?:boolean, prayers?:number, special?:boolean, run?:boolean, prayer?:number,
  eat?:number, equip?:number, unequip?:number, item?:number,
  drag?:number, to?:number, other?:number, drop?:number, take?:[number,number]
}
export function desktopAction(player:Player, data:Action) {
  const weapon = player.equipment.weapon
  if (Number.isInteger(data.spell)) arceuus(player).request(data.spell)
  else if (data.quick === true && player.currentStats.prayer > 0) {
    const state = timers(player)
    state.quick = !state.quick
    const chosen = prayers.filter((_,bit) => (data.prayers ?? QUICK_PRAYERS) >> bit & 1)
    for (const prayer of player.prayerController.prayers) {
      if (!state.quick) prayer.deactivate()
      else if (chosen.some(([,name]) => name === prayer.name)) prayer.activate(player)
    }
    if (!state.quick) sound(2663)
    else for (const [child] of chosen) if (prayerSounds[child]) sound(prayerSounds[child])
  } else if (data.special === true && weapon?.hasSpecialAttack()) {
    player.useSpecialAttack = !player.useSpecialAttack
  } else if (data.run === true) {
    player.running = !player.running && player.currentStats.run > 0
  } else if (Number.isInteger(data.prayer)) {
    const name = prayers.find(([child]) => child === data.prayer)?.[1]
    const prayer = name && player.prayerController.findPrayerByName(name)
    if (prayer && player.currentStats.prayer > 0 && prayer.disabledTicks === 0 && player.stats.prayer >= prayer.levelRequirement()) {
      prayer.toggle(player)
      timers(player).quick = false
      if (!prayer.nextActiveState) sound(2663)
      else if (prayerSounds[data.prayer]) sound(prayerSounds[data.prayer])
    }
  } else if (Number.isInteger(data.drag)) {
    const from = data.drag, to = data.to
    if (!Number.isInteger(to) || from < 0 || from >= 28 || to < 0 || to >= 28 || from === to) return
    // Reject stale drags after a switch, drink or another queued swap.
    if (player.inventory[from] && itemId(player.inventory[from]) === data.item &&
        itemId(player.inventory[to]) === data.other) player.swapItemPositions(from,to)
  } else if (Number.isInteger(data.eat)) {
    const food = player.inventory[data.eat]
    if (food instanceof Shark || (food instanceof Potion && itemId(food) === data.item))
      food.inventoryLeftClick(player)
  } else if (Number.isInteger(data.equip)) {
    const gear = player.inventory[data.equip]
    // A second click in the same tick may refer to an already swapped item.
    if (gear instanceof Equipment && itemId(gear) === data.item) gear.inventoryLeftClick(player)
  } else if (Number.isInteger(data.unequip)) {
    const slot = data.unequip === QUIVER ? 'quiverAmmo' : slots[data.unequip]
    const gear = slot && player.equipment[slot]
    if (gear && itemId(gear) === data.item && !parryClick(gear.type)) gear.unequip(player)
  } else if (Number.isInteger(data.drop)) {
    if (player.inventory[data.drop] && itemId(player.inventory[data.drop]) === data.item) player.dropItem(data.drop)
  } else if (Array.isArray(data.take)) {
    // Walk to the item and take it on arrival, as in Player.takeSeekingItem.
    const [x,y] = data.take.map(value => value+24)
    const item = player.region.groundItemsAtLocation(x,y).find(item => itemId(item) === data.item)
    if (item) player.setSeekingItem(item)
  }
  if (player.equipment.weapon !== weapon) {
    player.useSpecialAttack = false
    // Traced: the bulwark glows once as it is equipped.
    if (player.equipment.weapon instanceof DinhsBulwark) clientEffects.playerGraphic(CACHE_ASSETS.spotAnims.dinhsBulwarkGlow.id,0,0,0)
  }
}

const animation = CACHE_ASSETS.playerAnimations
const short = (value:number) => [value >> 8, value & 255]

const smart = (value:number) => value < 128 ? [value] : short(32768+value)

// Most helmets cover the head and beard. By their cache definitions, these leave them showing.
const SHOWS_HEAD = [2581,29028] // Robin hood hat and Blood Moon helm.
const SHOWS_BEARD = [...SHOWS_HEAD,10390,24271] // Saradomin coif and Neitiznot faceguard.

function appearance(overhead:number, equipment:number[],player:Player) {
  // When armour comes off, send the default male identity kits instead
  // of leaving an invisible head, torso, arms, legs, hands or feet.
  const kit = [null,null,null,null,18,null,equipment[4] ? null : 26,
    36,equipment[0] && !SHOWS_HEAD.includes(equipment[0]) ? null : 0,33,42,
    equipment[0] && !SHOWS_BEARD.includes(equipment[0]) ? null : 10]
  const gear = equipment.slice(0,12).flatMap((item,i) =>
    item ? short(2048+item) : kit[i] === null ? [0] : short(256+kit[i]))
  const weapon = player.equipment.weapon
  // A weapon gives a semantic pose or, for a pose of its own, the cache sequence.
  const pose = (index:number|undefined, fallback:number) => SEMANTIC_POSE_MAP[index as keyof typeof SEMANTIC_POSE_MAP]?.id ?? index ?? fallback
  const sequences = weapon instanceof Obligator ? Obligator.poses : [pose(weapon?.idleAnimationId,animation.idle.id),weapon?.turnAnimationId ?? 823,
    pose(weapon?.walkAnimationId,animation.walk.id),pose(weapon?.walkBackAnimationId,animation.walkBack.id),
    pose(weapon?.strafeLeftAnimationId,animation.strafeLeft.id),pose(weapon?.strafeRightAnimationId,animation.strafeRight.id),
    pose(weapon?.runAnimationId,animation.run.id)]
  return [
    0, -1, overhead, // Male, no skull, current overhead prayer icon.
    ...gear, ...new Array(12).fill(0), // Equipment, then cosmetic overrides.
    0, 0, 0, 0, 0, ...sequences.flatMap(short),
    ...new TextEncoder().encode('Trainer'), 0, 126, 0, 0, 0, // Name, combat, skill, visible.
    0, 0, 0, 0, 0, 0 // No recolours, three empty action strings, default style.
  ]
}

function initialState() {
  const data:number[] = []
  for (let skill=0; skill<24; skill++) {
    if (skill===3 || skill===5) continue // HP and prayer already follow the SDK.
    const xp = 13034431
    data.push(xp, xp >> 8, xp >> 16, xp >> 24, 128+99, -skill, -99)
  }
  return data
}

// Index is the active-prayer bit in varp 83. Each entry maps the fixed
// prayer book's component (group 541) to the corresponding SDK prayer.
const prayers = [
  [9,'Thick Skin'], [10,'Burst of Strength'], [11,'Clarity of Thought'],
  [12,'Rock Skin'], [13,'Superhuman Strength'], [14,'Improved Reflexes'],
  [15,'Rapid Restore'], [16,'Rapid Heal'], [17,'Protect Item'],
  [18,'Steel Skin'], [19,'Ultimate Strength'], [20,'Incredible Reflexes'],
  [21,'Protect from Magic'], [22,'Protect from Range'], [23,'Protect from Melee'],
  [24,'Retribution'], [25,'Redemption'], [26,'Smite'],
  [27,'Sharp Eye'], [30,'Mystic Will'], [28,'Hawk Eye'], [31,'Mystic Lore'],
  [29,'Eagle Eye'], [32,'Mystic Might'], [33,'Rigour'], [34,'Chivalry'],
  [35,'Zeal'], [36,'Augury'], [37,'Preserve']
] as const

// Quick-prayers when the client sends no selection: Protect from Range and Zeal.
const QUICK_PRAYERS = 1 << 13 | 1 << 26

export const prayerComponent = (prayer:string) => prayers.find(([,name]) => name === prayer)?.[0] ?? 0

let previousOverhead:number|undefined
let previousTarget = -1
let previousEquipment:number[] = []
let previousQuiver = 0
/** Send appearance and target again on the next frame, as after login. */
export function resetAppearance() {
  previousOverhead = undefined
  previousTarget = -1
  previousEquipment = []
  previousQuiver = 0
}
export function desktopTick(body:Uint8Array, player:Player, ate:boolean, reset=false):Uint8Array {
  let flags = 0
  for (const prayer of player.prayerController.activePrayers()) {
    const bit = prayers.findIndex(([,name]) => name === prayer.name)
    if (bit >= 0) flags |= 1 << bit
  }
  if (!flags) timers(player).quick = false
  // Slot 26 remains in the quick-prayer selection, but only Piety uses
  // varp 83 bit 26. Zeal is sent in the effects trailer for varbit 16577.
  flags &= ~(1 << 26)
  body.set([flags >> 16, flags >> 24, flags, flags >> 8], 16)
  const overhead = [14,13,12,15,17,16].findIndex(bit => flags & 1 << bit)
  const equipment = slots.map(slot => slot ? itemId(player.equipment[slot]) : 0)
  // The client reads the opening frame before it can take effects, so the next one sends this.
  const quiver = itemId(player.equipment.quiverAmmo)
  if ((previousOverhead !== undefined || reset) && (quiver !== previousQuiver || reset && quiver))
    quiverAmmo(previousQuiver = quiver)
  // Two cardinal steps around a blocked corner have a one-tile diagonal
  // displacement. Run traversal makes the client route via the open tile.
  const movedTwo = !reset && player.visualPath.length === 2
  player.visualPath.length = 0
  let mask = 0
  const blocks:number[] = []
  if (overhead !== previousOverhead || equipment.some((item,i) => item !== previousEquipment[i])) {
    const model = appearance(overhead,equipment,player)
    mask |= 1
    blocks.push(model.length, ...model.reverse().map(value => value+128))
  }
  // An extra hitsplat, such as a Doom stack, comes before the damage.
  const splats = [...takeHitsplats(),...hitsplats(player)]
  if (splats.length || reset) {
    mask |= 0x20000
    blocks.push(127,0,0,0,Math.min(30,Math.ceil(player.currentStats.hitpoint*30/player.stats.hitpoint)))
  }
  if (splats.length) {
    mask |= 0x10000
    blocks.push(128-splats.length)
    for (const [type,value] of splats) blocks.push(type, ...smart(value),0,4)
  }
  if (movedTwo) {
    mask |= 0x1000
    blocks.push(128+2)
  }
  const target = targetIndex(player)
  if (reset || target !== previousTarget) {
    mask |= 128
    blocks.push(...(target === -1 ? [24] : [0,1,...short(target),0]))
    previousTarget = target
  }
  const pose = takeAnimation(player)
  const cast = arceuus(player).sequence
  const sequence = cast>=0 ? cast : ate ? animation.eat.id
    // Some weapons name a cache sequence instead of a semantic pose.
    : SEMANTIC_POSE_MAP[pose as keyof typeof SEMANTIC_POSE_MAP]?.id ?? pose
  if (sequence >= 0 || reset) {
    mask |= 32
    // The claw special starts with its first sound. The delay is negated on the wire.
    blocks.push(...short(sequence), sequence === animation.dragonClawsAttack.id ? -10 : 0)
  }
  if (mask) {
    body[112] = body[112] === 0 ? 0xc0 : body[112] | 0x40
    if (mask > 0xffff) {
      mask |= 0x400
      blocks.unshift(mask >> 16)
    }
    if (mask > 0xff) {
      mask |= 2
      blocks.unshift(mask >> 8)
    }
    blocks.unshift(mask)
  }
  const extra = previousOverhead === undefined && !reset ? initialState() : []
  previousOverhead = overhead
  previousEquipment = equipment
  // The final 58 bytes of each tick are these three packet bodies, sent
  // whether or not they changed.
  return Uint8Array.from([...body, ...blocks, ...extra,
    ...short(player.currentStats.run), ...container(94,equipment),
    173+128,0,0,0,Number(player.running),0]) // VARP_LARGE 173, LE-add key + ME value.
}
