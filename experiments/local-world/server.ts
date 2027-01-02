import {randomSeed,reseed,seed as currentSeed} from './simulation/random' // first, to seed rolls made while modules load
import {arceuus} from './simulation/arceuus'
import {advanceTimers,configureDesktopPrayers,timers} from './simulation/effects'
import {sounds} from './headless'
import {desktopTick,desktopAction,desktopLoadout,groundItems,itemId,resetAppearance} from "./simulation/worker"
import {createWaveRegion} from "./simulation/waves"
import {readPreconstructedWave} from "../../src/content/colosseum/js/PreconstructedWave"
import {readInvocations} from "../../src/content/colosseum/js/invocations"
import {clearLasting,clearLocations,clientEffects,effectsBlock,joinEffects} from "./simulation/client-effects"
import {watchAnimations,withNpcs,attack,experience,resetIndices,holdWorld} from "./simulation/combat"
import {applySetup,findTutorial,startTutorial,tabs,tutorialBlock} from "./simulation/tutorial"
import {catalog,createItem,editSetup,editsSetup,lessonPotions,potionBits,restoreSetup,setPotions,slots,topUp,usesSetup} from "./simulation/loadouts"
import {beginAttempt,countTick,exportReplay,hashFrame,observePhase,recordMessage,replayHandler} from "./simulation/replay"
import type {Attempt as ReplayAttempt,Replay} from "./simulation/replay-codec"
import {SolSandPool} from "../../src/content/colosseum/js/entities/SolSandPool"
import {TUTORIALS} from "../../src/content/colosseum/js/tutorials"
import type {WaveNumber} from "../../src/content/colosseum/js/WavesRegion"
import type {Tutorial} from "../../src/content/colosseum/js/tutorials"
import type {TutorialRunner} from "../../../osrs-sdk/src/sdk/Tutorial"
import {AttackStylesController} from "../../../osrs-sdk/src/sdk/AttackStylesController"
import {login,update} from "./packets"
import {DelayedAction} from "../../../osrs-sdk/src/sdk/DelayedAction"
import {Weapon} from "../../../osrs-sdk/src/sdk/gear/Weapon"
import {Settings} from "../../../osrs-sdk/src/sdk/Settings"
import {DeserializePlayerStats} from "../../../osrs-sdk/src/sdk/PlayerStats"
import {World} from '../../../osrs-sdk/src/sdk/World'
import {Region} from '../../../osrs-sdk/src/sdk/Region'
import {Player} from '../../../osrs-sdk/src/sdk/Player'
import type {Item} from '../../../osrs-sdk/src/sdk/Item'
import type {UnitEquipment} from '../../../osrs-sdk/src/sdk/Unit'
import {InvisibleMovementBlocker} from '../../../osrs-sdk/src/content/MovementBlocker'
import {Shark} from '../../../osrs-sdk/src/content/items/Shark'
import {ProtectMelee} from '../../../osrs-sdk/src/content/prayers/ProtectMelee'

