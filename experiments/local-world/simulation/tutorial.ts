import { TutorialRunner, type TutorialCard } from '../../../../osrs-sdk/src/sdk/Tutorial'
import type { Player } from '../../../../osrs-sdk/src/sdk/Player'
import type { Tutorial } from '../../../src/content/colosseum/js/tutorials'
import { TUTORIALS } from '../../../src/content/colosseum/js/tutorials'
import type { createWaveRegion } from './waves'
import { timers } from './effects'
import { unitIndex } from './combat'
import { equipmentSlot, prayerComponent } from './worker'

export const findTutorial = (id:unknown) => TUTORIALS.find(tutorial => tutorial.id === id)

export function applySetup(player:Player, {levels,effects={},inventory}:Tutorial['setup']) {
  Object.assign(player.currentStats,levels)
  const {divineCombat=0,divineRanged=0,surge=0} = effects
  Object.assign(timers(player),{combat:divineCombat,ranged:divineRanged,surge})
  if (inventory) player.inventory = Array.from({length:28},(_,slot) => inventory[slot]?.() ?? null)
}

export const startTutorial = (tutorial:Tutorial, region:ReturnType<typeof createWaveRegion>, pausing:boolean) =>
  new TutorialRunner(tutorial.callouts,{
    get player() { return region.players[0] },
    // Nothing is due before the NPCs appear, including on tick 0.
    get tick() { return region.phase === 'active' ? region.getWaveTick() : -1 },
    npc:key => region.preconstructedMob(key)
  },pausing)

const ends = [undefined,'pass','fail']
const kinds = ['tile','npc','item','worn','prayer','tab']
export const tabs = ['combat','skills','inventory','equipment','prayer','magic'] as const

// The whole card, so a skipped frame never leaves a stale one: its ID, flags
// (bit 0 paused, bits 1-2 the ending, bit 3 that the world did not move, bit 4
// anchored to the top), ticks left (255 none), the tab whose key it asks for
// (255 none), the UTF-8 text with its length, then each target's kind and two values. Its own length ends it. The text can
// hold <icon=sprite:ID>, <icon=npc:ID>, <icon=item:ID>, <icon=slot:SPRITE> (an
// empty equipment slot with that outline) and <icon=special:100> (a full special
// attack bar) tags from tutorials/icons.ts.
export function tutorialBlock(card:TutorialCard, held:boolean) {
  const data:number[] = []
  const word = (value:number) => data.push(value>>>8 & 255,value & 255)
  word(card.id)
  data.push(Number(card.paused) | ends.indexOf(card.end)<<1 | Number(held)<<3 | Number(card.anchorPoint === 'top')<<4,card.ticksLeft ?? 255,
    card.asksKey ? tabs.indexOf(card.asksKey) : 255)
  const text = new TextEncoder().encode(card.text)
  word(text.length)
  data.push(...text,card.targets.length)
  for (const target of card.targets) {
    data.push(kinds.indexOf(target.kind))
    word(target.kind === 'tile' ? 1798+target.x
      : target.kind === 'npc' ? unitIndex(target.npc)
      : target.kind === 'item' ? target.slot
      : target.kind === 'worn' ? equipmentSlot(target.slot)
      : target.kind === 'prayer' ? prayerComponent(target.name)
      : tabs.indexOf(target.tab))
    word(target.kind === 'tile' ? 3132-target.y : 0)
  }
  word(data.length)
  return data
}
