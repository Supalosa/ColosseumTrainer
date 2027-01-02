import {DragonArrows} from '../../../../osrs-sdk/src/content/equipment/DragonArrows'
import {NecklaceOfAnguish} from '../../../../osrs-sdk/src/content/equipment/NecklaceOfAnguish'
import {LoadoutRegistry} from '../../../../osrs-sdk/src/content/LoadoutRegistry'
import {Shark} from '../../../../osrs-sdk/src/content/items/Shark'
import {Equipment,EQUIPMENT_TYPE_TO_SLOT} from '../../../../osrs-sdk/src/sdk/Equipment'
import {Potion} from '../../../../osrs-sdk/src/sdk/gear/Potion'
import {Weapon} from '../../../../osrs-sdk/src/sdk/gear/Weapon'
import type {Player} from '../../../../osrs-sdk/src/sdk/Player'
import type {Item} from '../../../../osrs-sdk/src/sdk/Item'
import type {UnitEquipment} from '../../../../osrs-sdk/src/sdk/Unit'
import {itemId} from './worker'
import {RangingPotion,TimedPotion,timers} from './effects'
import {Obligator} from './obligator'
import {bankPlace} from './bank'

// Wire format: eleven equipped items in slot order followed by 28 inventory
// items, using cache IDs (zero means empty) for both directions. A quiver's
// ammunition, if it holds any, follows as one more.
export const slots = ['helmet','cape','necklace','weapon','chest','offhand','legs','gloves','feet','ring','ammo'] as const
const GEAR = slots.length+28
/** What a player has, in the wire format. */
export function gearIds({equipment,inventory}:{equipment:UnitEquipment,inventory:(Item|null)[]}) {
  const quiver = itemId(equipment.quiverAmmo)
  return [...slots.map(slot=>itemId(equipment[slot])),...inventory.map(itemId),...quiver ? [quiver] : []]
}
/** New items for a list in the wire format. */
export function gearItems(ids:number[]) {
  const fresh = ids.map(id=>createItem(id) ?? null)
  return {
    equipment:{...Object.fromEntries(slots.map((slot,i)=>[slot,fresh[i]])),quiverAmmo:fresh[GEAR] ?? null} as UnitEquipment,
    inventory:fresh.slice(slots.length,GEAR)
  }
}
const partial = new Map<number,{name:string,create:()=>Potion}>()
const items = new Map<number,{name:string,slot:number,twoHanded:boolean,create:()=>Item}>()
function register(item:Item,create:()=>Item,name:string=item.itemName ?? item.constructor.name.replace(/([a-z])([A-Z])/g,"$1 $2")) {
  const slot = item instanceof Equipment ? slots.findIndex(slot=>slot===EQUIPMENT_TYPE_TO_SLOT[item.type]) : -1
  items.set(itemId(item),{name,slot,twoHanded:item instanceof Weapon && item.isTwoHander,create})
  // Partial doses can be saved and restored, but spawn only full potions.
  if (item instanceof Potion) for (let doses=1;doses<4;doses++) {
    const make = ()=>{
      const potion=create() as Potion
      potion.doses=doses
      return potion
    }
    partial.set(itemId(make()),{name:`${name} (${doses})`,create:make})
  }
}
for (const item of LoadoutRegistry.values()) {
  if (!(item instanceof Equipment || item instanceof Potion)) continue
  const Type = item.constructor as new ()=>Item
  register(item,()=>new Type())
}
// The registry holds one item per SDK ID, and newer items borrow the IDs of these.
register(new DragonArrows(),()=>new DragonArrows())
register(new NecklaceOfAnguish(),()=>new NecklaceOfAnguish())
register(new Shark(),()=>new Shark())
register(new Obligator(),()=>new Obligator(),'Obligator')
for (const kind of ['combat','ranged','surge'] as const) {
  const create = ()=>new TimedPotion(kind)
  register(create(),create,{combat:'Divine super combat potion',ranged:'Divine ranging potion',surge:'Surge potion'}[kind])
}
register(new RangingPotion(),()=>new RangingPotion(),'Ranging potion')

