const assert = require('node:assert/strict')
const ARCHER = 12814, SEER = 12815, BERSERKER = 12816, ATTACKS = {[ARCHER]:10850,[SEER]:10853,[BERSERKER]:10856}
const warband = frame => frame.mobs.filter(({id}) => id>=ARCHER && id<=BERSERKER)

function start(wave, invocations, roll) {
  const arena = require('./worker-harness.cjs')('?desktop&waves')
  arena.math.random = () => roll
  arena.send({wave,invocations})
  let frame
  do frame = arena.step(); while (frame.phase!==2)
  return {arena,frame}
}

// Logged spawn order: berserker, archer, the extra member, seer. They form a diamond with the extra to the south.
for (const [roll,type] of [[0.1,ARCHER],[0.5,SEER],[0.9,BERSERKER]]) {
  const {arena,frame} = start(1,{quartet:1},roll)
  const members = warband(frame), [,archer] = members
  assert.deepEqual(members.map(({id,x,y}) => [id,x-archer.x,y-archer.y]),
    [[BERSERKER,1,1],[ARCHER,0,0],[type,1,-1],[SEER,2,0]])
  // It settles south of the player, and attacks on its type's tick of the six.
  let next
  const attacks = []
  for (let t=1; t<=23; t++) {
    next = arena.step()
    const extra = next.mobs.find(({index}) => index===members[2].index)
    if (extra.animation===ATTACKS[type]) attacks.push(t)
    if (t>12) assert.deepEqual([extra.x,extra.y],[1815,3107]) // the player stands on 1815,3108
  }
  assert(attacks.length && attacks.every(t => t%6==={[ARCHER]:5,[SEER]:4,[BERSERKER]:3}[type]),String(attacks))
}
assert.equal(warband(start(1,{},0.1).frame).length,3)

// Sol Heredit has one member of any type, three ticks after he lands. It attacks on its type's
// tick of the six, or a cycle later when it is still walking then, as the first two are here.
for (const [roll,type,ticks] of [[0.1,ARCHER,[14]],[0.5,SEER,[13]],[0.9,BERSERKER,[6,12]]]) {
  const {arena,frame} = start(12,{quartet:1},roll)
  const seen = [warband(frame)], attacks = []
  for (let t=1; t<=14; t++) {
    const members = warband(arena.step())
    seen.push(members)
    if (members[0]?.animation===ATTACKS[type]) attacks.push(t)
  }
  assert.deepEqual(seen.map(members => members.map(({id}) => id)),[[],[],[],...Array(12).fill([type])])
  assert.deepEqual(attacks,ticks)
}
{
  const {arena} = start(12,{},0.1)
  for (let t=0; t<7; t++) assert.equal(warband(arena.step()).length,0)
}

console.log('Quartet formation, position, attack ticks and Sol Heredit passed')
