import assert from 'node:assert/strict'
import {frame,frameGuides} from './frames.mjs'

const sample = `10 FPS · 104.415 ms (before scene 13.415, scene 35.275 incl. models 10.355, after scene 50.655, final draw 5.070, p95 119.1 ms, 20 frames) · wave 10 active #6
RuneLite GPU · After scene (ms): scene hooks 40.175, overhead hooks 0.325, interface hooks 3.150, layer hooks 0.230, top hooks 0.060, widget pass 5.515, other 1.200 · Scene overlays (ms) GroundMarkerOverlay 15.005, NpcOverlay 22.900, NpcRespawnOverlay 0.045, TileIndicatorsOverlay 1.915, PrayerBarOverlay 0.030`
const active = frame(sample)
assert.equal(active.id,'6')
assert.equal(active.phase,'active')
assert.deepEqual(active.values.map(n=>n.toFixed(3)),['13.415','35.275','15.005','22.900','2.270','10.480','5.070'])
assert.ok(Math.abs(active.values.reduce((a,b)=>a+b)-active.total)<0.001)
const disabled = frame(sample.split(' · Scene overlays')[0]+' · Tile cache 0/0')
assert.deepEqual(disabled.values.slice(2,5), [0,0,40.175])
assert.equal(disabled.cache[2],'0')
assert.equal(frame('Starting GPU…'),undefined)
const stalled = frame(sample+' · Frame median 33.1 ms, max 514.0 ms, >=100 ms 2/20'
  +' · Page timer delay 460.0 ms, longest task 508.3 ms')
assert.deepEqual(stalled.slow.slice(1),['33.1','514.0','2/20'])
assert.deepEqual(stalled.browser.slice(1),['460.0','508.3 ms'])
assert.equal(frame(sample+' · Page timer delay 0.0 ms, longest task unavailable').browser[2],'unavailable')
assert.equal(frame(sample+' · JS heap 576/4096 MiB').heap[1],'576')
assert.equal(frame(sample+' · Camera moved 17/20').camera[1],'17/20')

for (const max of [53,120,750]) {
  const guides=frameGuides(126,max)
  assert.deepEqual(guides.map(g=>g.fps),[120,60,30])
  let previous=-9
  for (const {fps,bottom,offset} of guides) {
    assert.ok(Math.abs(bottom*max-1000/fps)<1e-8)
    const position=bottom*126-offset
    assert.ok(position-previous>=13.999)
    previous=position
  }
}

assert.equal(active.passes,undefined)
const sceneSample=frame(sample+' · WebGL scene (ms) setup 0.245, zone prep 0.430, opaque 23.100, submit 10.000, alpha and finish 1.500')
assert.deepEqual(sceneSample.passes,[0.245,0.430,23.1,10,1.5])
assert.deepEqual(sceneSample.values,active.values)
assert.equal(sceneSample.passes.reduce((a,b)=>a+b).toFixed(3),active.values[1].toFixed(3))
