const assert = require('node:assert/strict')
const vm = require('node:vm')
const {buildOptions} = require('../build-worker.cjs')
const esbuild = require(require.resolve('esbuild',{paths:[__dirname+'/../../../../osrs-sdk']}))

// Use the same headless SDK bindings as the worker, with a small arena for
// controlled pillar and multi-target arrangements.
async function check() {
  const options = buildOptions('test.js')
  delete options.entryPoints
  const {outputFiles} = await esbuild.build({...options,write:false,stdin:{
    resolveDir:__dirname, contents:`
      export {Thrall} from './thralls'
      export {Mob,Projectile,Random} from './waves-headless'
      export {TestRegion} from '../../../../osrs-sdk/src/sdk/testing/TestRegion'
    `
  },format:'cjs'})
  const context = {navigator:{userAgent:'offline'},module:{exports:{}},performance:{now:()=>0}}
  context.self = context
  vm.runInNewContext(outputFiles[0].text,context)
  const {Mob,Projectile,Random,TestRegion,Thrall} = context.module.exports
  const region = new TestRegion(24,24)
  const owner = new Mob(region,{x:3,y:8})
  const first = new Mob(region,{x:5,y:8})
  const last = new Mob(region,{x:7,y:8})
  region.addMob(first)
  region.addMob(last)
  region.world = {getReadyTimer:0}
  Random.setRandom(()=>0.999)
  function cast(kind) {
    const thrall = new Thrall(owner,kind,owner.location)
    for (let i=0; i<3; i++) thrall.tick()
    region.projectileGraphics.length = 0
    const roll = (from,to,hidden) => region.addProjectileGraphic(
      new Projectile({},0,from,to,'crush',{visuals:{hidden}}).graphic)
    roll(owner,first,false)
    roll(owner,last,true)
    roll(last,first,false) // visual only
    thrall.tick()
    assert.equal(thrall.attacked,false)
    region.projectileGraphics.length = 0
    return thrall
  }

  // Once active, a new roll acquires a target on the next NPC phase.
  const idle = new Thrall(owner,'ghost',owner.location)
  for (let i=0; i<6; i++) idle.tick()
  region.addProjectileGraphic(new Projectile({},0,owner,first,'crush').graphic)
  idle.tick()
  assert.equal(idle.attacked,false)
  region.projectileGraphics.length = 0
  idle.tick()
  assert.equal(idle.target,first)
  assert.equal(idle.attacked,true)
  first.incomingProjectiles.length = 0
  region.projectileGraphics.length = 0

  const ghost = cast('ghost')
  ghost.tick()
  assert.equal(ghost.target,last)
  assert.equal(ghost.attacked,true)
  assert.equal(first.incomingProjectiles.length,0)
  assert.equal(last.incomingProjectiles[0].from,owner)
  assert.equal(last.incomingProjectiles[0].remainingDelay,1)
  const shot = region.projectileGraphics[0].projectile.options.visuals
  assert.deepEqual([shot.spotAnim.id,shot.startCycleOffset,shot.endCycleOffset],[1907,15,45])
  last.processIncomingAttacks()
  assert.equal(last.currentStats.hitpoint,96)
  for (let i=1; i<=4; i++) {
    ghost.tick()
    assert.equal(ghost.attacked,i===4)
  }
  last.dying = 2
  ghost.tick()
  assert.equal(ghost.target,null)
  last.dying = -1

  // A wall obstructs direct line of sight and blocks diagonal shortcuts.
  region.addEntity({location:{x:5,y:9},size:3,collisionType:1,lineOfSight:0x20000})
  last.location = {x:9,y:8}
  for (const kind of ['skeleton','zombie']) {
    const follower = cast(kind)
    let walkedAround = false
    for (let i=0; i<18 && !follower.attacked; i++) {
      const {x,y} = follower.location
      follower.tick()
      const {x:nx,y:ny} = follower.location
      assert(Math.max(Math.abs(nx-x),Math.abs(ny-y)) <= 1)
      assert(nx<5 || nx>7 || ny<7 || ny>9)
      if (ny<7 || ny>9) walkedAround = true
      if (follower.attacked) assert.deepEqual([nx,ny],[x,y])
    }
    assert(walkedAround && follower.attacked)
    if (kind==='zombie')
      assert.equal(Math.abs(follower.location.x-9)+Math.abs(follower.location.y-8),1)
    else assert.equal(region.projectileGraphics[0].projectile.options.visuals.spotAnim.id,1906)
  }
}
check().then(()=>console.log('Greater thrall targeting, cadence, damage and pillar routing passed'))
