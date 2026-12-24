// Compile the sibling SDK's simulation only. No DOM, rendering or audio in the worker.
const path = require('node:path')
const sdk = path.resolve(__dirname, '../../../osrs-sdk')
const esbuild = require(sdk+'/node_modules/esbuild')
esbuild.build({
  entryPoints:['server.ts'], bundle:true, outfile:'out/server.js', platform:'browser',
  tsconfig:sdk+'/tsconfig.json', target:'es2020',
  loader:{'.ogg':'empty','.png':'empty','.jpg':'empty','.svg':'empty'},
  define:{window:'self'},
  plugins:[{name:'headless',setup(build){
    build.onLoad({filter:/[/]DragonClaws[.]ts$/},({path:file})=>({
      loader:'ts', contents:'import {scheduleSound as setTimeout} from '+JSON.stringify(path.resolve('headless.ts'))+';\n'+
        require('node:fs').readFileSync(file,'utf8')
    }))
    // Use the same SDK source for trainer and server, excluding the UI,
    // scene renderer and separate Sol encounter from the simulation.
    build.onResolve({filter:/^osrs-sdk$|^\.\/ColosseumRegion$/},()=>({path:path.resolve('desktop/waves-headless.ts')}))
    build.onResolve({filter:/^\.\/(ColosseumScene|SolHeredit)$/},()=>({path:path.resolve('headless.ts')}))
    build.onResolve({filter:/\/(TileMarkerModel|BasicModel|CanvasSpriteModel|CacheRenderInstancedModel)$/},()=>({path:path.resolve('headless.ts')}))
    build.onResolve({filter:/\/(Input|Viewport|Trainer|ControlPanelController|XpDropController|MapController|ImageLoader|SoundCache|Button|Assets|CacheRenderModel|GLTFModel|EmptyModel)$/},()=>({path:path.resolve('headless.ts')}))
    build.onResolve({filter:/^\.\.\/content$/},()=>({path:sdk+'/src/content/TileMarker.ts'}))
  }}]
}).catch(()=>process.exitCode=1)
