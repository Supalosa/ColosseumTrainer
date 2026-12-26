// Drive the bundled server clock through early wakes, ordinary lateness,
// an expensive simulation step and a long suspension without sleeping.
const assert = require('node:assert/strict')
const nodeWorker = require('./node-worker.cjs')
let now=0, work=0, alarm
const frames=[]
const worker=nodeWorker('?desktop&waves',{
  performance:{now:()=>now},
  postMessage() { frames.push(now); now+=work },
  setTimeout(fn,ms) {
    assert.equal(alarm,undefined,'only one pending wake')
    alarm={fn,due:now+ms}
  }
})
assert.equal(frames.length,2)
frames.length=0
worker.onmessage({data:'start'})
worker.onmessage({data:'start'})
function wake(at) {
  now=at
  const {fn}=alarm
  alarm=undefined
  fn()
}
assert.equal(alarm.due,600)
wake(599)
assert.equal(frames.length,0)
assert.equal(alarm.due,600)
work=12
wake(615)
assert.equal(alarm.due,1200)
wake(1200)
assert.equal(alarm.due,1800)
wake(6200)
assert.equal(alarm.due,6812)
work=700
wake(6812)
assert.equal(alarm.due,8112)
assert.deepEqual(frames,[615,1200,6200,6812])
// No client acknowledgements are needed, even after many undrained frames.
work=0
for(let i=0;i<20;i++) wake(alarm.due)
assert.equal(frames.length,24)
assert.equal(frames.at(-1),8112+19*600)
console.log('Worker clock kept its phase and recovered without catch-up bursts')
