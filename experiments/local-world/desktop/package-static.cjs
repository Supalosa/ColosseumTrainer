// Package only the browser build. out/ also holds unrelated native builds.
const fs = require('node:fs')
const path = require('node:path')
const {createHash} = require('node:crypto')
const assert = require('node:assert/strict')
const source = path.resolve(__dirname,'../out')
const dest = path.resolve(__dirname,'../../../dist-runelite')
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const read = name => fs.readFileSync(path.join(source,name))
const manifest = JSON.parse(read('desktop/assets.json'))
const staging = fs.mkdtempSync(path.join(path.dirname(dest),'dist-runelite.tmp-'))
let count = 0

function write(name,data) {
  const target = path.join(staging,name)
  assert(target.startsWith(staging+path.sep))
  assert(Buffer.byteLength(data)<=25*1024*1024,'Exceeds Pages file limit: '+name)
  fs.mkdirSync(path.dirname(target),{recursive:true})
  fs.writeFileSync(target,data)
  count++
}

function packageSite() {
  // CheerpJ requires Range for /app files. Mount the graphics libraries
  // alongside the JARs on /str so a plain static server is sufficient.
  const html = read('desktop.html').toString().replaceAll('/app/wasm/','/str/')
  write('index.html',html)
  write('desktop.html',html)
  for (const name of ['server.js','arena.js']) write(name,read(name))
  for (const [name,hash] of Object.entries(manifest.files)) {
    const data = read(name)
    assert.equal(digest(data),hash,'Stale manifest for '+name)
    write(name,data)
  }
  for (const dir of ['desktop','desktop/layouts','desktop/tabs','desktop/xp','wasm']) {
    for (const file of fs.readdirSync(path.join(source,dir))) {
      if (!/\.(mjs|css|png|so)$/.test(file) && file!=='plugins.json') continue
      const name = dir+'/'+file
      const data = read(name)
      if (dir==='wasm') manifest.files[name] = digest(data)
      write(name,data)
    }
  }

  const {pages,pageSize,size} = manifest
  assert.equal(fs.statSync(path.join(source,'desktop/cache.pack')).size,size)
  assert.equal(pages.length,Math.ceil(size/pageSize))
  const fd = fs.openSync(path.join(source,'desktop/cache.pack'),'r')
  try {
    const buffer = Buffer.alloc(pageSize)
    for (const [i,hash] of pages.entries()) {
      const offset = i*pageSize
      const page = buffer.subarray(0,Math.min(pageSize,size-offset))
      assert.equal(fs.readSync(fd,page,0,page.length,offset),page.length)
      assert.equal(digest(page),hash,'Stale manifest for page '+i)
      write('cache/pages/'+hash+'.bin',page)
    }
  } finally { fs.closeSync(fd) }

  const seed = read('desktop/cache.seed')
  assert.equal(digest(seed),manifest.seed,'Stale seed manifest')
  const seedParts = []
  const partSize = 16*1024*1024
  for (let i=0;i<seed.length;i+=partSize) {
    const part = seed.subarray(i,i+partSize)
    const hash = digest(part)
    write('cache/seed/'+hash+'.bin',part)
    seedParts.push(hash)
  }
  manifest.chunks = {seedParts,seedSize:seed.length}
  write('desktop/assets.json',JSON.stringify(manifest))
  write('_headers',`/cache/*
  Cache-Control: public, max-age=31536000, immutable
/server.js
  Content-Security-Policy: connect-src 'none'; script-src 'self'
`)
  assert(count<=20000,'Exceeds Pages free plan file limit')
  // Replace only a previous package, after every input has been checked.
  if (fs.existsSync(dest)) {
    assert(fs.existsSync(path.join(dest,'desktop/assets.json')),'Unrecognized output directory '+dest)
    fs.rmSync(dest,{recursive:true})
  }
  fs.renameSync(staging,dest)
  console.log('Packaged '+pages.length+' cache pages and '+seedParts.length+' seed parts in '+dest)
}
try { packageSite() }
finally { fs.rmSync(staging,{recursive:true,force:true}) }
