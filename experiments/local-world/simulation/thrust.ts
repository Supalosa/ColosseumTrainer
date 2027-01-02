// SDK locations are the southwest tile. North decreases y.
export function thrustMultiplier(x:number,y:number,dx:number,dy:number,
    mob:{location:{x:number,y:number},size:number}) {
  let overlap = 0
  for (let distance=1; distance<=3; distance++) {
    const east = x + dx*distance - mob.location.x
    const north = mob.location.y - (y + dy*distance)
    if (east >= 0 && east < mob.size && north >= 0 && north < mob.size) overlap++
  }
  return [0,1,1.2,1.4][overlap]
}

// Thrust checks accuracy once. Only the highest damage roll becomes a hitsplat.
// https://github.com/weirdgloop/osrs-dps-calc/blob/main/src/lib/PlayerVsNPCCalc.ts#L1560
type Defence = {stab:number, slash:number, crush:number}
export const thrustRolls = ({stab, slash, crush}:Defence) => 2 + Number(stab > crush) + Number(slash > crush)
export function thrustDamage(defence:Defence, roll:()=>number) {
  let damage = 1
  for (let rolls=thrustRolls(defence); rolls>0; rolls--) damage = Math.max(damage,roll())
  return damage
}
