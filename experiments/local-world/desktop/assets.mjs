// CheerpJ 5.1, Java 17. Capture cjGetRuntimeResources()['/lt/17/lib/modules']
// after reaching Fortis when updating the runtime. These byte ranges can
// load in parallel instead of waiting for each Java class to request them.
export const preloadResources = {
  '/lt/17/lib/modules': [
    0, 131072, 1572864, 6684672, 6815744, 7602176, 7995392, 8126464,
    8257536, 8912896, 9043968, 10878976, 19529728, 19660800, 20054016, 20971520,
    21233664, 24379392, 24772608, 25952256, 26607616, 28835840, 28966912, 29097984,
    29229056, 29360128, 30146560, 30277632, 30539776, 30670848, 30801920, 30932992,
    31195136, 31326208, 32636928, 33030144, 33161216, 33292288, 33554432, 33947648,
    34603008, 34996224, 38666240, 38928384, 40501248, 40632320, 46792704, 47185920,
    47316992, 47448064,
  ]
}

// Cache complete files and complete pack pages under their content hashes.
// Only the small build manifest needs revalidation on every visit.
const cacheName = 'fortis-desktop-v1'
const key = hash => new URL('/desktop/content/'+hash, location.origin).href
const hex = bytes => Array.from(bytes, b=>b.toString(16).padStart(2,'0')).join('')

async function matches(data,hash) {
  const digest = await crypto.subtle.digest('SHA-256', data)
  return hex(new Uint8Array(digest)) === hash
}

export async function openAssets() {
  const response = await fetch('/desktop/assets.json',{cache:'no-cache'})
  if (!response.ok) throw Error('Missing asset manifest. Run bash desktop/build.sh')
  const {files,pageSize,size,pages,seed} = await response.json()
  const stats = {reused:0, fetched:0, hits:0, misses:0}
  let cache
  function disable(err) {
    console.warn('[assets] Browser storage unavailable, using local files',err)
    cache = null
  }
  try {
    cache = await caches.open(cacheName)
    const keep = new Set([...Object.values(files),...pages].map(key))
    for (const entry of await cache.keys()) {
      if (!keep.has(entry.url)) await cache.delete(entry)
    }
  } catch(err) { disable(err) }

  async function load(path,hash,range) {
    const id = key(hash)
    if (cache) {
      try {
        const saved = await cache.match(id)
        if (saved) {
          const data = await saved.arrayBuffer()
          if (await matches(data,hash)) {
            stats.reused += data.byteLength
            stats.hits++
            return data
          }
          await cache.delete(id)
        }
      } catch(err) { disable(err) }
    }
    const res = await fetch('/'+path,{cache:'no-store',headers:range ? {Range:range} : {}})
    if (res.status !== (range ? 206 : 200)) throw Error(path+' returned HTTP '+res.status)
    const data = await res.arrayBuffer()
    if (!await matches(data,hash)) throw Error(path+' changed. Rebuild desktop and reload.')
    stats.fetched += data.byteLength
    stats.misses++
    if (cache) {
      // CacheStorage cannot store 206 responses directly.
      try { await cache.put(id,new Response(data)) } catch(err) { disable(err) }
    }
    return data
  }

  async function mount() {
    const paths = Object.keys(files)
    const buffers = await Promise.all(paths.map(path => load(path,files[path])))
    return () => {
      for (const [i,path] of paths.entries())
        cheerpOSAddStringFile('/str/'+path.split('/').pop(),new Uint8Array(buffers[i]))
      return paths.filter(p=>p.endsWith('.jar')).map(p=>'/str/'+p.split('/').pop()).join(':')
    }
  }

  async function readPage(index) {
    if (!Number.isInteger(index) || !pages[index]) throw Error('Invalid pack page '+index)
    const start = index*pageSize
    const end = Math.min(start+pageSize,size)-1
    return new Int8Array(await load('desktop/cache.pack',pages[index],'bytes='+start+'-'+end))
  }

  // The client keeps this store under CheerpJ's persistent /files/ mount.
  // Fetch it only when Java reports a missing or changed seed.
  async function readSeed() {
    const response = await fetch('/desktop/cache.seed',{cache:'no-store'})
    if (!response.ok) throw Error('Missing cache.seed')
    const data = await response.arrayBuffer()
    if (!await matches(data,seed)) throw Error('Invalid cache.seed')
    stats.fetched += data.byteLength
    stats.misses++
    return new Int8Array(data)
  }
  return {mount,readPage,stats,pageSize,readSeed,seed}
}
