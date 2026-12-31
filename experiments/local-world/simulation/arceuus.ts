import { Collision } from '../../../../osrs-sdk/src/sdk/Collision'
import type { Player } from '../../../../osrs-sdk/src/sdk/Player'
import type { Unit } from '../../../../osrs-sdk/src/sdk/Unit'
import { sound } from '../headless'
import { Thrall } from './thralls'

const summons = {
  195: {kind:'ghost',id:10880,cast:5063,attack:11101},
  196: {kind:'skeleton',id:10883,cast:5048,attack:13672},
  197: {kind:'zombie',id:10886,cast:5058,attack:13681},
} as const

function spawnTile(player:Player) {
  const {region,location} = player
  const tiles = []
  for (let x=location.x-1;x<=location.x+1;x++) {
    for (let y=location.y-1;y<=location.y+1;y++) {
      if (x===location.x && y===location.y) continue
      if (x>=0 && y>=0 && x<region.width && y<region.height &&
          !Collision.collidesWithAnyEntities(region,x,y,1)) tiles.push({x,y})
    }
  }
  return tiles[Math.floor(Math.random()*tiles.length)] ?? {...location}
}

// State belongs to the current player. Replacing the player resets both spells.
class Arceuus {
  private pending = 0
  private summon: typeof summons[keyof typeof summons] = summons[195]
  private age = 0
  private lifetime = 0
  private kills = 0
  thrall?:Thrall
  cooldown = 0
  charges = 0
  deathCooldown = 0
  result = 0

  request(component:number) {
    if (component===188 || component===195 || component===196 || component===197) this.pending = component
  }

  get sequence() { return this.result===188 ? 8970 : this.result>=195 ? 8973 : -1 }
  get spot() { return this.result===188 ? 3288 : this.result>=195 ? 1873+this.result-195 : -1 }
  get xp() { return this.result===188 ? 90 : this.result>=195 ? 88 : 0 }
  get duration() { return this.thrall && this.age>=5 ? this.lifetime-this.age : 0 }

  // A lethal blow is followed by the death animation and restoration next tick.
  killed(player:Player, unit:Unit) {
    if (!this.charges || unit===player) return
    const {x,y} = player.location
    const [tx,ty] = unit.getClosestTileTo(x,y)
    if (Math.max(Math.abs(tx-x),Math.abs(ty-y))<=16) this.kills++
  }

  advance(player:Player) {
    if (this.cooldown) this.cooldown--
    if (this.thrall && ++this.age>=this.lifetime) {
      this.thrall = undefined
      sound(5054)
    }
    const stats = player.currentStats
    for (let i=0;i<this.kills && this.charges;i++) {
      this.charges--
      stats.specialAttack = Math.min(100,stats.specialAttack+15)
      sound(5047)
    }
    this.kills = 0
    if (this.deathCooldown && --this.deathCooldown===0 && this.charges) {
      this.charges = 0
      sound(5056)
    }
    const spell = this.pending
    this.pending = 0
    if (!spell || player.isDying()) return
    if (spell===188) {
      if (stats.magic<80) this.result = 4
      else if (this.deathCooldown) this.result = 5
      else {
        this.result = spell
        this.charges = 2
        this.deathCooldown = 100
        sound(5034)
      }
    } else if (stats.magic<76) this.result = 1
    else if (stats.prayer<6) this.result = 2
    else if (this.cooldown) this.result = 3
    else {
      this.result = spell
      this.summon = summons[spell as keyof typeof summons]
      stats.prayer -= 6
      this.cooldown = 17
      this.age = 0
      // Master combat achievements, as in the recordings.
      this.lifetime = 4 + 2*stats.magic
      sound(this.summon.cast)
      if (this.thrall) sound(5054)
      this.thrall = new Thrall(player,this.summon.kind,spawnTile(player))
    }
  }

  // The companion never joins the wave's combat roster. Its target is
  // encoded as slot + 1 in the facing word, with zero clearing the face.
  record(target:number) {
    const {location,attacked} = this.thrall!
    const type = this.summon.id
    const pose = this.age===0 ? 13683+(type-10880)/3 : attacked ? this.summon.attack : -1
    return [32004,type,1798+location.x,3132-location.y,pose,0,0,-1,-1,-1,-1,0,
      target+1,-1,-1,-1]
  }
}

const states = new WeakMap<Player,Arceuus>()
export function arceuus(player:Player) {
  let state = states.get(player)
  if (!state) states.set(player,state = new Arceuus())
  return state
}
