import type { WavesRegion } from "../WavesRegion";
import { Blasphemy } from "./Blasphemy";
import { Doom } from "./Doom";
import { Frailty } from "./Frailty";
import type { Invocation } from "./Invocation";
import { Mantimayhem } from "./Mantimayhem";
import { Myopia } from "./Myopia";
import { Quartet } from "./Quartet";
import { Reentry } from "./Reentry";
import { Relentless } from "./Relentless";
import { SolarFlare } from "./SolarFlare";
import { Totemic } from "./Totemic";

export { Invocation } from "./Invocation";

type Definition = {
  type: new (region: WavesRegion, tier: number) => Invocation;
  tiers: number;
  /** The varbit that holds the tier. An untiered invocation has none. */
  varbit?: number;
};

export const INVOCATIONS = {
  mantimayhem: { type: Mantimayhem, tiers: 2, varbit: 4588 },
  reentry: { type: Reentry, tiers: 1, varbit: 9792 },
  blasphemy: { type: Blasphemy, tiers: 3, varbit: 9790 },
  relentless: { type: Relentless, tiers: 3, varbit: 9798 },
  quartet: { type: Quartet, tiers: 1 },
  totemic: { type: Totemic, tiers: 1 },
  doom: { type: Doom, tiers: 3, varbit: 10681 },
  solarflare: { type: SolarFlare, tiers: 3, varbit: 9797 },
  myopia: { type: Myopia, tiers: 3, varbit: 9795 },
  frailty: { type: Frailty, tiers: 3, varbit: 9796 },
} satisfies Record<string, Definition>;

export type InvocationName = keyof typeof INVOCATIONS;
/** The chosen tier of each active invocation. An untiered one is active at 1. */
export type InvocationTiers = Partial<Record<InvocationName, number>>;

/** Keep the known invocations at supported tiers from a client's message. */
export function readInvocations(value: unknown): InvocationTiers {
  const tiers: InvocationTiers = {};
  if (!value || typeof value !== "object") return tiers;
  for (const name of Object.keys(INVOCATIONS) as InvocationName[]) {
    const tier = (value as InvocationTiers)[name];
    if (Number.isInteger(tier) && tier >= 1 && tier <= INVOCATIONS[name].tiers) tiers[name] = tier;
  }
  return tiers;
}
