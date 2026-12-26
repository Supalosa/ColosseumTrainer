// RuneLite writes UTF-8 java.util.Properties. Keep file contents out of the
// DOM and return only typed settings declared by the current client build.
function unescapeProperty(text) {
  return text.replace(/\\(u[\da-fA-F]{4}|.)/g, (_, code) => {
    if (code.length === 5) return String.fromCharCode(parseInt(code.slice(1),16))
    return ({t:'\t', r:'\r', n:'\n', f:'\f'})[code] ?? code
  })
}

const recommended = new Set([
  'Anti Drag','Camera','Key Remapping','Menu Entry Swapper','Minimap','Mouse Tooltips',
  'Entity Hider','Ground Markers','Interact Highlight','NPC Indicators','Opponent Information','Tile Indicators',
  'Boosts Information','Metronome','Prayer','Regeneration Meter','Run Energy','Special Attack Counter',
  'Status Bars','Timers & Buffs','XP Drop','Inventory Grid','Inventory Tags','Item Stats','Item Charges',
  'Animation Smoothing','FPS Control','Interface Styles','Low Detail','Stretched Mode','GPU'
])

// Plugin Hub preferences can be staged before installation. Never copy
// externalPlugins, arbitrary group keys, file paths or network endpoints.
const hub = [
  ['Custom Menu Swaps','hotkeyablemenuswaps','hotkeyablemenuswapsplugin','customSwaps'],
  ['Customizable XP Drops','CustomizableXPDrops','customizablexpdropsplugin',
    `xDirection yDirection useXpTracker iconSizeOverride predictedHitIcon xpTrackerOverlayPriority1
    xpTrackerBorderColor showXpTrackerProgressBar xpTrackerSkill xpDropColorMage xpTrackerClientTicksToLinger
    xpDropOverlayPriority1 xpTrackerHideVanilla useCustomizableXpDrops fadeOut attachToPlayer attachToOffsetX
    attachToOffsetY xpDropBackground xpDropCenterOn xpTrackerProgressBarHeight xpTrackerColor xpTrackerFadeOut
    attachToTarget xpTrackerBackground xpMultiplier iconOverride xpDropColorRange xpDropsHideVanilla
    predictedHitColorOverride yPixelsPerSecond xpDropColor grouped xPixelsPerSecond xpTrackerIconSizeOverride
    showIcons predictedHitColor showPredictedHit showFakeIcon xpDropColorMelee xpDropForceCentered groupedDelay
    framesPerDrop neverGroupPredictedHit showIconsXpTracker`],
  ['Colosseum HP Tracker','ColosseumHPTracker','colosseumhptrackerplugin',
    `overlayFontSize recolorMenu equilibriumRelic showVenatorBounce overlayFontWeight showPillarHp
    spellbookWarning spellbookCheck fontBackground spellbookColor overlayFontType xpMultiplier hpFontAlpha
    highlightDeadColor fillDeadColor highlightAliveColor showHp venatorBounceLineColor tileLines highlightThiCC
    fillAliveColor antiAlias venatorBounceFillColor hideDead dynamicHpColor highlightStyle lagProtection`],
  ['Better NPC Highlight','BetterNpcHighlight','betternpchighlightplugin',
    `respawnFillColor respawnTimerColor respawnOutlineColor respawnTimer respawnTileWidth highlightPets
    highlightMenuNames highlightMenuNamesLevel tagStyleMode tagStyleModeSet drawBeneath drawBeneathLimit
    fontBackground globalTileColor globalFillColor useGlobalTileColor outlineFeather ignoreDeadNpcs
    npcMinimapMode turboHighlight renderDistance presetColorAmount`],
  ['Fortis Colosseum','fortiscolosseum','fortiscolosseumplugin',
    `wavesOverlayNames wavesOverlayShowModifierSpawns modifiersOverlayEnabled lootInterfaceShowTotal
    splitsTimerMode modifiersOverlayStyle splitsOverlayLines volatilityReminder wavesOverlayMode
    splitsOverlayShowTotal lootInterfaceHidePreviousWaves modifiersOverlayOrientation losLinksEnabled
    modifiersNamesOnSelectWidget splitsOverlayMode lootInterfaceHideNextWave`],
  ['Radius Markers','radiusmarkers','radiusmarkerplugin',
    `showWorldMap showMinimap hideNavButton borderWidth defaultColourSpawn`]
]
export const hubNames = new Set(hub.map(([name])=>name))

