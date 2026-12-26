// Run the existing browser worker on Node's real clock. Only worker messages
// go over the pipes. The JVM loads the client, cache and OpenGL directly.
const fs = require('node:fs')
const path = require('node:path')
const session = require('./session.cjs')
const {spawn} = require('node:child_process')
const readline = require('node:readline')
const out = path.resolve(__dirname,'../out')
const repo = process.env.RUNELITE_REPO || path.resolve(__dirname,'../../../.cache-render/runelite-repository2')
const read = file => fs.readFileSync(path.join(out,file),'utf8')
const args = process.argv.slice(2)
const benchmark = args.includes('--benchmark')
const lite = args.includes('--lite')
const uncapped = args.includes('--uncapped')
if ((uncapped && !benchmark) || args.some(a=>!['--lite','--benchmark','--uncapped'].includes(a)))
  throw Error('Usage: native/run.sh [--lite] [--benchmark [--uncapped]]')
const platform = process.platform === 'win32' ? 'windows' : 'linux'
const jars = read('desktop/jars.txt').trim().split(/\r?\n/)
  .map(file => path.join(out,file))
for (const lib of ['lwjgl','lwjgl-opengl'])
  jars.push(path.join(repo,lib+'-3.3.2-natives-'+platform+'.jar'))
for (const file of [...jars,'desktop/cache.idx','desktop/cache.pack','native/NativeLauncher.class','server.js','arena.js'].map(f=>path.resolve(out,f)))
  fs.accessSync(file,fs.constants.R_OK)
const bundled = path.join(process.env.LOCALAPPDATA || '', 'RuneLite/jre/bin/java.exe')
const java = process.env.FORTIS_JAVA || (process.env.JAVA_HOME && path.join(process.env.JAVA_HOME,'bin/java'))
  || (platform==='windows' && fs.existsSync(bundled) ? bundled : 'java')
console.log('[native]',java, lite?'Lite':'Full', benchmark?(uncapped?'uncapped benchmark':'default benchmark'):'interactive')
const child = spawn(java,[
  '-Dfile.encoding=UTF-8','-Dflatlaf.useNativeLibrary=false','-Dfortis.uncapped='+uncapped,
  '-Dfortis.profile=true','-Dfortis.lite='+lite,'-Dfortis.benchmark='+benchmark,
  '-cp',[path.join(out,'native'),...jars].join(path.delimiter),'NativeLauncher',path.join(out,'desktop')
],{stdio:['pipe','pipe','inherit']})
const worker = session(data => child.stdin.write(Buffer.from(data).toString('base64')+'\n'))
const bundle = path.join(out,'server.js')
// Polling also observes WSL writes to Windows files and atomic renames.
if (!benchmark) fs.watchFile(bundle,{interval:250,persistent:false}, stat => {
  if (!stat.size) return
  try {
    worker.replace()
    console.log('[native] Reloaded game logic. Encounter reset.')
  } catch (error) {
    console.error('[native] Reload failed. Keeping current game.',error)
  }
})
child.on('error',error=>{
  console.error('Unable to start Java. Set FORTIS_JAVA to the Java executable.',error.message)
  process.exitCode=1
})
child.on('exit', code => { fs.unwatchFile(bundle); worker.close(); process.exitCode=code ?? 1 })
child.stdin.on('error', err => { if (err.code!=='EPIPE') throw err })
readline.createInterface({input:child.stdout}).on('line',line=>{
  if (line.startsWith('@worker ')) worker.message(JSON.parse(line.slice(8)))
  else console.log(line)
})
