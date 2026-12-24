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
    build.onResolve({filter:/\/(Input|Viewport|Trainer|ControlPanelController|XpDropController|MapController|ImageLoader|SoundCache|LoadoutRegistry|Button|Assets|CacheRenderModel|GLTFModel|EmptyModel)$/},()=>({path:path.resolve('headless.ts')}))
    build.onResolve({filter:/^\.\.\/content$/},()=>({path:sdk+'/src/content/TileMarker.ts'}))
  }}]
}).catch(()=>process.exitCode=1)