export function available(name,catalog,mode) {
  if (mode==='none') return name==='GPU'
  return hubNames.has(name) || name==='Stretched Mode' || mode==='full' ||
    catalog[name]?.mode==='lite' || catalog[name]?.mode===mode
}

export function suggested(name,catalog,mode) {
  return (recommended.has(name) || hubNames.has(name)) && available(name,catalog,mode)
}

function addHub(allowed) {
  for (const [name,group,toggle,fields] of hub) {
    allowed.set('runelite.'+toggle,{name,type:'boolean'})
    const add = (field,type='preference')=>allowed.set(group+'.'+field,{name,type})
    for (const field of fields.split(/\s+/)) add(field)
    if (group==='hotkeyablemenuswaps') add('customSwaps','swapRules')
    if (group==='BetterNpcHighlight') {
      for (const style of ['swTile','swTrueTile','tile','trueTile','hull','clickbox','outline','area']) {
        for (const suffix of ['Color','FillColor','Highlight','Lines','AA','Width','UseGlobalColor','Rave','RaveSpeed']) add(style+suffix)
        for (const suffix of ['Names','Ids']) add(style+suffix,'npcList')
      }
      for (let i=1;i<=5;i++) {
        add('presetColor'+i,'Color')
        add('presetFillColor'+i,'Color')
      }
    }
    if (group==='radiusmarkers') {
      for (const kind of ['Max','Interaction','RetreatInteraction','Attack','Wander','Hunt','Aggression']) {
        add('include'+kind+'Range','boolean')
        add('defaultColour'+kind,'Color')
        add('defaultRadius'+kind,{min:0,max:128})
      }
      add('markers','radius')
    }
  }
}

const colour = value => typeof value==='string' && /^#[a-f\d]{8}$/i.test(value)
const coordinate = (n,max)=>Number.isInteger(n) && n>=0 && n<=max
const fortisRegion = 7216
function markers(value,radius) {
  const points = JSON.parse(value)
  if (!Array.isArray(points)) return
  const result = []
  for (const point of points) {
    if (!point || !coordinate(point.z,3)) continue
    if (radius) {
      const {spawnX,spawnY} = point
      if (!coordinate(spawnX,16383) || !coordinate(spawnY,16383) || (spawnX>>6)*256+(spawnY>>6)!==fortisRegion) continue
      const marker = {spawnX,spawnY,z:point.z}
      for (const [field,v] of Object.entries(point)) {
        if (field==='name' && typeof v==='string' && v.length<=160 ||
            field==='attackType' && typeof v==='string' && /^[A-Z_]{1,32}$/.test(v) ||
            /^(id|npcId)$/.test(field) && Number.isInteger(v) ||
            /^(visible|collapsed|[a-zA-Z]+Visible)$/.test(field) && typeof v==='boolean' ||
            /^[a-zA-Z]+Colour$/.test(field) && colour(v) ||
            /^[a-zA-Z]+Radius$/.test(field) && coordinate(v,128)) marker[field]=v
      }
      result.push(marker)
    } else {
      const {regionId,regionX,regionY,z,color,label} = point
      if (regionId!==fortisRegion || !coordinate(regionX,63) || !coordinate(regionY,63)) continue
      const marker = {regionId,regionX,regionY,z}
      if (colour(color)) marker.color=color
      if (typeof label==='string' && label.length<=160) marker.label=label
      result.push(marker)
    }
  }
  if (result.length) return JSON.stringify(result)
}

// RuneLite 1.13 reads tag_<item> JSON. Older exports store Group N
// references and a shared signed ARGB palette in arbitrary file order.
function inventoryTag(value,palette) {
  if (/^Group [1-6]$/.test(value)) {
    const argb = palette.get(value.at(-1))
    if (argb!==undefined) return JSON.stringify({color:'#'+(Number(argb)>>>0).toString(16).padStart(8,'0').toUpperCase()})
  } else {
    const tag = JSON.parse(value)
    if (colour(tag?.color)) return JSON.stringify({color:tag.color})
  }
}

