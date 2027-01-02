import { LineOfSight } from '../../../../osrs-sdk/src/sdk/LineOfSight'
import type { Location } from '../../../../osrs-sdk/src/sdk/Location'
import { Mob } from '../../../../osrs-sdk/src/sdk/Mob'
import { Pathing } from '../../../../osrs-sdk/src/sdk/Pathing'
import type { Player } from '../../../../osrs-sdk/src/sdk/Player'
import { Random } from '../../../../osrs-sdk/src/sdk/Random'
import { Weapon } from '../../../../osrs-sdk/src/sdk/gear/Weapon'
import { Projectile } from '../../../../osrs-sdk/src/sdk/weapons/Projectile'

export type ThrallKind = 'ghost' | 'skeleton' | 'zombie'

// The follower never enters region.mobs. It cannot hold up wave completion,
// obstruct movement, receive attacks or become a ricochet target.
export class Thrall extends Mob {
  target:Mob|null = null
  attacked = false
  private readonly earlier:WeakSet<Mob>
  private nextTarget:Mob|null = null
  private targetTile:Location
  private summonTicks = 4

  constructor(readonly owner:Player, readonly kind:ThrallKind, location:Location) {
    super(owner.region,location)
    // Approximate NPC processing order by spawn order. Existing victims
    // have already moved when the thrall acts, later spawns have not.
    this.earlier = new WeakSet([...owner.region.mobs,...owner.region.newMobs])
  }

  // Called once after world.tickWorld, including on the cast tick. NPCs act
  // before the player's weapon, so this tick's last roll takes effect next tick.
  tick() {
    this.attacked = false
    this.attackDelay--
    const mob = this.nextTarget
    this.target = mob && this.region.hasUnit(mob) && mob.currentStats.hitpoint > 0 &&
      !mob.isDying() && mob.canBeAttacked() && mob.visible() ? mob : null
    if (this.target && this.earlier.has(this.target)) this.targetTile = this.target.location
    this.nextTarget = this.target
    for (const {projectile:p} of this.region.projectileGraphics) {
      // Include hidden Venator rolls, exclude its visual-only NPC-to-NPC legs.
      if (p.from === this.owner && p.weapon && p.to instanceof Mob && p.attackStyle !== 'recoil')
        this.nextTarget = p.to
    }

    if (this.summonTicks-- <= 0 && !this.owner.isDying()) {
      if (!this.target) {
        const {x,y} = this.owner.location
        if (Math.max(Math.abs(x-this.location.x), Math.abs(y-this.location.y)) > 1)
          this.approach(this.owner.location,1)
      } else if (!this.inReach(this.targetTile,this.target.size)) {
        this.approach(this.targetTile,this.target.size)
      } else if (this.attackDelay <= 0) {
        this.fire(this.target)
      }
    }
    // Keep the pre-movement SW tile for the next NPC phase, even if the
    // victim runs two tiles before the worker builds the next snapshot.
    if (this.nextTarget) this.targetTile = {...this.nextTarget.location}
  }

  private inReach(tile:Location,size:number) {
    const {x,y} = this.location
    const tx = Math.max(tile.x,Math.min(x,tile.x+size-1))
    const ty = Math.min(tile.y,Math.max(y,tile.y-size+1))
    if (this.kind === 'zombie') return Math.abs(tx-x)+Math.abs(ty-y) === 1
    // Ghosts fire from under NPCs. On large targets the east and north
    // edges allow a sixth tile. SDK y increases to the south.
    if (tx === x && ty === y) return true
    const bonus = size > 1 ? 1 : 0
    return tx-x <= 5 && x-tx <= 5+bonus && ty-y <= 5+bonus && y-ty <= 5 &&
      LineOfSight.hasLineOfSight(this.region,x,y,tx,ty,1,6)
  }

  private approach({x,y}:Location,size:number) {
    // Route to any edge using the player's collision and diagonal corner
    // checks. Recheck sight every step, and never fire on a movement tick.
    const goals:Location[] = []
    for (let i=0; i<size; i++)
      goals.push({x:x+i,y:y+1},{x:x+i,y:y-size},{x:x-1,y:y-i},{x:x+size,y:y-i})
    const {path} = Pathing.constructPaths(this.region,this.location,goals)
    if (path.length > 1) this.location = path[path.length-2]
  }

  private fire(target:Mob) {
    this.attacked = true
    this.attackDelay = 4
    const distance = Math.max(Math.abs(this.location.x-this.targetTile.x),
      Math.abs(this.location.y-this.targetTile.y))
    const style = this.kind === 'ghost' ? 'magic' : this.kind === 'skeleton' ? 'range' : 'crush'
    let delay = 1
    if (this.kind !== 'zombie') {
      // Recorded ghost shots land at +1 through cycle 55 and +2 from 60.
      // Approximate the uncaptured skeleton with a slower ranged flight.
      const ghost = this.kind === 'ghost'
      const end = ghost ? 25+5*distance : 60+5*distance
      delay = Math.max(1,Math.floor(end/30))
      const visual = new Projectile(null,0,this,target,style,{
        setDelay:delay, visuals:{spotAnim:{id:ghost ? 1907 : 1906},startCycleOffset:15,endCycleOffset:end}
      })
      this.region.addProjectileGraphic(visual.graphic)
    }
    // Attribute retaliation to the summoner. Bypass weapon rolls, equipment
    // bonuses and XP, but resolve damage through the normal NPC hit queue.
    target.addProjectile(new Projectile(null,Weapon.averagedDamage ? target.wholeDamage(1.5) : Math.floor(Random.get()*4),this.owner,target,style,{
      setDelay:delay,visuals:{hidden:true}
    }))
  }
}
