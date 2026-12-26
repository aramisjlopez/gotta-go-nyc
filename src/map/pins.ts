import type { OpenNow } from '../lib/types.ts';
import type { Palette } from './palette.ts';

export type Look = OpenNow['state'];
export const LOOKS: Look[] = ['open', 'closing', 'maybe', 'unknown', 'closed'];

/**
 * The one source for the pin's shape: the brand mark, a roll of toilet paper that is also a map pin. `drop` is the plain
 * outline (`public/brand/mark-small.svg`), `roll` and `sheet` are the full mark (`public/brand/mark.svg`). A test keeps
 * them the same as those files. Drawn on a 48 by 60 grid.
 */
export const MARK = {
  width: 48,
  height: 60,
  tip: { x: 24, y: 57.5 },
  core: { x: 24, y: 22, r: 8 },
  drop: 'M24 2a20 20 0 0 1 20 20v14.5L24 57.5C15.5 48 4 35 4 22A20 20 0 0 1 24 2Z',
  hole: 'm0 12a8 8 0 1 0 0 16 8 8 0 0 0 0-16Z',
  roll: 'M23.5 2.5a20 20 0 1 1 0 40 20 20 0 0 1 0-40Zm0 12.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15Z',
  sheet: 'M43.5 25v13L24 57.5l-11.5-13a22.5 22.5 0 0 0 11 2.5 22.5 22.5 0 0 0 20-22Z',
};

/** Size of each pin compared to the 48 by 60 grid. Places you can use now are bigger than places you can't. */
export const PIN_SCALE: Record<Look | 'chosen', number> = {
  open: 0.64,
  closing: 0.64,
  maybe: 0.6,
  unknown: 0.5,
  closed: 0.5,
  chosen: 1.06,
};

/** Room around the shape for its outline and shadow, in CSS pixels. */
export const PIN_MARGIN = 4;

/** How far the tip sits above the bottom edge of the picture. */
export const liftOf = (look: Look | 'chosen') => (MARK.height - MARK.tip.y) * PIN_SCALE[look] + PIN_MARGIN;

/** Is this a place someone could walk into, as far as we know? These are drawn over the others. */
export const isLive = (look: Look) => look === 'open' || look === 'closing' || look === 'maybe';

export interface Sprite {
  /** In real pixels. */
  image: ImageData;
  ratio: number;
  /** In CSS pixels. */
  width: number;
  height: number;
  /** How far the anchor sits above the bottom edge, in CSS pixels. */
  lift: number;
}

type Draw = (ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D) => void;
type Context = Parameters<Draw>[0];