type Snapshot = {x:number,y:number,wave:number,xp:[string,number][]}
declare const self: DedicatedWorkerGlobalScope & {
  session?: {resume?:Snapshot, snapshot?:()=>Snapshot}
  walkable(x:number,z:number):boolean
  spawn:[number,number]
  catalog?:ReturnType<typeof catalog>
  replayWave():Replay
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

const params = new URLSearchParams(self.location?.search)
const desktop = params.has('desktop')
let solarFlare = Number(params.get('solarFlare'))

let waves:ReturnType<typeof createWaveRegion> | undefined
// Items as they were when the player started from setup. A restart or
// retry restores the same gear, inventory and floor, so dropped supplies
// return to their tiles and are never also restored to the inventory.
type Attempt = {equipment:UnitEquipment, inventory:(Item|null)[], floor:Item[]}
let attempt:Attempt | undefined
const floorItems = (region:Region) => Object.values(region.groundItems).flatMap(column => Object.values(column).flat())
// Take and restore fresh copies, since potions lose doses in place.
const copy = <T extends Item|null|undefined>(item:T):T =>
  item && Object.assign(Object.create(Object.getPrototypeOf(item)),item,{_serialNumber:undefined})
const copyAll = ({equipment,inventory,floor}:Attempt):Attempt => ({
  equipment:Object.fromEntries(Object.entries(equipment).map(([slot,item]) => [slot,copy(item)])) as UnitEquipment,
  inventory:inventory.map(copy),
  floor:floor.map(copy)
})
const resume = self.session?.resume
let reset = false
// The wave the current fresh player was built for, for its replay record.
let prepared = {wave:10,south:false,aggressive:true}
let runner:TutorialRunner | undefined
let tutorialPause = true
function prepareWave(number:number, south=false, aggressive=true, carry?:Player) {
  prepared = {wave:number,south,aggressive}
  sounds.length = 0
  clearLocations()
  const previous = waves
  runner = undefined
  waves = createWaveRegion(number,south,aggressive)
  waves.world = world
  world.regions[0] = waves
  player = waves.initialiseRegion().player
  const restored = !carry && attempt ? copyAll(attempt) : undefined
  if (carry) {
    // After a clear, the same player walks into the next wave with their
    // gear, stats, prayers, timers and tile, as in a continuous run.
    waves.removePlayer(player)
    carry.region = waves
    const {thrall} = arceuus(carry)
    if (thrall) thrall.region = waves
    carry.interruptCombat()
    carry.moveTo(carry.location.x,carry.location.y)
    waves.addPlayer(carry)
    player = carry
  } else {
    configureDesktopPrayers(player)
    if (usesSetup()) restoreSetup(player)
    watchAnimations(player)
    if (restored) {
      player.setUnitOptions({equipment:restored.equipment,inventory:restored.inventory})
      player.useSpecialAttack = false
    }
  }
  // Floor items stay through each wave. A fresh player gets the floor
  // they started with, alongside the inventory they started with.
  const items = restored?.floor ?? (previous ? floorItems(previous) : [])
  for (const item of items) waves.addGroundItem(player,item,item.groundLocation.x,item.groundLocation.y)
  reset = true
}
/** Swap the waiting player for a fresh one with the same gear, tile, run toggle and prayers. Regeneration,
 * boosts, drains and cooldowns start over, so the time spent waiting changes nothing. */
function renewPlayer(number:number, south:boolean, aggressive:boolean) {
  const {location,running,prayerController} = player, {quick} = timers(player)
  // A click since the last tick has yet to take effect.
  const prayers = prayerController.prayers.filter(prayer => prayer.nextActiveState ?? prayer.isActive).map(({name}) => name)
  prepareWave(number,south,aggressive)
  player.setLocation(location)
  player.moveTo(location.x,location.y)
  player.running = running
  for (const name of prayers) player.prayerController.findPrayerByName(name)?.activate(player)
  timers(player).quick = quick
}
if (desktop && params.has('waves')) {
  // A restarted client needs a fresh login and matching first frame.
  // Never replay a partial combat tick against a new player or NPC table.
  const requested = Number(params.get('setupWave'))
  const initialWave = Number.isInteger(requested) && requested >= 1 && requested <= 12 ? requested : 10
  prepareWave(resume?.wave ?? initialWave)
  reset = !!resume
  if (resume) for (const [skill,xp] of resume.xp) experience.set(skill,xp)
} else if (desktop) {
  configureDesktopPrayers(player)
  desktopLoadout(player)
}
let paused = false
// Keep deadlines on a monotonic clock. Pay back ordinary timer jitter, but
// rebase after a suspended tab so a stall never triggers a burst of ticks.
function startClock() {
  const period = Settings.tickMs
  let due = performance.now()+period
  function wake() {
    const now = performance.now()
    if (now >= due) {
      if (!paused) tick()
      due += period
      const finished = performance.now()
      if (due-finished < period*0.75) due = finished+period
    }
    setTimeout(wake,Math.max(1,Math.ceil(due-performance.now())))
  }
  setTimeout(wake,period)
}

/** Clear what would carry over from the last attempt and reseed, so the same input gives the same frames. */
function resetAttempt(seed:number) {
  DelayedAction.reset()
  resetIndices()
  resetAppearance()
  world.globalTickCounter = 0
  AttackStylesController.controller.stylesMap = {}
  reseed(seed)
}

/** What a replay needs to rebuild the fresh player: its seed, setup, tile and session XP. Null if a replay cannot hold it. */
function describeAttempt(seed:number):ReplayAttempt|null {
  const gear = [...slots.map(slot => itemId(player.equipment[slot])),...player.inventory.map(itemId)]
  const floor = floorItems(waves!).map(item => [itemId(item),item.groundLocation.x,item.groundLocation.y] as [number,number,number])
  if (gear.length !== 39 || [...gear,...floor.map(([id]) => id)].some(id => createItem(id) === undefined)) return null
  return {seed,wave:prepared.wave,tile:[previous.x,previous.y],state:[prepared.south,prepared.aggressive,reset,sentPoison,solarFlare].map(Number),
    xp:[...experience].map(([skill,xp]) => [skill,Math.round(xp*10)] as [string,number]),gear,floor,potions:potionBits()}
}

/** Each fresh player from setup begins an attempt: at load, at a restart and at a retry. */
function startAttempt(trigger:unknown,seed=randomSeed()) {
  resetAttempt(seed)
  beginAttempt(describeAttempt(seed),trigger)
}

/** Rebuild a replay's attempt, then reset as the live one did, so both continue from the same state. */
function applyAttempt(a:ReplayAttempt) {
  const fresh = (id:number) => createItem(id) ?? null
  attempt = {
    equipment:Object.fromEntries(slots.map((slot,i) => [slot,fresh(a.gear[i])])) as UnitEquipment,
    inventory:a.gear.slice(slots.length).map(fresh),
    floor:a.floor.map(([id,x,y]) => Object.assign(fresh(id)!,{groundLocation:{x,y}}))
  }
  setPotions(a.potions)
  const [south,aggressive,moved,poison,flare] = a.state
  prepareWave(a.wave,south === 1,aggressive === 1)
  previous = {x:a.tile[0],y:a.tile[1]}
  reset = moved === 1
  sentPoison = poison
  solarFlare = flare
  experience.clear()
  for (const [skill,tenths] of a.xp) experience.set(skill,tenths/10)
  resetAttempt(a.seed)
  beginAttempt(a,null)
}

// The client's lesson library, and the running tutorial until the player passes it.
let library:MessagePort | undefined
let playing:string | null = null
let lesson = ''
/** Start or retry the tutorial from the gear and supplies set up before its first attempt. */
function beginTutorial(tutorial:Tutorial) {
  if (waves!.phase === 'waiting')
    attempt = copyAll({equipment:player.equipment,inventory:player.inventory,floor:floorItems(waves!)})
  const wave = Math.min(waves!.getSelectedWave(),11) as WaveNumber // Wave 12 has its own arena.
  prepareWave(wave)
  Weapon.averagedDamage = false
  // A lesson scripts its own player, whatever potions the setup has.
  lessonPotions(player)
  applySetup(player,tutorial.setup)
  resetAttempt(tutorial.seed)
  waves!.start(wave,false,true,tutorial.setup.wave)
  // Replays cannot store a tutorial yet, so its attempt has no record to share.
  beginAttempt(null,{wave})
  playing = lesson = tutorial.id
  runner = startTutorial(tutorial,waves!,tutorialPause)
}

function walk(x:number,z:number,invertRun:boolean) {
  if (Number.isInteger(x) && Number.isInteger(z)) player.moveTo(x+24,z+24,invertRun)
}

if (params.has('catalog')) self.catalog = catalog()
let started = false
// Lets a client compare the messages it sent with those handled here.
let receipts:MessagePort | undefined
let handled = 0
// Where the next tick's key frame goes. The clock pauses there.
let leaving:MessagePort | undefined
const receive = ({data,ports}:MessageEvent)=>{
  // Every message without a port is a game frame, so answers that are
  // not frames go to the port that came with the request.
  if (data?.replayExport === true) {
    try { ports?.[0]?.postMessage({replay:self.replayWave()}) } catch (error) { ports?.[0]?.postMessage({error:(error as Error).message}) }
    return
  }
  if (data?.keyFrame === true) {
    leaving = ports?.[0]
    return
  }
  if (data?.listTutorials === true) {
    library = ports?.[0]
    library?.postMessage(TUTORIALS.map(({id,title,summary,level,difficulty}) => ({id,title,summary,level,difficulty})))
    return
  }
  if (typeof data?.paused === 'boolean') {
    paused = data.paused
    return
  }
  handle(data)
  if (data === 'start') receipts = ports?.[0]
  else handled++
  receipts?.postMessage(handled)
}
self.onmessage = receive
function handle(data:any) {
  recordMessage(data)
  if(data==='start'){
    if (!started) startClock()
    started = true
    return
  }
  if (typeof data.tutorialPause === 'boolean') {
    tutorialPause = data.tutorialPause
    if (runner) runner.pausing = tutorialPause
    return
  }
  if (Number.isInteger(data.dismiss)) return runner?.dismiss(data.dismiss)
  if (Number.isInteger(data.tab)) {
    if (tabs[data.tab]) runner?.openTab(tabs[data.tab])
    return
  }
  // A Start can name a tutorial to run instead of the wave. An unknown one starts the wave.
  const tutorial = waves && Number.isInteger(data.wave) && !data.setup && findTutorial(data.tutorial)
  if (tutorial) return beginTutorial(tutorial)
  if (desktop && editsSetup(data)) {
    // The hotkey lesson has a bank chest too, among NPCs that never attack.
    if (runner ? lesson === 'calibrating-hotkeys' : !waves || waves.phase === 'waiting' || waves.phase === 'cleared')
      editSetup(player,data,waves?.phase === 'cleared')
    return
  }
  // Boosts fade while the player gets ready, so Start brings the setup's potions back to full.
  if (desktop && usesSetup() && waves?.phase === 'waiting' && Number.isInteger(data.wave) && !data.setup) topUp(player)
  if (desktop && Number.isInteger(data.wave) && data.wave >= 1 && data.wave <= 12) {
    const south = data.south === true, aggressive = data.aggressive !== false
    // Preserve switches, potions and prayers set up in the waiting room.
    // A Start after a clear carries the cleared arena's player into the wave.
    // A tutorial's player and fixed rolls stay in the tutorial.
    // An averaged wave is a contest, so everyone starts it with a full setup and fresh timers.
    const averaged = !data.setup && data.averaged === true
    const carry = !data.setup && !averaged && waves?.phase === 'cleared' && !runner ? player : undefined
    Weapon.averagedDamage = averaged
    if (runner) reseed(randomSeed())
    if (!data.setup && waves?.phase === 'waiting') {
      attempt = copyAll({equipment:player.equipment,inventory:player.inventory,floor:floorItems(waves)})
      if (averaged) renewPlayer(data.wave,south,aggressive)
    } else {
      prepareWave(data.wave,south,aggressive,carry)
      if (!carry) startAttempt(data)
    }
    // What is still rolled, such as an NPC stepping off the player, follows one sequence for everyone.
    if (averaged) reseed(0)
    // A preconstructed wave places its own NPCs and player tile. The client
    // already checked it; an invalid one starts the selected wave instead.
    const preconstructed = data.preconstructed === undefined ? null : readPreconstructedWave(data.preconstructed)
    // A Start without its own invocations uses the worker URL's Solar Flare tier.
    if (!data.setup) waves.setInvocations(readInvocations(data.invocations ?? {solarflare:solarFlare}))
    // The NPCs a Start wants on the south spawns, by type.
    if (!data.setup) waves.southSpawns = Array.isArray(data.southSpawns) ? data.southSpawns : []
    if (!data.setup && waves.start(data.wave,south,aggressive,preconstructed,data.entrance === true,data.withoutAttacks)) reset = true
    return
  }
  if (data.skipEntrance === true) return waves?.skipEntrance()
  // A cleared arena stays live for switches, prayers and movement.
  if (waves && (waves.phase === 'dead' || player.isDying())) return
  if (waves && Number.isInteger(data.solPhase)) waves.skipToSolPhase(data.solPhase)
  else if (waves && Number.isInteger(data.attack)) attack(player,data.attack)
  else if(data.target){
    walk(data.target[0],data.target[1],data.invertRun === true)
  } else if(data==='hit') player.currentStats.hitpoint = Math.max(1,player.currentStats.hitpoint-12)
  else if(desktop) desktopAction(player,data)
  else if(data==='heal') player.inventory.find(Boolean)?.inventoryLeftClick(player)
  else if(data==='pray') player.prayerController.prayers.find(p=>p instanceof ProtectMelee).toggle(player)
}

// Teleports are relative to the last tile sent, even across worker swaps.
let previous = resume ? {x:resume.x,y:resume.y} : {...player.location}
if (self.session) self.session.snapshot = () => ({
  x:previous.x,y:previous.y,wave:waves!.getSelectedWave(),xp:[...experience]
})
let sentPoison = 0
const post = (body:Uint8Array) => self.postMessage(body,[body.buffer])
let output = post
const send = (body:Uint8Array) => {
  hashFrame(body)
  output(body)
}
if (!resume && !params.has('replay')) send(login(previous.x,previous.y))
if (!resume && waves) startAttempt(null,currentSeed()) // a seed in the worker URL applies here
function tick() {
  countTick()
  // A tutorial can stop the world. Frames keep flowing, so input still answers.
  const held = runner?.hold() ?? false
  holdWorld(held)
  const ate = !held && Boolean(player.eats.currentFood)
  if (!held && (!waves || waves.phase !== 'dead')) {
    if (desktop) {
      advanceTimers(player)
      arceuus(player).advance(player)
    }
    world.tickWorld()
    if (desktop) {
      const spells = arceuus(player)
      if (player.isDying() || waves?.phase==='dead') spells.thrall = undefined
      // Thralls stand still and never attack from the start of Sol Heredit's wave.
      else if (waves?.getSelectedWave() !== 12 || waves.phase === 'waiting') spells.thrall?.tick()
    }
    if (waves?.phase === 'active' && !player.isDying()) runner?.advance()
    else if (waves?.phase !== 'countdown') runner?.stop()
  }
  if (waves?.getSelectedWave() === 12 && (waves.phase === 'active' && waves.getWaveTick() === 0 || waves.entranceTicks === 2))
    reset = true // entering the inner arena is a teleport
  // A new player starts without the last one's poison, venom or immunity.
  if (player.poison.value !== sentPoison) clientEffects.varp(102,sentPoison = player.poison.value)
  send(frame(ate,held))
  observePhase(waves?.phase)
  // Tell the client's library once per attempt that the player passed.
  if (playing && runner?.card?.end === 'pass') {
    library?.postMessage({completed:playing})
    playing = null
  }
  if (leaving) {
    leaving.postMessage(keyFrame())
    leaving = undefined
    paused = true
  }
}
/** The world as it stands. */
function frame(ate=false,held=false) {
  const melee = player.prayerController.prayers.find(p=>p instanceof ProtectMelee)
  const body = update(player.location.x-previous.x,previous.y-player.location.y,player.currentStats.hitpoint,
    player.currentStats.prayer,melee.isActive,player.inventory.map(itemId),reset)
  if (desktop) {
    const npcs = waves && waves.phase !== 'dead' ? [...waves.mobs,...waves.newMobs] : []
    const out = withNpcs(desktopTick(body,player,ate,reset),player,npcs,waves?.getSelectedWave() ?? 0,waves?.phase ?? 'waiting',waves?.getWaveTick() ?? 0,groundItems(player),
      runner?.card ? tutorialBlock(runner.card,held) : [],effectsBlock())
    reset = false
    previous = {...player.location}
    return out
  }
  previous = {...player.location}
  return body
}
/** A frame of the world as it stands, for a client that did not get the one before. The attempt's own frames do not notice. */
function aside(teleports:boolean) {
  // The attempt's own first frame may still have to move the player from here.
  const moved = reset, from = previous
  previous = {...player.location}
  reset = teleports
  resetAppearance()
  const body = frame()
  // An attempt's first frame sends everything again.
  reset = moved
  if (reset) resetAppearance()
  previous = from
  return body
}
/** The world for a client that shows any other moment. */
function keyFrame() {
  joinEffects(previous,waves!.entities.filter((e):e is SolSandPool => e.constructor === SolSandPool))
  return aside(true)
}
self.replayWave = () => {
  if (resume) throw Error('This session was restored after a reload, so its waves cannot be shared')
  return exportReplay()
}
if (params.has('replay')) {
  output = () => {}
  self.onmessage = replayHandler({handle,tick,post,
    apply(a) { clearLasting(); applyAttempt(a) },
    output(to) { output = to },
    // The client reads the opening frame before it can take any change to the world.
    open:() => [login(previous.x,previous.y),aside(false)],
    keyFrame,
    live() { self.onmessage = receive; if (!started) startClock(); started = true }})
}
tick()
