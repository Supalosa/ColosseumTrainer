// Run the production worker without a browser. The caller supplies the clock
// and the outbound message handler for either live play or deterministic tests.
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const read = file => fs.readFileSync(path.join(__dirname,'../out',file),'utf8')

module.exports = function nodeWorker(search, {postMessage, setTimeout, performance, session}) {
  const worker = vm.createContext({
    URL, URLSearchParams, TextEncoder, TextDecoder, crypto, btoa, atob, CompressionStream, DecompressionStream, location:new URL('http://127.0.0.1/server.js'+search),
    navigator:{userAgent:'offline'}, Math:Object.create(Math),
    performance, postMessage, setTimeout, session,
    importScripts(file) {
      if (file !== 'arena.js') throw Error('Unexpected worker dependency '+file)
      vm.runInContext(read(file),worker)
    }
  })
  worker.self = worker
  vm.runInContext(read('server.js'),worker)
  return worker
}
