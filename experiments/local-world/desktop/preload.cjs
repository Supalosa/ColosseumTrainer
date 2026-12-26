// cache.idx contains big-endian (archive << 16 | group, offset, size) records.
// Resolve IDs on every build so neither offsets nor page boundaries are pinned.
module.exports = function preloadPages(index, size, pageSize, {setup,combat}) {
  const pages=new Set(), groups=[]
  select(setup,false)
  select(combat,true)
  return {pages:[...pages],groups}

  function select(selection,client) {
    if (!selection || typeof selection !== 'object' || Array.isArray(selection))
      throw Error('Expected a map of archive IDs to group lists in preload.json')
    if (index.length%12) throw Error('Truncated cache.idx')
    const wanted=new Map()
    for (const [key,groups] of Object.entries(selection)) {
      const archive=Number(key)
      if (!Number.isInteger(archive) || String(archive)!==key || archive<0 || archive>255 ||
          !(groups==='all' || Array.isArray(groups) && groups.every(g=>Number.isInteger(g) && g>=0 && g<=65535)))
        throw Error('Invalid preload.json entry for archive '+key)
      if (client && (archive>22 || groups==='all'))
        throw Error('Combat preloading requires explicit groups in archives 0–22')
      wanted.set(archive,groups==='all'?null:new Set(groups))
    }
    for (let pos=0;pos<index.length;pos+=12) {
      const id=index.readUInt32BE(pos), archive=id>>>16, group=id&65535
      const ids=wanted.get(archive)
      if (ids===undefined || (ids && !ids.delete(group))) continue
      if (client) groups.push(id)
      const offset=index.readUInt32BE(pos+4), length=index.readUInt32BE(pos+8)
      if (!length || offset+length>size) throw Error('Invalid pack span for '+archive+'/'+group)
      for (let i=Math.floor(offset/pageSize);i*pageSize<offset+length;i++) pages.add(i)
    }
    for(const [archive,groups] of wanted) {
      if(groups?.size) console.warn('Skipping unavailable preload groups in archive '+archive, [...groups])
    }
  }
}
