import { decodeLosWaveUrl, decodePastedLosWaveUrl, losWaveToPreconstructed, translateLosCoordinate } from "../js/LosWaveUrl";
import { readPreconstructedWave } from "../js/PreconstructedWave";

describe("LOS wave URLs", () => {
  test("decodes mob tokens, packed player coordinates, and wave-start flag", () => {
    const decoded = decodeLosWaveUrl(new URL("https://example.test/?11114r.14111.11082.14107.#2822_ws"));

    expect(decoded).toEqual({
      mobs: [
        { x: 11, y: 11, type: 4, extra: "r" },
        { x: 14, y: 11, type: 1, extra: null },
        { x: 11, y: 8, type: 2, extra: null },
        { x: 14, y: 10, type: 7, extra: null },
      ],
      player: { x: 6, y: 11 },
      fromWaveStart: true,
    });
  });

  test("translates solver coordinates into trainer coordinates", () => {
    expect(translateLosCoordinate({ x: 6, y: 11 })).toEqual({ x: 16, y: 20 });
  });

  test("builds a trainer wave in trainer coordinates", () => {
    const wave = losWaveToPreconstructed(decodeLosWaveUrl(new URL("https://los.colosim.com/?11114r.14107.11082.#2822_ws"))!);

    expect(wave).toEqual({
      npcs: [
        { type: "manticore", x: 21, y: 20, attackPattern: "r" },
        { type: "serpent-shaman", x: 24, y: 19, attackPattern: null },
        { type: "javelin-colossus", x: 21, y: 17, attackPattern: null },
      ],
      player: { x: 16, y: 20 },
      countdown: true,
    });
    expect(readPreconstructedWave(JSON.parse(JSON.stringify(wave)))).toEqual(wave);
    expect(losWaveToPreconstructed(decodeLosWaveUrl(new URL("https://los.colosim.com/?11119."))!)).toBeNull();
  });

  test("keeps uncharged manticores from a wave start without a player tile", () => {
    const wave = losWaveToPreconstructed(decodePastedLosWaveUrl("https://los.colosim.com/?17094u.13144u.#_ws")!);

    expect(wave).toEqual({
      npcs: [
        { type: "manticore", x: 27, y: 18, attackPattern: "u" },
        { type: "manticore", x: 23, y: 23, attackPattern: "u" },
      ],
      player: null,
      countdown: true,
    });
    expect(readPreconstructedWave(wave)).toEqual(wave);
  });

  test.each(["r", "m", "Mrm", "u", "ur", "um", "uMrm"])("reads manticore order %s", (attackPattern) => {
    const wave = { npcs: [{ type: "manticore", x: 21, y: 20, attackPattern }], player: null, countdown: true };
    expect(readPreconstructedWave(wave)).toEqual(wave);
  });

  test.each(["", "uu", "ru", "q", "uq", "rm"])("rejects manticore order \"%s\"", (attackPattern) => {
    const wave = { npcs: [{ type: "manticore", x: 21, y: 20, attackPattern }], player: null, countdown: true };
    expect(readPreconstructedWave(wave)).toBeNull();
  });

  test("accepts pasted Colosim LOS URLs", () => {
    expect(decodePastedLosWaveUrl("  https://los.colosim.com/?11114r#2822_ws  ")).toEqual({
      mobs: [{ x: 11, y: 11, type: 4, extra: "r" }],
      player: { x: 6, y: 11 },
      fromWaveStart: true,
    });
  });

  test.each([
    "https://example.test/?11114r#2822_ws",
    "https://los.colosim.com/not-a-wave",
    "not a URL from los.colosim.com",
  ])("rejects non-Colosim or invalid pasted URLs: %s", (value) => {
    expect(decodePastedLosWaveUrl(value)).toBeNull();
  });
});
