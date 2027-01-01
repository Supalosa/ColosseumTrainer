import type { Location } from "osrs-sdk";

/**
 * Feedback that only a client can show. A host that draws it sets
 * WavesRegion.clientEffects. Tiles are region tiles, delays are 20 ms client cycles.
 */
export interface ClientEffects {
  varbit(id: number, value: number): void;
  varp(id: number, value: number): void;
  /** A game message in the chatbox. */
  message(text: string): void;
  /** An extra hitsplat on the player this tick. It deals no damage. */
  hitsplat(type: number, value: number): void;
  /** A graphic on the player. Slots are independent of each other. */
  playerGraphic(id: number, slot: number, height: number, delay: number): void;
  tileGraphic(id: number, tile: Location, height: number, delay: number): void;
  areaSound(id: number, tile: Location, radius: number, delay: number): void;
  /** Place a location, or remove the one on this tile with id 0. */
  location(id: number, tile: Location, rotation: number): void;
  /** Sol Heredit's entrance is playing and he lands in this many ticks. Sent each tick until then. */
  entrance(ticks: number): void;
  /** Remove every sand pool Sol Heredit has placed. */
  clearSolPools(): void;
}

export const noClientEffects: ClientEffects = {
  varbit() {}, varp() {}, message() {}, hitsplat() {}, playerGraphic() {}, tileGraphic() {}, areaSound() {}, location() {},
  entrance() {}, clearSolPools() {},
};
