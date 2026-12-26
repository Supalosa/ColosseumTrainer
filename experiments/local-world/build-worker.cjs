// Compile the sibling SDK's simulation only. No DOM, rendering or audio in the worker.
const path = require('node:path')
const sdk = path.resolve(__dirname, '../../../osrs-sdk')
const esbuild = require(require.resolve('esbuild',{paths:[sdk]}))
const fs = require('node:fs')
// The caller owns its output tree. Never write into a consuming submodule.
function buildOptions(output) {
  return {
    absWorkingDir:__dirname,
    entryPoints:['server.ts'], bundle:true, outfile:output, platform:'browser',
    tsconfig:sdk+'/tsconfig.json', target:'es2020',
    loader:{'.ogg':'empty','.png':'empty','.jpg':'empty','.svg':'empty'},
    define:{window:'self'},
    plugins:[{name:'headless',setup(build){
      build.onLoad({filter:/[/]DragonClaws[.]ts$/},({path:file})=>({
        loader:'ts', contents:'import {scheduleSound as setTimeout} from '+JSON.stringify(path.join(__dirname,'headless.ts'))+';\n'+
          fs.readFileSync(file,'utf8')
      }))
      // Use the same SDK source for trainer and server, excluding the UI,
      // scene renderer from the simulation.
      build.onResolve({filter:/^osrs-sdk$|^\.\/ColosseumRegion$/},()=>({path:path.join(__dirname,'simulation/waves-headless.ts')}))
      build.onResolve({filter:/(ColosseumScene|LaserOrbModel|SandPoolModel|SolarFlareModel)$/},()=>({path:path.join(__dirname,'headless.ts')}))
      build.onResolve({filter:/\/(TileMarkerModel|BasicModel|CanvasSpriteModel|CacheRenderInstancedModel)$/},()=>({path:path.join(__dirname,'headless.ts')}))
      build.onResolve({filter:/\/(Input|Viewport|Trainer|ControlPanelController|XpDropController|MapController|ImageLoader|SoundCache|Button|Assets|CacheRenderModel|GLTFModel|EmptyModel)$/},()=>({path:path.join(__dirname,'headless.ts')}))
      build.onResolve({filter:/^\.\.\/content$/},()=>({path:sdk+'/src/content/TileMarker.ts'}))
    }}]
  }
}

async function buildWorker(dir = path.join(__dirname,'out')) {
  fs.mkdirSync(dir,{recursive:true})
  fs.copyFileSync(path.join(__dirname,'arena.js'),path.join(dir,'arena.js'))
  await esbuild.build(buildOptions(path.join(dir,'server.js')))
}

module.exports = {buildWorker,buildOptions}
if (require.main===module) {
  buildWorker(process.argv[2] && path.resolve(process.argv[2])).catch(error=>{
    console.error(error.message)
    process.exitCode=1
  })
}
