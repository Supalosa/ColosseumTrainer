const express = require('express')
const fs = require('node:fs')
const path = require('node:path')
const app = express()
const out = path.join(__dirname,'out')

// Optional self-hosted distribution. Fail closed if the requested runtime
// is missing. Only point this at the runtime's public web directory.
if (process.env.CHEERPJ_HOME) {
  const runtime = path.resolve(process.env.CHEERPJ_HOME)
  fs.accessSync(path.join(runtime,'loader.js'))
  app.use('/runtime',express.static(runtime,{index:false}))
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
app.listen(8128, '127.0.0.1', () => console.log('http://127.0.0.1:8128/'))
