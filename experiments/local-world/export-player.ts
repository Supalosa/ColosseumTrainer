// Run using the sibling SDK's tsx. Reuse the trainer's cache composition and
// animation code so equipment shares one set of skeletal pivots.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { decodeCacheRenderPayload, mergePayloads } from "../../../osrs-sdk/src/sdk/rendering/utils/payloadUtils";
import { applyRawFrame } from "../../../osrs-sdk/src/sdk/rendering/utils/animations";
import { PlayerAnimationIndices } from "../../../osrs-sdk/src/sdk/rendering/GLTFAnimationConstants";
import { CLIENT_CYCLE_MS } from "../../../osrs-sdk/src/sdk/utils/constants";

const root = resolve(__dirname, "../../public/osrs-assets");
const manifest = JSON.parse(readFileSync(resolve(root, "manifest.json"), "utf8"));
function load(name: string) {
  const asset = manifest.assets[name];
  if (!asset) throw new Error(`Missing ${name} in ${root}/manifest.json`);
  const bytes = readFileSync(resolve(root, asset.file));
  return decodeCacheRenderPayload(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer);
}

// Visible equipment from ColosseumLoadout.ts, using cache item keys.
const equipment = [
  "scytheofvitur", "torvafullhelm", "amuletofrancour", "infernalcape",
  "oathplatechest", "oathplatelegs", "avernictreadsmax", "ferociousgloves",
];
const model = mergePayloads([
  load("player-animations"),
  ...equipment.map(name => load("player-item-" + name)),
]);
const { indices, colors, vertexGroups, sourceVertices, alphas } = model;
if (!indices?.length || !colors || !vertexGroups || !sourceVertices || !alphas) {
  throw new Error("Player payload lacks indexed geometry or skeletal data");
}

const sequences = [PlayerAnimationIndices.ScytheIdle, PlayerAnimationIndices.Walk].map(pose => {
  const id = model.poseMap?.[pose];
  const sequence = id && model.animations?.[id];
  if (!sequence || !sequence.rawFrames?.length || sequence.lengths.length !== sequence.rawFrames.length) {
    throw new Error(`Missing player animation for pose ${pose}`);
  }
  return { frames: sequence.rawFrames, lengths: sequence.lengths };
});

// Approximate the animated cape texture with one sample at the face centre.
// Other faces carry packed display RGB at each of their three vertices.
function faceColor(a: number, b: number, c: number) {
  const texture = model.textures?.[model.textureIds?.[a] ?? -1];
  if (texture && model.uvs) {
    const uv = model.uvs;
    const sample = (axis: number, size: number) => {
      const t = (uv[2*a+axis] + uv[2*b+axis] + uv[2*c+axis]) / 3;
      return Math.floor((t - Math.floor(t)) * size);
    };
    return texture.pixels[sample(1, texture.height) * texture.width + sample(0, texture.width)] & 0xffffff;
  }
  const channel = (shift: number) => {
    const byte = (index: number) => (colors![index] >>> shift) & 255;
    return Math.round((byte(a) + byte(b) + byte(c)) / 3) << shift;
  };
  return channel(16) | channel(8) | channel(0);
}

// DataInputStream format. Two frame counts, then for each frame the duration
// (ms), triangle count, and XYZ * 3 in tiles followed by one 0xRRGGBB int.
// The SDK uses Y up and Z forward. Preserve all frame-to-frame root motion.
const frameCount = sequences.reduce((total, seq) => total + seq.frames.length, 0);
const bytes = Buffer.alloc(8 + frameCount * (8 + indices.length / 3 * 40));
let offset = 0;
for (const seq of sequences) offset = bytes.writeInt32BE(seq.frames.length, offset);
for (const seq of sequences) {
  for (const [i, frame] of seq.frames.entries()) {
    const positions = Float32Array.from(model.positions);
    const transparency = Float32Array.from(alphas);
    applyRawFrame(positions, vertexGroups, sourceVertices, frame, undefined, transparency, model.alphaGroups);
    if (!positions.every(Number.isFinite)) throw new Error(`Invalid player frame ${i}`);
    offset = bytes.writeInt32BE(seq.lengths[i] * CLIENT_CYCLE_MS, offset);
    const countOffset = offset;
    offset += 4;
    let count = 0;
    for (let j = 0; j < indices.length; j += 3) {
      const a = indices[j], b = indices[j+1], c = indices[j+2];
      if (transparency[a] >= 128) continue;
      for (const index of [a, b, c]) {
        for (let axis = 0; axis < 3; axis++) offset = bytes.writeFloatBE(positions[index*3 + axis], offset);
      }
      offset = bytes.writeInt32BE(faceColor(a,b,c), offset);
      count++;
    }
    if (!count) throw new Error(`Empty player frame ${i}`);
    bytes.writeInt32BE(count, countOffset);
  }
}
const out = resolve(__dirname, "out");
mkdirSync(out, { recursive: true });
writeFileSync(resolve(out, "player.bin"), bytes.subarray(0, offset));
console.log(`Player from ${manifest.bundleVersion}: ${sequences[0].frames.length} idle + ${sequences[1].frames.length} walking frames, ${offset} bytes`);
