// Content keys survive rebuilds of unrelated files (including start.jar).
const fs = require('node:fs')
const {createHash} = require('node:crypto')
const digest = data => createHash('sha256').update(data).digest('hex')
const jars = fs.readFileSync('desktop/jars.txt','utf8').trim().split('\n')
const files = {}
for (const path of [...jars, 'desktop/cache.idx'])
  files[path] = digest(fs.readFileSync(path))

// Hash independent ranges so a cold start need not fetch the entire pack.
const pageSize = 256 * 1024
const pack = fs.openSync('desktop/cache.pack','r')
const size = fs.fstatSync(pack).size
const pages = []
const buf = Buffer.allocUnsafe(pageSize)
for (let offset=0; offset<size; offset+=pageSize) {
  const length = Math.min(pageSize,size-offset)
  if (fs.readSync(pack,buf,0,length,offset)!==length) throw Error('Short cache.pack read')
  pages.push(digest(buf.subarray(0,length)))
}
fs.closeSync(pack)
const preload = require('./preload.cjs')(fs.readFileSync('desktop/cache.idx'),size,pageSize,require('./preload.json'))
const seed = digest(fs.readFileSync('desktop/cache.seed'))
fs.writeFileSync('desktop/assets.tmp', JSON.stringify({files,pageSize,size,pages,seed,preload}))
fs.renameSync('desktop/assets.tmp','desktop/assets.json')
