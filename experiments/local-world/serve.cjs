const express = require('express')
const fs = require('node:fs')
const path = require('node:path')
const app = express()
const out = path.join(__dirname,'out')

// Computer preview can reach localhost even when external scripts are blocked.
const preview = process.argv.includes('--preview')
if (preview && !process.env.CHEERPJ_HOME) {
  const https = require('node:https')
  app.use('/runtime', (req,res) => {
    if (!['GET','HEAD'].includes(req.method) || !/^\/[a-zA-Z0-9_./+-]+$/.test(req.path)
        || req.path.split('/').includes('..')) return res.sendStatus(400)
    // Forward only runtime byte ranges, never browser cookies or credentials.
    const headers = req.headers.range ? {range:req.headers.range} : {}
    const upstream = https.request({
      hostname:'cjrtnc.leaningtech.com', path:'/5.1'+req.path, method:req.method, headers
    }, response => {
      res.status(response.statusCode)
      // Keep CDN directory redirects (e.g. the font directory) inside preview.
      const prefix = 'https://cjrtnc.leaningtech.com/5.1/'
      if (response.headers.location?.startsWith(prefix)) {
        res.set('location','/runtime/'+response.headers.location.slice(prefix.length))
      }
      for (const key of ['content-type','content-length','content-range','accept-ranges','cache-control']) {
        if (response.headers[key]) res.set(key,response.headers[key])
      }
      response.on('error',()=>res.destroy()).pipe(res)
    })
    upstream.setTimeout(60000,()=>upstream.destroy(Error('Runtime download timed out')))
    upstream.on('error',err=>{
      if (!res.destroyed && !res.headersSent) res.status(502).send(err.message)
    })
    res.on('close',()=>upstream.destroy())
    upstream.end()
  })
}

// Optional self-hosted distribution. Fail closed if the requested runtime
// is missing. Only point this at the runtime's public web directory.
if (process.env.CHEERPJ_HOME) {
  const runtime = path.resolve(process.env.CHEERPJ_HOME)
  fs.accessSync(path.join(runtime,'loader.js'))
  app.use('/runtime',express.static(runtime,{index:false}))
}
if (preview || process.env.CHEERPJ_HOME) {
  app.get(['/','/index.html','/native.html','/desktop.html'],(req,res) => {
    const html = fs.readFileSync(path.join(out,req.path==='/desktop.html'?'desktop.html':'native.html'),'utf8')
    res.type('html').send(html
      .replace('https://cjrtnc.leaningtech.com/5.1/loader.js','/runtime/loader.js')
      .replace(' https://cjrtnc.leaningtech.com ', ' '))
  })
}
app.get('/server.js',(req,res,next) => {
  res.set('Content-Security-Policy', "connect-src 'none'; script-src 'self'")
  next()
})
app.use(express.static(out))
const port = preview ? 8129 : 8128
app.listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}/desktop.html`))
