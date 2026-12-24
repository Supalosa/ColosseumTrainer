import {advanceTimers,enableRapidHeal} from './desktop/effects'
import {sounds} from './headless'
import {desktopTick,desktopAction,desktopLoadout,itemId} from "./desktop/worker"
import {createWaveRegion} from "./desktop/waves"
import {watchAnimations,withNpcs,attack} from "./desktop/combat"
import {login,update} from "./packets"
import {Settings} from "../../../osrs-sdk/src/sdk/Settings"
import {DeserializePlayerStats} from "../../../osrs-sdk/src/sdk/PlayerStats"
import {World} from '../../../osrs-sdk/src/sdk/World'
import {Region} from '../../../osrs-sdk/src/sdk/Region'
import {Player} from '../../../osrs-sdk/src/sdk/Player'
import {InvisibleMovementBlocker} from '../../../osrs-sdk/src/content/MovementBlocker'
import {Shark} from '../../../osrs-sdk/src/content/items/Shark'
import {ProtectMelee} from '../../../osrs-sdk/src/content/prayers/ProtectMelee'

declare const self: DedicatedWorkerGlobalScope & {
  walkable(x:number,z:number):boolean
  spawn:[number,number]
}
importScripts('arena.js')
class Arena extends Region {
  get width(){return 52}
  get height(){return 52}
  initialiseRegion(){
    const [x,z] = self.spawn
    const player = new Player(this,{x:x+24,y:z+24})
    player.running = false
    this.addPlayer(player)
    for(let i=0;i<4;i++) player.inventory[i] = new Shark()
    return {player}
  }
}
Settings.player_stats = DeserializePlayerStats(null)
Settings.tickMs = 600
const world = new World()
const region = new Arena()
region.world = world
world.addRegion(region)
for(let x=0;x<52;x++) for(let y=0;y<52;y++)
  if(!self.walkable(x-24,y-24)) region.addEntity(new InvisibleMovementBlocker(region,{x,y}))
let {player} = region.initialiseRegion()

const desktop = self.location?.search === '?desktop' || self.location?.search === '?desktop&waves'

let waves:ReturnType<typeof createWaveRegion> | undefined
let reset = false
function prepareWave(number:number, south=false, aggressive=true) {
  sounds.length = 0
  waves = createWaveRegion(number,south,aggressive)
  waves.world = world
  world.regions[0] = waves
  player = waves.initialiseRegion().player
  enableRapidHeal(player)
  watchAnimations(player)
  reset = true
}
if (self.location?.search === '?desktop&waves') {
  prepareWave(10)
  reset = false
} else if (desktop) {
  enableRapidHeal(player)
  desktopLoadout(player)
}
let started = false
self.onmessage = ({data})=>{
  if(data==='start' && !started){
    started = true
    setInterval(tick,Settings.tickMs)
    return
  }
  if (desktop && Number.isInteger(data.wave) && data.wave >= 1 && data.wave <= 11) {
    const south = data.south === true, aggressive = data.aggressive !== false
    // Preserve switches, potions and prayers set up in the waiting room.
    if (data.setup || waves?.phase !== 'waiting') prepareWave(data.wave,south,aggressive)
    if (!data.setup) waves.start(data.wave,south,aggressive)
    return
  }
  if (waves && (waves.phase === 'dead' || waves.phase === 'cleared' || player.isDying())) return
  if (waves && Number.isInteger(data.attack)) attack(player,data.attack)
  else if(data.target){
    const [x,z]=data.target
    if(self.walkable(x,z)) player.moveTo(x+24,z+24)
  } else if(data==='hit') player.currentStats.hitpoint = Math.max(1,player.currentStats.hitpoint-12)
  else if(desktop) desktopAction(player,data)
  else if(data==='heal') player.inventory.find(Boolean)?.inventoryLeftClick(player)
  else if(data==='pray') player.prayerController.prayers.find(p=>p instanceof ProtectMelee).toggle(player)
}

let previous = {...player.location}
const send = (body:Uint8Array) => self.postMessage(body,[body.buffer])
send(login(previous.x,previous.y))
function tick() {
  const ate = Boolean(player.eats.currentFood)
  if (!waves || (waves.phase !== 'dead' && waves.phase !== 'cleared')) {
    if (desktop) advanceTimers(player)
    world.tickWorld()
  }
  const melee = player.prayerController.prayers.find(p=>p instanceof ProtectMelee)
  const body = update(player.location.x-previous.x,previous.y-player.location.y,player.currentStats.hitpoint,
    player.currentStats.prayer,melee.isActive,player.inventory.map(itemId),reset)
  if (desktop) {
    const npcs = waves && waves.phase !== 'dead' ? [...waves.mobs,...waves.newMobs] : []
    send(withNpcs(desktopTick(body,player,ate,reset),player,npcs,waves?.getSelectedWave() ?? 0,waves?.phase ?? 'waiting',waves?.getWaveTick() ?? 0))
    reset = false
  } else send(body)
  previous = {...player.location}
}
tick()
