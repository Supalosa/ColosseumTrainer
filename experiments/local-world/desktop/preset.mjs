// NPC Indicators matches the names supplied by the game cache.
const enemies = [
  'Fremennik warband archer','Fremennik warband berserker','Fremennik warband seer',
  'Jaguar warrior','Serpent shaman','Minotaur','Javelin Colossus','Manticore',
  'Shockwave Colossus','Sol Heredit'
]

export function fortisPreset(first) {
  // Custom Menu Swaps evaluates the last matching attack rule first.
  const order = first==='seer' ? ['berserker','seer'] : ['seer','berserker']
  return [
    ['runelite','gpuplugin','true'],
    ['runelite','stretchedmodeplugin','true'],
    ['stretchedmode','keepAspectRatio','true'],
    ['runelite','hotkeyablemenuswapsplugin','true'],
    ['hotkeyablemenuswaps','customSwaps',order.map(n=>'attack, *warband '+n+'*').join('\n')],
    ['runelite','npcindicatorsplugin','true'],
    ['npcindicators','npcToHighlight',enemies.join(', ')],
    ['npcindicators','highlightTrueTile','true'],
    ['npcindicators','highlightTile','false'],
    ['npcindicators','highlightHull','false'],
    ['npcindicators','highlightOutline','false'],
    ['npcindicators','highlightSouthWestTile','false'],
    ['npcindicators','highlightSouthWestTrueTile','false'],
    ['npcindicators','borderWidth','2.0'],
    ['npcindicators','npcColor','-16711681'],
    ['npcindicators','fillColor','0']
  ]
}