function surface(width: number, height: number): Context {
  if (typeof OffscreenCanvas !== 'undefined') {
    const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
    if (ctx) return ctx;
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
}

function sprite(width: number, height: number, ratio: number, lift: number, draw: Draw): Sprite {
  const w = Math.ceil(width * ratio);
  const h = Math.ceil(height * ratio);
  const ctx = surface(w, h);
  ctx.scale(ratio, ratio);
  draw(ctx);
  return { image: ctx.getImageData(0, 0, w, h), ratio, width: w / ratio, height: h / ratio, lift };
}

const circle = (ctx: Context, x: number, y: number, r: number, from = 0, to = Math.PI * 2) => {
  ctx.beginPath();
  ctx.arc(x, y, r, from, to);
};

function ring(ctx: Context, color: string, width: number, share = 1, dashes = 0) {
  const { x, y } = MARK.core;
  const r = 8.6;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  if (dashes) {
    const slice = (Math.PI * 2) / dashes;
    for (let i = 0; i < dashes; i++) {
      circle(ctx, x, y, r, i * slice - slice * 0.3, i * slice + slice * 0.3);
      ctx.stroke();
    }
    return;
  }
  circle(ctx, x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * share);
  ctx.stroke();
}

/** Draw a pin on the 48 by 60 grid. The caller sets the scale. */
export function drawPin(ctx: Context, look: Look, chosen: boolean, colors: Palette, scale: number) {
  const drop = new Path2D(MARK.drop);
  const px = 1 / scale;
  ctx.lineJoin = 'round';

  // Where it touches the ground.
  ctx.save();
  ctx.translate(MARK.tip.x, MARK.tip.y);
  ctx.scale(1, 0.42);
  const shadow = ctx.createRadialGradient(0, 0, 0, 0, 0, 7 * px);
  shadow.addColorStop(0, 'rgb(10 12 16 / 42%)');
  shadow.addColorStop(1, 'rgb(10 12 16 / 0%)');
  ctx.fillStyle = shadow;
  ctx.fillRect(-8 * px, -8 * px, 16 * px, 16 * px);
  ctx.restore();

  if (chosen) {
    const shut = look === 'closed';
    ctx.strokeStyle = shut ? colors.hollow : colors.pinEdge;
    ctx.lineWidth = 7 * px;
    ctx.stroke(drop);
    const edge = shut ? colors.quietEdge : colors.ink;
    ctx.strokeStyle = edge;
    ctx.lineWidth = 3.6 * px;
    ctx.stroke(drop);
    ctx.fillStyle = edge;
    ctx.fill(drop);
    ctx.fillStyle = shut ? colors.hollow : colors.go;
    ctx.fill(new Path2D(MARK.roll), 'evenodd');
    ctx.fill(new Path2D(MARK.sheet));
    return;
  }

  if (look === 'closed') {
    ctx.strokeStyle = colors.hollow;
    ctx.lineWidth = 5.4 * px;
    ctx.stroke(drop);
    ctx.strokeStyle = colors.quietEdge;
    ctx.lineWidth = 3 * px;
    ctx.stroke(drop);
    ctx.fillStyle = colors.hollow;
    ctx.fill(drop);
    ring(ctx, colors.quietEdge, 1.5 * px);
    return;
  }

  ctx.strokeStyle = colors.pinEdge;
  ctx.lineWidth = 3 * px;
  ctx.stroke(drop);
  if (look === 'unknown') {
    ctx.fillStyle = colors.quiet;
    ctx.fill(drop);
    circle(ctx, MARK.core.x, MARK.core.y, 7);
    ctx.fillStyle = colors.paper;
    ctx.fill();
    return;
  }
  ctx.fillStyle = colors.ink;
  ctx.fill(drop);
  if (look === 'open') ring(ctx, colors.go, 5.6);
  // Running out, like the hand of a clock.
  else if (look === 'closing') {
    ring(ctx, 'rgb(255 255 255 / 28%)', 5.2);
    ring(ctx, colors.soon, 6.2, 0.34);
  }
  // Probably open: the ring is there, but broken.
  else ring(ctx, colors.go, 5.4, 1, 4);
}

export function pinSprite(look: Look, chosen: boolean, colors: Palette, ratio: number): Sprite {
  const size = chosen ? 'chosen' : look;
  const scale = PIN_SCALE[size];
  const width = MARK.width * scale + PIN_MARGIN * 2;
  const height = MARK.height * scale + PIN_MARGIN * 2;
  return sprite(width, height, ratio, liftOf(size), (ctx) => {
    ctx.translate(PIN_MARGIN, PIN_MARGIN);
    ctx.scale(scale, scale);
    drawPin(ctx, look, chosen, colors, scale);
  });
}

export type ClusterSize = 's' | 'm' | 'l';
export const CLUSTER_SIZE: Record<ClusterSize, number> = { s: 34, m: 40, l: 48 };
export const clusterSize = (count: number): ClusterSize => (count < 10 ? 's' : count < 50 ? 'm' : 'l');

/** A roll seen from the end: how many places are here, with a yellow ring when at least one is open. */
export function drawCluster(ctx: Context, size: number, live: boolean, colors: Palette) {
  const c = size / 2;
  circle(ctx, c, c, c - 1);
  ctx.fillStyle = colors.pinEdge;
  ctx.fill();
  circle(ctx, c, c, c - 2.6);
  ctx.fillStyle = colors.ink;
  ctx.fill();
  circle(ctx, c, c, c - 5);
  ctx.strokeStyle = live ? colors.go : colors.quiet;
  ctx.lineWidth = 2.2;
  ctx.stroke();
}

export function clusterSprite(size: ClusterSize, live: boolean, colors: Palette, ratio: number): Sprite {
  const width = CLUSTER_SIZE[size];
  return sprite(width, width, ratio, 0, (ctx) => drawCluster(ctx, width, live, colors));
}

export const YOU_SIZE = 26;

export function drawYou(ctx: Context, colors: Palette) {
  const c = YOU_SIZE / 2;
  ctx.save();
  ctx.shadowColor = 'rgb(10 12 16 / 45%)';
  ctx.shadowBlur = 5;
  ctx.shadowOffsetY = 1;
  circle(ctx, c, c, 9.5);
  ctx.fillStyle = colors.youEdge;
  ctx.fill();
  ctx.restore();
  circle(ctx, c, c, 6.8);
  ctx.fillStyle = colors.you;
  ctx.fill();
}

export const youSprite = (colors: Palette, ratio: number) =>
  sprite(YOU_SIZE, YOU_SIZE, ratio, 0, (ctx) => drawYou(ctx, colors));

export const CONE_SIZE = 96;

/** Which way the phone points: a beam that opens to the north, turned on the map. */
export function drawCone(ctx: Context, colors: Palette) {
  const c = CONE_SIZE / 2;
  const beam = ctx.createRadialGradient(c, c, 6, c, c, c);
  beam.addColorStop(0, `${colors.you}c0`);
  beam.addColorStop(1, `${colors.you}00`);
  ctx.beginPath();
  ctx.moveTo(c, c);
  ctx.arc(c, c, c, -Math.PI / 2 - 0.52, -Math.PI / 2 + 0.52);
  ctx.closePath();
  ctx.fillStyle = beam;
  ctx.fill();
}

export const coneSprite = (colors: Palette, ratio: number) =>
  sprite(CONE_SIZE, CONE_SIZE, ratio, 0, (ctx) => drawCone(ctx, colors));

/** A dot for a landmark, so its name has a place to belong to. */
export function markSprite(colors: Palette, ratio: number): Sprite {
  const size = 9;
  return sprite(size, size, ratio, 0, (ctx) => {
    circle(ctx, size / 2, size / 2, 4);
    ctx.fillStyle = colors.halo;
    ctx.fill();
    circle(ctx, size / 2, size / 2, 2.6);
    ctx.fillStyle = colors.landmark;
    ctx.fill();
  });
}

/** The front of a train, for stations. Our own drawing: the MTA's symbols are theirs. */
export function stationSprite(colors: Palette, ratio: number): Sprite {
  const size = 17;
  return sprite(size, size, ratio, 0, (ctx) => {
    ctx.fillStyle = colors.halo;
    ctx.beginPath();
    ctx.roundRect(0, 0, size, size, 5);
    ctx.fill();
    ctx.fillStyle = colors.station;
    ctx.beginPath();
    ctx.roundRect(1.25, 1.25, size - 2.5, size - 2.5, 4);
    ctx.fill();
    ctx.fillStyle = colors.halo;
    ctx.beginPath();
    ctx.roundRect(5, 3.6, 7, 8.2, 1.9);
    ctx.fill();
    ctx.fillStyle = colors.station;
    ctx.fillRect(6, 5.2, 5, 2.7);
    circle(ctx, 6.9, 9.9, 0.75);
    ctx.fill();
    circle(ctx, 10.1, 9.9, 0.75);
    ctx.fill();
    ctx.strokeStyle = colors.halo;
    ctx.lineWidth = 1.1;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(6.3, 12.2);
    ctx.lineTo(5.3, 13.7);
    ctx.moveTo(10.7, 12.2);
    ctx.lineTo(11.7, 13.7);
    ctx.stroke();
  });
}
