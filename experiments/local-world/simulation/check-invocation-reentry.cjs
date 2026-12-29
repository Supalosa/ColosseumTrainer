const assert = require('node:assert/strict')
const MISS = 0.999, POOL_HIT = 15 // this roll misses every attack and deals the most pool damage

/** Start a fight with one Javelin Colossus, up to its first falling javelin's warning. */
function warned(invocations) {
  const arena = require('./worker-harness.cjs')('?desktop&waves')
  arena.math.random = () => MISS
  arena.send({wave:11,invocations,preconstructed:{player:{x:16,y:20},countdown:false,reinforcements:'none',
    npcs:[{type:'javelin-colossus',x:21,y:20,attackPattern:null}]}})
  return {arena,warning:nextWarning(arena)}
}
function nextWarning(arena) {
  for (let i=0; i<60; i++) {
    const frame = arena.step()
    if (frame.shots.some(shot=>shot.id===1446)) return frame
  }
  assert.fail('No falling javelin')
}
const walk = (x,y) => ({target:[x-1822,3108-y]}) // the arena's centre is 0,0
const ids = frame => frame.shots.filter(shot=>shot.id!==2673).map(shot=>shot.id)
const pools = frame => frame.effects.filter(([kind])=>kind==='location')
const landing = arena => [arena.step(),arena.step(),arena.step()].pop()
const losses = (arena,hp,ticks) => Array.from({length:ticks},()=>{ const loss = hp-(hp = arena.step().hp); return loss })

// Without Reentry: graphic 2674, and nothing stays behind.
{
  const {arena,warning} = warned({})
  assert.deepEqual(ids(warning),[1446,2674])
  const {toX,toY} = warning.shots[0]
  arena.send(walk(toX-1,toY))
  const land = landing(arena)
  assert.deepEqual([ids(land),land.effects],[[2265],[]])
  arena.send(walk(toX,toY))
  assert(losses(arena,land.hp,6).every(loss=>loss<=0))
}

// With it: graphic 2677 with the usual sound, then a pool and its sound on the marked tile.
{
  const {arena,warning} = warned({reentry:1})
  assert.deepEqual(ids(warning),[1446,2677])
  assert(warning.sounds.some(([id])=>id===8356))
  const {toX,toY} = warning.shots.find(shot=>shot.id===2677)
  arena.send(walk(toX-1,toY))
  const land = landing(arena)
  assert.deepEqual(ids(land),[2265])
  const [[,id,x,y,rotation],...others] = pools(land)
  assert.deepEqual([id,x,y,others],[50743,toX,toY,[]])
  assert(rotation<4)
  assert.deepEqual(land.effects.filter(([kind])=>kind==='areaSound'),[['areaSound',7973,toX,toY,15,1]])

  // Beside the pool is safe. On it, every second tick hurts until the player leaves.
  assert(losses(arena,land.hp,4).every(loss=>loss<=0))
  let hp = arena.step(walk(toX,toY)).hp
  assert.deepEqual(losses(arena,hp,5),[POOL_HIT,0,POOL_HIT,0,POOL_HIT])
  arena.send(walk(toX-1,toY))
  hp = arena.step().hp
  assert(losses(arena,hp,3).every(loss=>loss<=0))

  // A later landing leaves the first pool in place. The wave's end removes both, one tick later.
  const second = nextWarning(arena).shots.find(shot=>shot.id===2677)
  assert.notDeepEqual([second.toX,second.toY],[toX,toY])
  arena.send(walk(second.toX-1,second.toY))
  const again = landing(arena)
  assert.deepEqual(pools(again).map(([,...rest])=>rest.slice(0,3)),[[50743,second.toX,second.toY]])
  arena.math.random = () => 0.3
  arena.send({prayer:22}) // Protect from Missiles
  let frame = again
  const placed = [[toX,toY],[second.toX,second.toY]]
  for (let i=0; frame.phase===2; i++) {
    assert(i<150)
    // Step off each marked tile, then fight on.
    const mark = frame.shots.find(shot=>shot.id===2677)
    if (mark) arena.send(walk(mark.toX,mark.toY-1))
    else if (!i || ids(frame).includes(2265)) arena.send({attack:again.mobs[0].index})
    frame = arena.step()
    placed.push(...pools(frame).map(([,id,x,y])=>{ assert.equal(id,50743); return [x,y] }))
  }
  assert.deepEqual([frame.phase,pools(frame)],[3,[]])
  const unique = [...new Set(placed.map(String))].sort()
  assert.deepEqual(pools(arena.step()).map(([,id,x,y])=>{ assert.equal(id,0); return String([x,y]) }).sort(),unique)
  assert.deepEqual(pools(arena.step()),[])
}

console.log('Reentry warning, pool placement, damage and removal passed')
