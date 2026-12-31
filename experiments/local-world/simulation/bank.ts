// The bank's order: potions and food, then equipment from the most valuable down.
const SUPPLIES = [
  6685, 3024, 10925, // Saradomin brew, super restore, Sanfew serum
  12695, 23685, 2444, 23733, 22461, // Super combat, ranging and bastion, divine ones after their plain ones
  30875, 31650, 12625, // Surge, Armadyl brew, stamina
  385 // Shark
]

// Approximate Grand Exchange prices in thousands of gp, from December 2026. Items that do not trade
// count what they are made from, and rewards such as capes, gloves and defenders are estimates.
const PRICES:Record<number,number> = {
  34715:2017500, // Obligator
  20997:1396000, // Twisted bow
  22325:993000, // Scythe of vitur
  27275:763000, // Tumeken's shadow
  31097:210000, // Avernic treads (max): the treads and three pairs of boots
  26382:176000, // Torva full helm
  26384:143000, // Torva platebody
  28951:120000, // Dizana's quiver, estimate
  21295:110000, // Infernal cape, estimate
  33639:105000, // Necklace of rupture
  28307:99700, // Ultor ring
  26386:96000, // Torva platelegs
  21021:90600, // Ancestral robe top
  26235:88500, // Zaryte vambraces
  27238:87900, // Masori body (f)
  25865:77750, // Bow of faerdhinen: enhanced crystal weapon seed
  23995:77750, // Blade of saeldor: enhanced crystal weapon seed
  30756:73700, // Oathplate legs
  30753:72800, // Oathplate chest
  30750:72700, // Oathplate helm
  27610:71100, // Venator bow
  28310:63200, // Venator ring
  27241:61800, // Masori chaps (f)
  21024:61700, // Ancestral robe bottom
  31106:58200, // Confliction gauntlets
  21006:57800, // Kodai wand
  29801:45100, // Amulet of rancour
  13237:36900, // Pegasian boots
  2577:36800, // Ranger boots
  11828:33200, // Armadyl chestplate
  22322:32900, // Avernic defender: its hilt
  13652:32600, // Dragon claws
  31113:30500, // Eye of ayak
  29796:30000, // Noxious halberd
  11830:24900, // Armadyl chainskirt
  27235:24700, // Masori mask (f)
  13239:17600, // Primordial boots
  19547:17200, // Necklace of anguish
  19553:17100, // Amulet of torture
  19710:16900, // Ring of suffering (i)
  23975:16500, // Crystal body: three armour seeds
  23979:11000, // Crystal legs: two armour seeds
  24271:10600, // Neitiznot faceguard: basilisk jaw and helm
  22326:9830, // Justiciar faceguard
  22327:9420, // Justiciar chestguard
  22981:7810, // Ferocious gloves: hydra leather
  22328:7690, // Justiciar legguards
  12926:7390, // Toxic blowpipe
  29025:7120, // Blood moon tassets
  23971:5490, // Crystal helm: an armour seed
  6889:5080, // Mage's book
  11773:3280, // Berserker ring (i)
  24736:3100, // Ring of endurance
  29022:3080, // Blood moon chestplate
  6585:2370, // Amulet of fury
  2581:1760, // Robin hood hat
  11865:1210, // Slayer helmet (i): black mask
  4714:1070, // Ahrim's robeskirt
  4712:1050, // Ahrim's robetop
  28810:1010, // Zombie axe
  22109:1000, // Ava's assembler, estimate
  12006:887, // Abyssal tentacle: whip and kraken tentacle
  29028:840, // Blood moon helm
  22954:799, // Devout boots
  29806:700, // Aranea boots
  7462:500, // Barrows gloves, estimate
  12954:400, // Dragon defender, estimate
  24291:388, // Dagon'hai robe top
  23991:332, // Crystal shield: crystal weapon seed
  12002:281, // Occult necklace
  10388:118, // Saradomin chaps
  19933:107, // Saradomin d'hide boots
  10386:89.5, // Saradomin d'hide body
  4675:61.8, // Ancient staff
  10390:41.3, // Saradomin coif
  1201:31.8, // Rune kiteshield
  10462:23.9, // Guthix robe top
  9185:9.6, // Rune crossbow
  2503:7.1, // Black d'hide body
  11959:4, // Black chinchompa
  2497:3.3, // Black d'hide chaps
  33595:2.8, // Seeking dragon arrow
  11212:2.3, // Dragon arrow
  20220:2.2, // Holy blessing
  2491:1.9, // Black d'hide vambraces
  10499:1, // Ava's accumulator, estimate
  9242:0.2, // Ruby bolts (e)
  9243:0.1 // Diamond bolts (e)
}

/** Where an item comes in the bank, lowest first. One listed nowhere comes last. */
export function bankPlace(id:number) {
  const supply=SUPPLIES.indexOf(id)
  return supply>=0 ? supply-SUPPLIES.length : 1/(1+(PRICES[id] ?? 0))
}
