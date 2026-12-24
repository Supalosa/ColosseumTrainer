import "../../../../test/setupFiles";
import { CacheRenderInstancedModel, Mob, Region, Settings } from "osrs-sdk";
import { ColosseumRegion } from "../js/ColosseumRegion";
import { WavesRegion } from "../js/WavesRegion";

describe("encounter preloading", () => {
  const previous = Settings.use3dView;

  beforeEach(() => {
    Settings.use3dView = true;
    jest.spyOn(Region.prototype, "preload").mockResolvedValue(undefined);
  });

  afterEach(() => {
    Settings.use3dView = previous;
    jest.restoreAllMocks();
  });

  test.each([false, true])("Sol prepares and releases ground effects (warm-up failure: %s)", async (fail) => {
    const region = new ColosseumRegion();
    const effects = jest.spyOn(CacheRenderInstancedModel, "forRenderable");
    const preload = jest.spyOn(CacheRenderInstancedModel.prototype, "preload").mockResolvedValue(undefined);
    const destroy = jest.spyOn(CacheRenderInstancedModel.prototype, "destroy");
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const error = new Error("Failed to build frames");
    if (fail) preload.mockRejectedValueOnce(error);

    await expect(region.preload()).resolves.toBeUndefined();

    expect(Region.prototype.preload).toHaveBeenCalledTimes(1);
    if (fail) expect(warn).toHaveBeenCalledWith(expect.stringContaining("2698"), error);
    else expect(warn).not.toHaveBeenCalled();
    const ids = effects.mock.calls.map(([, ref]) => ref.kind === "spotAnim" && ref.spotAnims[0].id);
    expect(ids.sort()).toEqual([2669, 2689, 2690, 2691, 2692, 2693, 2694, 2695, 2696, 2698]);
    expect(preload).toHaveBeenCalledTimes(ids.length);
    expect(destroy).toHaveBeenCalledTimes(ids.length);
    expect(region.entities).toHaveLength(0);
  });

  test("Waves prepares pending enemies without allocating Sol effects", async () => {
    const region = new WavesRegion();
    region.initialiseRegion();
    const mobs = jest.spyOn(Mob.prototype, "preload").mockResolvedValue(undefined);
    const effects = jest.spyOn(CacheRenderInstancedModel, "forRenderable");

    await region.preload();

    expect(Region.prototype.preload).toHaveBeenCalledTimes(1);
    expect(mobs).toHaveBeenCalled();
    expect(effects).not.toHaveBeenCalled();
  });
});
