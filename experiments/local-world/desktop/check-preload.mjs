import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import resolvePages from './preload.cjs'
import {openAssets} from './assets.mjs'

const index=Buffer.alloc(36)
;[5<<16|3,2,4, 5<<16|4,6,2, 7<<16|8,8,4].forEach((n,i)=>index.writeUInt32BE(n,i*4))
const plan=resolvePages(index,12,4,{setup:{5:'all'},combat:{7:[8,8]}})
assert.deepEqual(plan,{pages:[0,1,2],groups:[7<<16|8]})
assert.deepEqual(resolvePages(index,12,4,{setup:{5:[4]},combat:{}}).pages,[1])
assert.throws(()=>resolvePages(index,12,4,{setup:{5:[-1]},combat:{}}))
assert.throws(()=>resolvePages(index,12,4,{setup:{},combat:{7:'all'}}))
assert.throws(()=>resolvePages(index,11,4,{setup:{7:[8]},combat:{}}))

const data=['abcd','efgh','ijkl']
const pages=data.map(bytes=>createHash('sha256').update(bytes).digest('hex'))
const saved=new Map()
globalThis.location=new URL('http://localhost/')
globalThis.caches={open:async()=>({
  keys:async()=>[],match:async key=>saved.get(key)?.clone(),
  put:async (key,r)=>saved.set(key,r)
})}
const calls=[0,0,0]
globalThis.fetch=async (url,opts)=>{
  if (url==='/desktop/assets.json')
    return Response.json({files:{},pages,size:12,pageSize:4,preload:plan})
  assert.equal(url,'/desktop/cache.pack')
  const i=Number(opts.headers.Range.match(/bytes=(\d+)-/)[1])/4
  calls[i]++
  return new Response(i===2 && calls[i]===1?'bad!':data[i],{status:206})
}
const assets=await openAssets()
const events=[]
const warming=assets.warmPages(s=>events.push({...s}))
const concurrent=assets.readPage(0)
await warming
assert.equal(Buffer.from(await concurrent).toString(),'abcd')
assert.ok(assets.readPage(1) instanceof Int8Array)
assert.deepEqual(events.at(-1),{total:3,done:3,failed:1})
assert.equal(Buffer.from(await assets.readPage(2)).toString(),'ijkl')
const reload=await openAssets()
await reload.warmPages(()=>{})
assert.equal(reload.stats.hits,3)
assert.deepEqual(calls,[1,1,2])
console.log('Preload selection, concurrent reads, integrity retry and reload passed')
