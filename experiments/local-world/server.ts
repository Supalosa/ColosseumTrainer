import {desktopTick,desktopAction,desktopLoadout,itemId} from "./desktop/worker"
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
const {player} = region.initialiseRegion()
const melee = player.prayerController.prayers.find(p=>p instanceof ProtectMelee)
const desktop = self.location?.search === '?desktop'
if (desktop) desktopLoadout(player)
let started = false
self.onmessage = ({data})=>{
  if(data==='start' && !started){
    started = true
    setInterval(tick,Settings.tickMs)
    return
  }
  if(data.target){
    const [x,z]=data.target
    if(self.walkable(x,z)) player.moveTo(x+24,z+24)
  } else if(data==='hit') player.currentStats.hitpoint = Math.max(1,player.currentStats.hitpoint-12)
  else if(desktop) desktopAction(player,data)
  else if(data==='heal') player.inventory.find(Boolean)?.inventoryLeftClick(player)
  else if(data==='pray') melee.toggle(player)
}

let previous = {...player.location}
const send = (body:Uint8Array) => self.postMessage(body,[body.buffer])
send(login(previous.x,previous.y))
function tick() {
  const ate = Boolean(player.eats.currentFood)
  world.tickWorld()
  const body = update(player.location.x-previous.x,previous.y-player.location.y,player.currentStats.hitpoint,
    player.currentStats.prayer,melee.isActive,player.inventory.map(itemId))
  send(desktop ? desktopTick(body,player,ate) : body)
  previous = {...player.location}
}
tick()
