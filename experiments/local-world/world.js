importScripts('arena.js')
let tick = 0, hp = 100, action
let [x, z] = self.spawn
let path = []

function route(target) {
  const visited = new Set([[x,z].join(',')])
  const queue = [{ a: x, b: z, steps: [] }]
  for (const { a, b, steps } of queue) {
    if (a === target[0] && b === target[1]) return steps
    for (const [dx, dz] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1],[1,-1],[-1,1]]) {
      const i = a+dx, j = b+dz
      const key = [i,j].join(',')
      if (visited.has(key) || !walkable(i,j)) continue
      if (dx && dz && (!walkable(i,b) || !walkable(a,j))) continue
      visited.add(key)
      queue.push({ a: i, b: j, steps: [...steps, [i,j]] })
    }
  }
  return []
}

onmessage = ({data}) => {
  if (data.target) path = route(data.target)
  else action = data
}

setInterval(() => {
  if (action === 'hit') hp = Math.max(0, hp-12)
  if (action === 'heal') hp = Math.min(100, hp+20)
  action = undefined
  if (path.length) [x,z] = path.shift()
  postMessage({tick: ++tick, hp, x, z})
}, 600)
