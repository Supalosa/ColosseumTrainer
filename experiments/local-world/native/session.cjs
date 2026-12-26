// A running JVM accepts exactly one login. Stage a replacement VM and its
// reset packet before retiring the old clock or writing anything to Java.
const nodeWorker = require('../desktop/node-worker.cjs')

module.exports = function session(send, clock = globalThis, create = nodeWorker) {
  let active, started = false
  function replace() {
    const nativeSession = {}
    if (active) nativeSession.resume = structuredClone(active.nativeSession.snapshot())
    const next = {nativeSession}
    const pending = []
    try {
      next.worker = create('?desktop&waves', {
        nativeSession, performance:clock.performance,
        setTimeout(fn,ms) { next.timer = clock.setTimeout(fn,ms) },
        postMessage(data) {
          if (active === next) send(data)
          else pending.push(data)
        }
      })
      if (!nativeSession.snapshot || pending.length !== (active ? 1 : 2))
        throw Error('Incompatible native worker')
      if (started) next.worker.onmessage({data:'start'})
    } catch (error) {
      clock.clearTimeout(next.timer)
      throw error
    }
    if (active) clock.clearTimeout(active.timer)
    active = next
    for (const frame of pending) send(frame)
    pending.length = 0
  }
  replace()
  return {
    replace,
    message(data) {
      if (data === 'start') started = true
      active.worker.onmessage({data})
    },
    close() { clock.clearTimeout(active.timer) }
  }
}