/** The potions a setup can start with active, by the ID of a full one. Append only: replays store their positions.
 * Boosts are the ones drinking gives. A divine potion's timer holds its boost, and its health cost is long healed. */
const POTIONS:{id:number,name:string,stats:('attack'|'strength'|'defence'|'range')[],timer?:'combat'|'ranged'}[] = [
  {id:12695,name:'Super combat',stats:['attack','strength','defence']},
  {id:2444,name:'Ranging',stats:['range']},
  {id:23685,name:'Divine super combat',stats:['attack','strength','defence'],timer:'combat'},
  {id:23733,name:'Divine ranging',stats:['range'],timer:'ranged'}
]
/** What a fresh player has until a setup says otherwise, and in every lesson. */
const USUAL = [12695,2444]
/** What the built-in setups, and ones saved without potions, start with. */
const DIVINE = [23685,23733]
let active = USUAL
/** The active potions as bits, for replays. */
export const potionBits = () => POTIONS.reduce((bits,{id},i)=>active.includes(id) ? bits | 1<<i : bits,0)
export function setPotions(bits:number) { active=POTIONS.filter((_,i)=>bits & 1<<i).map(({id})=>id) }

/** Bring the setup's potions to full strength, and leave anything else the player drank. */
export function topUp(player:Player,ids=active) {
  for (const {id,stats,timer} of POTIONS) {
    if (!ids.includes(id)) continue
    for (const stat of stats) {
      const level=player.stats[stat]
      const boost=stat==='range' ? Math.floor(level*.1)+4 : Math.floor(level*.15)+5
      player.currentStats[stat]=Math.max(player.currentStats[stat],level+boost)
    }
    if (timer) timers(player)[timer]=500
  }
}
function startPotions(player:Player,ids=active) {
  for (const stat of ['attack','strength','defence','range'] as const) player.currentStats[stat]=player.stats[stat]
  Object.assign(timers(player),{combat:0,ranged:0})
  topUp(player,ids)
}
/** A lesson scripts its own levels over the usual boosts. */
export const lessonPotions = (player:Player) => startPotions(player,USUAL)

/** The built-in setups. With ?setups a fresh player has the first one's items, and joining a fight partway through starts with midWave's. */
const PRESETS:{name:string,ids:number[],midWave?:true}[] = [
  {name:'Waves (Max Gear)',ids:[
    26382,21295,12002,27275,30753,0,30756,31106,31097,28307,33595,
    23995,22981,22325,34715, 29801,27610,12695,2444, 20997,26235,27235,27238, 33639,28951,28310,27241,
    13652,6685,6685,10925, 6685,6685,3024,10925, 23685,23733,30875,3024]},
  {name:'Max Melee',ids:[
    26382,21295,29801,22325,30753,0,30756,22981,31097,28307,33595,
    27275,31106,0,34715, 12002,27610,12695,2444, 20997,26235,27235,27238, 33639,28951,28310,27241,
    13652,6685,6685,10925, 6685,6685,3024,10925, 23685,23733,30875,3024]},
  {name:'Max Range',midWave:true,ids:[
    27235,28951,33639,20997,27238,0,27241,26235,31097,28310,33595,
    27275,31106,0,34715, 12002,27610,12695,2444, 22325,22981,26382,30753, 29801,21295,28307,30756,
    13652,6685,6685,10925, 6685,6685,3024,10925, 23685,23733,30875,3024]}
]

export function catalog() {
  return {
    // In bank order. slot is the index in slots, or -1 for an item that is only carried.
    items:Array.from(items,([id,{name,slot,twoHanded}])=>({id,name,slot,twoHanded})).sort((a,b)=>bankPlace(a.id)-bankPlace(b.id)),
    partial:Array.from(partial,([id,{name}])=>({id,name})),
    potions:POTIONS.map(({id,name})=>({id,name})),
    presets:PRESETS.map(preset=>({...preset,potions:DIVINE}))
  }
}

