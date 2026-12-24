// Only collect dependencies. Raw map, definitions and model bytes are read by Java.
import { resolve } from 'node:path'
import { writeFileSync } from 'node:fs'

const reader = process.env.OSRS_CACHE_READER_PATH || '../../../osrscachereader'
const { default: RSCache } = await import(resolve(reader, 'src/cacheReader/RSCache.js'))
const cache = new RSCache(resolve(process.argv[2]) + '/')
await cache.onload
const objects = new Set((await cache.getLoc(28, 48)).locations.map(loc => loc.id))
const models = new Set()
for (const id of objects) {
  const { def } = await cache.getFile(2, 6, id)
  for (const model of def.objectModels ?? []) models.add(model)
}
writeFileSync(process.argv[3], [...models].sort((a, b) => a-b).join('\n'))
console.log(`7216: ${objects.size} object definitions, ${models.size} referenced models`)
process.exit(0)
