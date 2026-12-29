// Every roll in the worker comes from one seeded generator, so a seed plus the
// messages the worker received reproduce a fight. server.ts imports this module
// first, because SDK items take serial numbers from Math.random while modules load.

// sfc32: 128-bit state, plain 32-bit integer arithmetic, identical in every engine.
function sfc32(seed:number) {
  let a = 0x9e3779b9, b = 0x243f6a88, c = 0xb7e15162, d = seed >>> 0
  const next = () => {
    const t = (a + b | 0) + d | 0
    d = d + 1 | 0
    a = b ^ b >>> 9
    b = c + (c << 3) | 0
    c = (c << 21 | c >>> 11) + t | 0
    return (t >>> 0) / 4294967296
  }
  for (let i = 0; i < 15; i++) next()
  return next
}

let next = sfc32(0)
let current = 0
export function reseed(seed:number) {
  current = seed >>> 0
  next = sfc32(current)
}
export function randomSeed() {
  return self.crypto?.getRandomValues(new Uint32Array(1))[0] ?? Math.floor(Math.random()*2**32)
}
export const seed = () => current

// A replay passes its seed in the worker URL. Live play draws a fresh one.
const param = new URLSearchParams(self.location?.search).get('seed')
const requested = param === null || param === '' ? NaN : Number(param)
reseed(Number.isInteger(requested) && requested >= 0 && requested < 2**32 ? requested : randomSeed())
Math.random = () => next()
