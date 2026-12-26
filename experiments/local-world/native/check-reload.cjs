const assert = require('node:assert/strict')
const {decode} = require('../desktop/worker-harness.cjs')
const create = require('../desktop/node-worker.cjs')
const session = require('./session.cjs')

let now = 0, fail = false
const timers = new Set()
const frames = []
const game = session(data => frames.push(Buffer.from(data)), {
  performance:{now:()=>now},
  setTimeout(fn,ms) { assert.equal(ms,600); timers.add(fn); return fn },
  clearTimeout(fn) { timers.delete(fn) }
}, (search,options) => {
  const worker = create(search,options)
  worker.Math.random = () => 0.4
  if (fail) throw Error('invalid replacement')
  return worker
})
function step() {
  assert.equal(timers.size,1)
  const [tick] = timers
  timers.delete(tick)
  now += 600
  tick()
  assert.equal(frames.length,1)
  return decode(frames.shift())
}
assert.equal(frames.shift().length,4608)
const initial = decode(frames.shift())
game.replace() // Build completes before the Java window is ready.
assert.equal(timers.size,0)
assert.equal(frames.length,1)
assert.ok(decode(frames.shift()).player.length < initial.player.length - 100)
game.message('start')
game.message({wave:12})
for (let i=0;i<5;i++) assert.equal(step().phase,1)
assert.equal(step().mobs.length,1)
fail = true
assert.throws(game.replace,/invalid replacement/)
assert.equal(step().phase,2)
fail = false
game.replace()
assert.equal(frames.length,1)
const reset = decode(frames.shift())
assert.deepEqual([reset.wave,reset.phase,reset.mobs.length],[12,0,0])
assert.equal(reset.player[112] & 0xf8,0xf8) // relative teleport with update mask
assert.equal(step().phase,0)
game.message({wave:2})
for (let i=0;i<5;i++) assert.equal(step().phase,1)
const target = step().mobs[0]
game.message({attack:target.index})
const combat = step()
assert.ok(combat.xp.magic > initial.xp.magic)
game.replace()
assert.deepEqual(decode(frames.shift()).xp,combat.xp)
assert.equal(step().phase,0)
game.close()
assert.equal(timers.size,0)
console.log('Native reload before startup, failed swap, active Sol reset and restart passed')
