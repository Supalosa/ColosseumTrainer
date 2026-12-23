import type { Frame } from "../../src/solver/frames";
import { NPC_INFO } from "./constants";
import type { LineOfSight } from "./lineOfSight";
import { MAP_WIDTH, TICKER_WIDTH, TILE_SIZE } from "./lineOfSight";
import type { Coordinates, Mob } from "./types";

/** A solve. The board plays the ticks itself; the frames say what the player does on each. */
export type Playback = { frames: Frame[] };

type Context = CanvasRenderingContext2D;
type Images = (HTMLImageElement | null)[];

const centre = (tile: number) => (tile + 0.5) * TILE_SIZE;

function cross(ctx: Context, x: number, y: number, radius: number, color: string) {
  ctx.save();
  ctx.lineCap = "round";
  for (const [width, style] of [
    [8, "#111"],
    [4, color],
  ] as const) {
    ctx.lineWidth = width;
    ctx.strokeStyle = style;
    ctx.beginPath();
    ctx.moveTo(x - radius, y - radius);
    ctx.lineTo(x + radius, y + radius);
    ctx.moveTo(x + radius, y - radius);
    ctx.lineTo(x - radius, y + radius);
    ctx.stroke();
  }
  ctx.restore();
}

function drawItems(ctx: Context, items: Coordinates[]) {
  ctx.save();
  ctx.fillStyle = "#ffd400";
  ctx.strokeStyle = "#111";
  ctx.lineWidth = 2;
  for (const [x, y] of items) {
    const r = TILE_SIZE * 0.36;
    ctx.beginPath();
    ctx.moveTo(centre(x), centre(y) - r);
    ctx.lineTo(centre(x) + r, centre(y));
    ctx.lineTo(centre(x), centre(y) + r);
    ctx.lineTo(centre(x) - r, centre(y));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

/** Hatch NPC tiles that the player has erased. */
function drawCleared(ctx: Context, tiles: Coordinates[]) {
  ctx.save();
  for (const [x, y] of tiles) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x * TILE_SIZE, y * TILE_SIZE, TILE_SIZE, TILE_SIZE);
    ctx.clip();
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.75)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let d = -TILE_SIZE; d <= TILE_SIZE; d += 7) {
      ctx.moveTo(x * TILE_SIZE + d, (y + 1) * TILE_SIZE);
      ctx.lineTo(x * TILE_SIZE + d + TILE_SIZE, y * TILE_SIZE);
    }
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

const mobCentre = ([x, y, type]: Mob): Coordinates => {
  const { size } = NPC_INFO[type];
  return [(x + size / 2) * TILE_SIZE, (y + 1 - size / 2) * TILE_SIZE];
};

/** Number the NPCs, so that the solver panel can refer to them. */
function drawNumbers(ctx: Context, los: LineOfSight) {
  if (los.mobs.length < 2) return;
  ctx.save();
  ctx.font = "bold 13px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  los.mobs.forEach(([x, y, type], i) => {
    const { size } = NPC_INFO[type];
    const left = (x + size) * TILE_SIZE - 16;
    const top = (y + 1 - size) * TILE_SIZE;
    ctx.fillStyle = "#111";
    ctx.fillRect(left, top, 17, 17);
    ctx.fillStyle = "#fff";
    ctx.fillText(String(i + 1), left + 8.5, top + 9.5);
  });
  ctx.restore();
}

/** Extras while a layout is being edited or stepped by hand. */
export function drawSetup(ctx: Context, los: LineOfSight, images: Images) {
  drawCleared(ctx, los.clearedTiles());
  drawItems(ctx, los.items);
  drawNumbers(ctx, los);
  if (los.redX) cross(ctx, ...mobCentre(los.redX), 11, "#ff2a1a");

  const ghost = (type: number, [x, y]: Coordinates, label: string) => {
    const { size, color, img } = NPC_INFO[type];
    const left = x * TILE_SIZE;
    const top = (y + 1 - size) * TILE_SIZE;
    const side = size * TILE_SIZE;
    ctx.save();
    ctx.globalAlpha = 0.45;
    const image = images[Object.values(NPC_INFO).findIndex((info) => info.img === img)];
    if (image) ctx.drawImage(image, left, top, side, side);
    ctx.globalAlpha = 1;
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 3;
    ctx.strokeStyle = color;
    ctx.strokeRect(left + 1.5, top + 1.5, side - 3, side - 3);
    ctx.font = "bold 12px sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    const width = ctx.measureText(label).width + 6;
    ctx.fillStyle = "#111";
    ctx.fillRect(left, top + side - 15, width, 15);
    ctx.fillStyle = "#fff";
    ctx.fillText(label, left + 3, top + side - 1);
    ctx.restore();
  };
  los.mobs.forEach((mob, i) => {
    const goal = los.goals.get(mob);
    if (goal) ghost(mob[2], goal, `${i + 1} ends`);
  });
  if (los.goalPlayer) ghost(0, los.goalPlayer, "you end");
}

/** Extras for a solve: the path run on this tick, the click made, and the player's hits on the tape. */
export function drawPlayback(ctx: Context, los: LineOfSight, { frames }: Playback, tick: number) {
  const { player, via, action, hit, items, shift } = frames[tick];
  drawCleared(ctx, los.clearedTiles());
  drawItems(
    ctx,
    items.map(({ x, y }) => [x, y]),
  );
  drawNumbers(ctx, los);

  if (tick > 0) {
    const from = frames[tick - 1].player;
    ctx.save();
    ctx.strokeStyle = "red";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(centre(from.x), centre(from.y));
    if (via) ctx.lineTo(centre(via.x), centre(via.y));
    ctx.lineTo(centre(player.x), centre(player.y));
    ctx.stroke();
    ctx.restore();
  }
  if (action?.type === "attack") cross(ctx, ...mobCentre(los.mobs[action.mob]), 13, "#ff2a1a");
  else if (action) {
    const { x, y } = (action as { to: { x: number; y: number } }).to;
    cross(ctx, centre(x), centre(y), 7, action.type === "take" ? "#ff2a1a" : "#ffe600");
    if (shift) {
      ctx.save();
      ctx.font = "bold 12px sans-serif";
      ctx.textAlign = "center";
      ctx.fillStyle = "#111";
      ctx.fillRect(centre(x) - 17, centre(y) + 12, 34, 15);
      ctx.fillStyle = "#fff";
      ctx.textBaseline = "middle";
      ctx.fillText("shift", centre(x), centre(y) + 20);
      ctx.restore();
    }
  }

  // The tape's last column is the player's own attacks.
  const column = (MAP_WIDTH + TICKER_WIDTH - 0.5) * TILE_SIZE;
  ctx.save();
  frames.slice(1, tick + 1).forEach((frame, i) => {
    if (frame.hit < 0) return;
    ctx.fillStyle = "red";
    ctx.beginPath();
    ctx.arc(column, centre(i), TILE_SIZE * 0.4, 0, Math.PI * 2);
    ctx.fill();
  });
  if (hit >= 0) {
    const [x, y] = mobCentre(los.mobs[hit]);
    ctx.fillStyle = "#c00";
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const r = i % 2 ? 9 : 16;
      const angle = (i * Math.PI) / 8;
      ctx.lineTo(x + 20 + r * Math.cos(angle), y - 18 + r * Math.sin(angle));
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}