function valid(value, type) {
  if (type === 'swapRules') return value.length<=32768 && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)
  if (type === 'npcList') return value.length<=65536 && !/[\x00-\x08\x0b-\x1f]/.test(value.replaceAll('\r',''))
  if (type === 'borderWidth') return /^\d+(\.\d+)?$/.test(value) && +value<=20
  if (type === 'preference') return /^(true|false|[A-Z][A-Z_0-9]{0,63})$/.test(value) ||
    /^-?\d+(\.\d+)?$/.test(value) && Math.abs(+value)<=2147483648 ||
    /^\[(?:"[A-Z_0-9]+"(?:,"[A-Z_0-9]+")*)?\]$/.test(value)
  if (type === 'boolean') return value === 'true' || value === 'false'
  if (Array.isArray(type)) return type.includes(value)
  if (type === 'Keybind' || type === 'ModifierlessKeybind') return /^-?\d{1,8}:\d{1,8}$/.test(value)
  return /^-?\d+$/.test(value) && +value >= (type.min ?? -2147483648) && +value <= (type.max ?? 2147483647)
}

export function readProfile(text, catalog, mode) {
  const allowed = new Map()
  for (const [name, plugin] of Object.entries(catalog)) {
    if (mode==='none' && name!=='GPU') continue
    for (const [key,type] of Object.entries(plugin.keys)) allowed.set(key,{name,type})
  }
  if (mode!=='none') addHub(allowed)
  allowed.set('npcindicators.npcToHighlight',{name:'NPC Indicators',type:'npcList'})
  allowed.set('groundMarker.region_'+fortisRegion,{name:'Ground Markers',type:'ground'})
  const palette = new Map()
  const raw = new Map()
  const groups = new Map()
  let ignored = 0
  const lines = text.split(/\r\n?|\n/)
  for (let i=0; i<lines.length; i++) {
    let line = lines[i].trimStart()
    if (!line || /^[#!]/.test(line)) continue
    while (line.endsWith('\\') && line.length < 65536 && i+1 < lines.length) {
      let end = line.length
      while (line[end-1] === '\\') end--
      if ((line.length-end)%2 === 0) break
      line = line.slice(0,-1) + lines[++i].trimStart()
    }
    const match = /^([^\s:=]+)\s*[:=]\s*(.*)$/.exec(line)
    if (!match) { ignored++; continue }
    const key = unescapeProperty(match[1])
    const group = /^inventorytags\.groupColor([1-6])$/.exec(key)
    const item = /^inventorytags\.(?:item|tag)_\d{1,6}$/.test(key)
    if (!group && !item && !allowed.has(key)) { ignored++; continue }
    const value = unescapeProperty(match[2])
    if (group && valid(value,'Color')) palette.set(group[1],value)
    else if (!group) raw.set(key,value)
    else ignored++
  }
  for (let [key,value] of raw) {
    const plugin = allowed.get(key) ?? {name:'Inventory Tags',type:'tag'}
    if (mode==='none' && plugin.name!=='GPU') { ignored++; continue }
    try {
      if (plugin.type==='tag') {
        const tagKey = key.replace('inventorytags.item_','inventorytags.tag_')
        if (tagKey!==key && raw.has(tagKey)) continue
        key = tagKey
        value = inventoryTag(value,palette)
      } else if (plugin.type==='ground' || plugin.type==='radius') {
        value = markers(value,plugin.type==='radius')
      } else if (!valid(value,plugin.type)) value = undefined
    } catch { value = undefined }
    if (value===undefined) { ignored++; continue }
    if (!groups.has(plugin.name)) groups.set(plugin.name,new Map())
    const dot = key.indexOf('.')
    groups.get(plugin.name).set(key,[key.slice(0,dot),key.slice(dot+1),value])
  }
  return {ignored, plugins: [...groups].sort(([a],[b])=>a.localeCompare(b))
    .map(([name,entries])=>({name, entries:[...entries.values()]}))}
}
