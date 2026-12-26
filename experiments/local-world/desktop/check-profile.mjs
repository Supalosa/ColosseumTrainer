import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fortisPreset} from './preset.mjs'
import {readProfile,suggested,available} from './profile.mjs'

const catalog = JSON.parse(readFileSync(new URL('../out/desktop/plugins.json',import.meta.url)))
const sample = String.raw`# RuneLite
runelite.cameraplugin=true
zoom.invertYaw=false
zoom.invertYaw=tr\
  ue
zoom.outerLimit=401
zoom.controlFunction=UNKNOWN
zoom.unknown=true
runelite.gpuplugin=false
runelite.statusbarsplugin=true
runelite.bankplugin=true
keyremapping.f1=70\:64
keyremapping.f2=broken
tileindicators.highlightCurrentColor=-12345
tileindicators.highlightCurrentTile=\u0074rue
rsprofile.player.displayName=Test
notes.notes=private`
const lite = readProfile(sample,catalog,'lite')
assert.equal(lite.ignored,7)
assert.equal(lite.plugins.length,5)
assert.equal(available('Status Bars',catalog,'lite'),false)
assert.equal(suggested('Bank',catalog,'full'),false)
assert.equal(suggested('Stretched Mode',catalog,'lite'),true)
assert.equal(suggested('Animation Smoothing',catalog,'lite'),true)
for (const enabled of ['true','false']) {
  assert.deepEqual(readProfile('runelite.animationsmoothingplugin='+enabled,catalog,'lite').plugins,[
    {name:'Animation Smoothing',entries:[['runelite','animationsmoothingplugin',enabled]]}
  ])
}
assert.deepEqual(lite.plugins.filter(p=>suggested(p.name,catalog,'lite')),[
  {name:'Camera',entries:[['runelite','cameraplugin','true'],['zoom','invertYaw','true']]},
  {name:'Key Remapping',entries:[['keyremapping','f1','70:64']]},
  {name:'Tile Indicators',entries:[['tileindicators','highlightCurrentColor','-12345'],['tileindicators','highlightCurrentTile','true']]}
])
assert.equal(readProfile(sample,catalog,'combat').plugins.length,5)
assert.equal(readProfile(sample,catalog,'full').plugins.length,5)
const extended = String.raw`inventorytags.item_22=Group 1
inventorytags.item_23=Group 1
inventorytags.groupColor1=-65536
inventorytags.tag_23={"color"\:"#FF00FF00"}
inventorytags.tag_24=invalid
groundMarker.region_7216=[{"regionId"\:7216,"regionX"\:2,"regionY"\:7,"z"\:0,"color"\:"#FFFFFFFF"},{"regionId"\:7217,"regionX"\:2,"regionY"\:7,"z"\:0}]
groundMarker.region_7217=[]
npcindicators.npcToHighlight=Jaguar Warrior, Manticore
gpu.drawDistance=45
gpu.numThreads=3
gpu.expandedMapLoadingChunks=2
gpu.fpsTarget=-3
runelite.gpuplugin=false
runelite.externalPlugins=private
runelite.bankplugin=true
BetterNpcHighlight.tileNames=Manticore
BetterNpcHighlight.secret=private
ColosseumHPTracker.showVenatorBounce=true
fortiscolosseum.wavesOverlayShowModifierSpawns=true
fortiscolosseum.splitsLivesplitPort=1234
CustomizableXPDrops.xpDropColor=-1
radiusmarkers.markers=[{"spawnX"\:1800,"spawnY"\:3080,"z"\:0,"name"\:"Pillar"},{"spawnX"\:10,"spawnY"\:20,"z"\:0}]`
const plugins = readProfile(extended,catalog,'full').plugins
assert.deepEqual(plugins.map(p=>p.name),['Bank','Better NPC Highlight','Colosseum HP Tracker','Customizable XP Drops',
  'Fortis Colosseum','GPU','Ground Markers','Inventory Tags','NPC Indicators','Radius Markers'])
const settings = Object.fromEntries(plugins.flatMap(p=>p.entries.map(([g,k,v])=>[g+'.'+k,v])))
assert.equal(Object.keys(settings).length,11)
assert.equal(JSON.parse(settings['inventorytags.tag_22']).color,'#FFFF0000')
assert.equal(JSON.parse(settings['inventorytags.tag_23']).color,'#FF00FF00')
assert.equal(JSON.parse(settings['groundMarker.region_7216']).length,1)
assert.equal(JSON.parse(settings['radiusmarkers.markers']).length,1)
assert.deepEqual(readProfile(extended,catalog,'none').plugins,[{name:'GPU',entries:[['gpu','drawDistance','45']]}])
const preset = Object.fromEntries(fortisPreset('seer').map(([group,key,value])=>[group+'.'+key,value]))
assert.equal(preset['npcindicators.npcToHighlight'].split(',').length,10)
assert.equal(preset['npcindicators.highlightTrueTile'],'true')
assert.match(preset['hotkeyablemenuswaps.customSwaps'],/warband seer\*$/)
console.log('Profile filtering passed')
