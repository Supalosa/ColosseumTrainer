# Fortis observations from revision 243

Ticks below count completed SERVER_TICK_END packets from zero within each file.
One tick is 30 client cycles of 20 ms. Cache IDs refer to OpenRS2 2807.
The recordings are local test inputs and are excluded from this document.

| Recording start | Sol completions (post-login varp 4139 updates) | Mantimayhem at completion | Solar Flare at completion |
| --- | --- | --- | --- |
| Dec 24 21:30:52 | 3460 | II | off |
| Dec 24 22:14:17 | none | | |
| Dec 25 22:25:33 | 5055, 11761 | II, II | II, I |

## Intermission UI reconstruction

Use group **865** (ColosseumIntermission2). The older 626 group never
opened in these runs. The following ordering is from Dec 24 tick 1994.
Replay on the client thread after the parent layout is mounted.

1. Populate inventory containers 843, 844 and 845 via UPDATE_INV_FULL
   (packed interface IDs -2077, -2078, -2079). Send empty lists too, to clear
   stale rewards. Client script 4931 reads 845 for the left loot grid and 844
   for the right. Container 843 carries cumulative loot. The tick 1994
   packet bodies in order were `fffff7e3034b0003b07d706ab302fc3204`,
   `fffff7e2034c0001b08300` and `fffff7e1034d0001fc3204`.
2. Run script 2524 with two integer arguments of -1 each. Send IF_OPENSUB
   for 865 on **161:16**, type 0. Its revision 243 body was
   `036100a1001080`. The cache names the MAINMODAL parents
   **548:41** (trainer default), **161:16** (classic), **164:16** (modern).
   Only classic was captured. In GameInterfaces.sync, include the modal in
   the subinterface count and append its packed parent, group 865 and type
   zero before event masks. Preserve it across layout switches.
3. Send RUNCLIENTSCRIPT (WorldSession packet `jo.dy`) **4931** with descriptor bytes
   `69 69 69 69 cf cf cf 69 00`. In logical argument order supply completed
   wave count, three modifier IDs from left to right, three 64-bit loot
   values, then a packed integer. Example from that tick
   `[3, 4, 8, 0, 127380L, 18640L, 158570L, 272]`.
   The wire arguments run in reverse order and the script ID comes last.
   Keep longs intact. The script draws the initial title for wave count zero,
   calls 4934 with the three choices and wave, and forwards the third long
   to 4942. Preserve the final integer when replaying. Its full encoding is
   unverified. The first screen at tick 85 used
   `[0, 4, 5, 12, 0L, 16640L, 0L, 0]`.
4. Apply IF_SETEVENTS_V2 to children 8, 39, 34 and 37. For a packet replay
   the respective bodies were
   `00000000008008006103030001000000`,
   `00000000008027006103030001000000`,
   `000000000080220061031a0001000000` and
   `000000000080250061031e0001000000`.
5. Handle IF_BUTTONX operation 1 on children 15, 16, 17. Mirror the
   one-based selection in varbit 9788 (varp 4127 bits 0–1), resetting it
   to zero on the next menu. Allow changing the selection. Child 41
   confirms and advances. At tick 1996 the player picked child 17 then 41,
   the server set selection 3, updated varp 4128 and closed 161:16.
   At 2073–2074 the player changed from child 15 to 16 before confirming.
   Child 10 is the left action and 22/23 are confirm/cancel. Keep those
   separate from starting another wave.

To replay the tick 1994 script after mounting the group, use the same
delivery path as the resize script in `GameInterfaces.Layout.apply`.

```java
ByteBuffer packet = ByteBuffer.allocate(57);
packet.putInt(0x69696969).putInt(0xcfcfcf69).put((byte)0);
packet.putInt(272).putLong(158570L).putLong(18640L).putLong(127380L);
packet.putInt(0).putInt(8).putInt(4).putInt(3).putInt(4931);
session.deliver(jo.dy, packet.array());
```

This is a protocol recipe. The Java trainer still uses its existing controls.
Test the fixed layout, reward inventory contents and click masks before
replacing them.

## Mantimayhem implementation notes

Choice ID **0** is Mantimayhem. Track committed stacks with varbit 4588,
varp 4128 bits 0–2 inclusive. Preserve adjacent modifiers, including Solar
Flare (choice 10, varbit 9797, bits 18–20). For example the decoded varp
became 0x100009 at tick 1996 and 0x10000a at 2074. The initial capture
also contains tier I without an upgrade at tick 911.

Across both long files the enclosed zone packets contained 157 unmodified
projectile ticks with one launch each, 146 tier I ticks and 378 tier II
ticks with two launches each. At 2014–2016 and 2097–2099 the order was
magic, ranged, melee. Each pair shares its target, source tile, projectile
ID and end cycle 30. The start cycles are **0 and 5**. Heights follow slot
(300, 400, 500) even when ranged comes first. Only one throw sound 8382
starts the volley. NPC_INFO still shows three charge slots. Both magic-first
and range-first orders occurred at each observed tier.

For a future SDK change, keep Manticore.didAttack's three launch ticks and
clear each charge once. In fireProjectile create two hit resolutions per
orb for tiers I and above, checking protection on the same impact tick.
Do not delay the second damage tick for the 100 ms visual offset.
The two hit sounds (2841–2845 at delay 20) are incoming player feedback.
The traces do not establish the exact damage distribution or roll correlation.

Cache config group 34 adds venom on hit at tier II. Dec 24 tick 2783 shows
poison varp 102 becoming 1000000 during the doubled volley that started
at 2781. Model venom as player status and test immunity, blocked hits and
refresh separately. Tier III allows melee in any slot per cache text. No
tier III selection was observed, so its ordering probabilities are unknown.

## Playback checks

- Dec 24 ticks 3293 and 3296 give pose 10883 then graphics 2669–2671.
  Shield 10885 at 3358 and dust at 3361 follow the same schedule. Add two
  cycles per Chebyshev tile from the boss centre. Worker hazards are created
  at +2. Send dust at age one to keep it aligned with the damage tick.
- At 3308 the pool packet gives graphic 2698 at height zero with delay 30
  and synths 8053/30 and 10046/90. At 3313 each tile receives location
  50746 (static model 51240). Repeat at 3338/3343. Keep the damaging
  entity on its own simulation clock.
- Dec 25 ticks 4876 and 11576 add four NPCs 12826 three ticks after Sol
  lands. The cache applies scale 64 and idle/walk 10817. Slow steps start
  next tick. On ordinary waves they spawn with the combat NPCs (3571).
- Zone area sounds with range 10 and zero delay include 641 on humanoid
  targets, 8225 on Javelin Colossi, and 728 on Manticores. Compare ticks
  103, 164 and 331 respectively. Swings and impacts are separate. There
  was no corresponding zone hit sound on Sol at 3295 or 3300.