function validSetup(ids:unknown):ids is number[] {
  if (!Array.isArray(ids) || (ids.length!==GEAR && ids.length!==GEAR+1)) return false
  for (let i=0;i<ids.length;i++) {
    const slot=i===GEAR ? slots.indexOf('ammo') : i<slots.length ? i : -1
    if (ids[i]===0 || (slot<0 && partial.has(ids[i]))) continue
    const item=items.get(ids[i])
    if (!item || (slot>=0 && item.slot!==slot)) return false
  }
  return !(items.get(ids[3])?.twoHanded && ids[5])
}

/** A new item for a wire ID, null for an empty slot, or undefined for an ID nothing here creates. */
export function createItem(id:number):Item|null|undefined {
  if (id === 0) return null
  return items.get(id)?.create() ?? partial.get(id)?.create()
}

// A client asks for setups with ?setups, or by sending one. Until then the player keeps the trainer's own gear.
let saved:number[]|undefined = new URLSearchParams(self.location?.search).has('setups') ? PRESETS[0].ids : undefined
export const usesSetup = () => saved !== undefined
/** Give a fresh player the setup's items and potions. */
export function restoreSetup(player:Player) {
  startPotions(player)
  restoreItems(player)
}
function restoreItems(player:Player,ids=saved!) {
  player.setUnitOptions(gearItems(ids))
  player.useSpecialAttack=false
}

type Edit = {loadout?:unknown,potions?:unknown,spawn?:number,withdraw?:number,deposit?:number,item?:number,count?:number,removeWorn?:true}
/** Whether a message changes gear during setup. */
export const editsSetup = (data:Edit) => data.loadout !== undefined || data.spawn !== undefined ||
  data.withdraw !== undefined || data.deposit !== undefined || data.removeWorn !== undefined
/** cleared is for the player who cleared a wave: they change items for the next one, but keep their levels and timers,
 * and a restart still gives the setup from before. */
export function editSetup(player:Player,data:Edit,cleared=false) {
  if (data.loadout !== undefined) {
    if (validSetup(data.loadout)) {
      if (cleared) return restoreItems(player,data.loadout)
      saved=data.loadout.slice()
      restoreItems(player)
      // Without a list, such as from a client that sends only gear, the player keeps their boosts.
      if (Array.isArray(data.potions)) {
        const ids=data.potions
        active=POTIONS.filter(({id})=>ids.includes(id)).map(({id})=>id)
        startPotions(player)
      }
    }
  } else if (data.spawn !== undefined) {
    // With a full inventory the item lands under the player.
    const slot=player.inventory.findIndex(item=>!item)
    const item=items.get(data.spawn)
    if (item && slot>=0) player.inventory[slot]=item.create()
    else if (item) player.region.addGroundItem(player,item.create(),player.location.x,player.location.y)
  } else if (data.withdraw !== undefined) {
    // The bank chest never runs out, and puts nothing on the floor.
    const item=items.get(data.withdraw)
    for (let n=data.count ?? 0;item && n>0;n--) {
      const slot=player.inventory.findIndex(item=>!item)
      if (slot<0) break
      player.inventory[slot]=item.create()
    }
  } else if (data.deposit !== undefined) {
    // The clicked slot first, then others with the same item. Item 0 means every item.
    let left=data.count ?? 0
    for (const slot of [data.deposit,...player.inventory.keys()]) {
      const item=player.inventory[slot]
      if (left<=0 || !item || (data.item && itemId(item)!==data.item)) continue
      player.inventory[slot]=null
      left--
    }
  } else if (data.removeWorn) {
    // Recorded: depositing a worn quiver leaves its ammunition in its slot.
    const {quiverAmmo}=player.equipment
    player.setUnitOptions({equipment:{...Object.fromEntries(slots.map(slot=>[slot,null])),quiverAmmo},inventory:player.inventory})
    player.useSpecialAttack=false
  }
}
