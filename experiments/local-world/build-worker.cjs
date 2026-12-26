// Compile the sibling SDK's simulation only. No DOM, rendering or audio in the worker.
const path = require('node:path')
const sdk = path.resolve(__dirname, '../../../osrs-sdk')
const esbuild = require(sdk+'/node_modules/esbuild')
const fs = require('node:fs')
const options = {
  entryPoints:['server.ts'], bundle:true, outfile:'out/server.js', platform:'browser',
  tsconfig:sdk+'/tsconfig.json', target:'es2020',
  loader:{'.ogg':'empty','.png':'empty','.jpg':'empty','.svg':'empty'},
  define:{window:'self'},
  plugins:[{name:'headless',setup(build){
    build.onLoad({filter:/[/]DragonClaws[.]ts$/},({path:file})=>({
      loader:'ts', contents:'import {scheduleSound as setTimeout} from '+JSON.stringify(path.resolve('headless.ts'))+';\n'+
        fs.readFileSync(file,'utf8')
    }))
    // Use the same SDK source for trainer and server, excluding the UI,
    // scene renderer from the simulation.
    build.onResolve({filter:/^osrs-sdk$|^\.\/ColosseumRegion$/},()=>({path:path.resolve('desktop/waves-headless.ts')}))
    build.onResolve({filter:/(ColosseumScene|LaserOrbModel|SandPoolModel|SolarFlareModel)$/},()=>({path:path.resolve('headless.ts')}))
    build.onResolve({filter:/\/(TileMarkerModel|BasicModel|CanvasSpriteModel|CacheRenderInstancedModel)$/},()=>({path:path.resolve('headless.ts')}))
    build.onResolve({filter:/\/(Input|Viewport|Trainer|ControlPanelController|XpDropController|MapController|ImageLoader|SoundCache|Button|Assets|CacheRenderModel|GLTFModel|EmptyModel)$/},()=>({path:path.resolve('headless.ts')}))
    build.onResolve({filter:/^\.\.\/content$/},()=>({path:sdk+'/src/content/TileMarker.ts'}))
  }}]
}

async function watch(folder, launch) {
  const {spawn,execFileSync} = require('node:child_process')
  if (launch) folder = execFileSync('wslpath',['-u',folder],{encoding:'utf8'}).trim()
  let child
  const output = path.resolve(folder || '.', 'out/server.js')
  fs.accessSync(output, fs.constants.R_OK)
  options.write = false
  options.plugins.push({name:'publish',setup(build) {
    build.onEnd(result => {
      if (result.errors.length) return
      // Publish complete builds only. The JVM host may read at any instant.
      const tmp = output+'.'+process.pid+'.tmp'
      fs.writeFileSync(tmp,result.outputFiles[0].contents)
      fs.renameSync(tmp,output)
      console.log('[watch] Updated', output)
      if (launch && !child) {
        child = spawn(path.join(folder,'Fortis.exe'),[],{stdio:'inherit'})
        child.on('error',error => console.error(error))
        child.on('close',code => {
          process.exitCode = code ?? 1
          context.dispose()
        })
      }
    })
  }})
  const context = await esbuild.context(options)
  await context.watch()
}
const [, , mode, folder] = process.argv
const task = mode === '--watch' || mode === '--dev' ? watch(folder, mode === '--dev') : esbuild.build(options)
task.catch(error => { console.error(error.message); process.exitCode=1 })
