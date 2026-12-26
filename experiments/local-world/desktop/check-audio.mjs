// Before the first user gesture the Java mixer still polls the output line.
// Verify that dropped samples drain at device speed and never reach Web Audio.
import assert from 'node:assert/strict'

let now = 5000
globalThis.performance = {now: () => now}
const events = {}
globalThis.window = {addEventListener(name, fn) { events[name] = fn }}
globalThis.AudioContext = class {
  state = 'running'
  currentTime = 0
  createGain() { return {connect() {}, disconnect() {}} }
}

const {audio} = await import('./audio.mjs')
const samples = new Int8Array(1024)
function write() { audio.Java_BrowserAudio_submit(null, samples, 0, samples.length, 2) }
const queued = audio.Java_BrowserAudio_queued
write()
write()
assert.equal(queued(), 512)
now += 10
assert.equal(queued(), 292)
now += 20
assert.equal(queued(), 0)
write()
audio.Java_BrowserAudio_reset()
assert.equal(queued(), 0)
write()
events.pointerdown()
assert.equal(queued(), 0)
// Silence still occupies time on the running device without creating nodes.
audio.Java_BrowserAudio_silence(256)
audio.Java_BrowserAudio_silence(256)
assert.equal(queued(),512)
audio.Java_BrowserAudio_reset()
assert.equal(queued(),0)
