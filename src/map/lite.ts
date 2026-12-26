import type { LatLon } from '../lib/types.ts';
import {
  clamp,
  keepInCity,
  latOf,
  lonOf,
  mercatorX,
  mercatorY,
  metersBetween,
  pixelsPerMeter,
  pixelsPerWorld,
  shotFor,
} from './camera.ts';
import { FLIGHT, GROUP, START, TAP, ZOOM } from './config.ts';
import { type Engine, type EngineOptions, type Goal, LABEL, samePadding, samePins, type UserFix } from './engine.ts';
import type { MapPin, MapView, Padding } from './index.ts';
import {
  type Box,
  boroughs,
  claim,
  hoodsIn,
  type Label,
  marksIn,
  type SearchFile,
  stationsIn,
  waters,
} from './names.ts';
import { paletteFor } from './palette.ts';
import {
  CLUSTER_SIZE,
  type ClusterSize,
  clusterSize,
  clusterSprite,
  coneSprite,
  isLive,
  type Look,
  MARK,
  markSprite,
  PIN_SCALE,
  pinSprite,
  type Sprite,
  stationSprite,
  youSprite,
} from './pins.ts';

/**
 * The simple map: shore, parks and pins on a plain canvas. It needs no graphics chip and no connection, starts at once,
 * and is what you see until the full map is ready. Everything the full map does with a finger works here too, except
 * leaning and turning.
 */

/** `public/data/land.json`. Each ring is `[lon, lat, lon, lat, ...]`, holes included. */
export interface Land {
  land: { id: string; name: string; rings: number[][] }[];
  parks: { name: string; rings: number[][] }[];
}

/** The point in the middle of the uncovered part of the screen, in Web Mercator from 0 to 1, and how close we are. */
export interface FlatView {
  x: number;
  y: number;
  zoom: number;
}

export interface Middle {
  x: number;
  y: number;
}

export const middleOf = (width: number, height: number, padding: Padding): Middle => ({
  x: (padding.left + Math.max(padding.left, width - padding.right)) / 2,
  y: (padding.top + Math.max(padding.top, height - padding.bottom)) / 2,
});

export function toScreen(at: LatLon, view: FlatView, middle: Middle): { x: number; y: number } {
  const size = pixelsPerWorld(view.zoom);
  return { x: middle.x + (mercatorX(at.lon) - view.x) * size, y: middle.y + (mercatorY(at.lat) - view.y) * size };
}

export function toGround(x: number, y: number, view: FlatView, middle: Middle): LatLon {
  const size = pixelsPerWorld(view.zoom);
  return { lon: lonOf(view.x + (x - middle.x) / size), lat: latOf(view.y + (y - middle.y) / size) };
}

export interface Group extends LatLon {
  pins: MapPin[];
}

/**
 * Pins that would sit on top of each other become one with a number. Worked out per whole zoom step, so groups stay put
 * while you drag and only change when you zoom.
 */
export function groupPins(pins: MapPin[], zoom: number): Group[] {
  const step = Math.floor(zoom);
  if (step > GROUP.until) return pins.map((pin) => ({ lat: pin.lat, lon: pin.lon, pins: [pin] }));
  const reach = GROUP.radius / pixelsPerWorld(step);
  const spots = pins.map((pin) => ({ pin, x: mercatorX(pin.lon), y: mercatorY(pin.lat), taken: false }));
  const cells = new Map<string, typeof spots>();
  const cell = (x: number, y: number) => `${Math.floor(x / reach)}:${Math.floor(y / reach)}`;
  for (const spot of spots) {
    const key = cell(spot.x, spot.y);
    const there = cells.get(key);
    if (there) there.push(spot);
    else cells.set(key, [spot]);
  }
  const groups: Group[] = [];
  for (const spot of spots) {
    if (spot.taken) continue;
    const near: typeof spots = [];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const other of cells.get(cell(spot.x + dx * reach, spot.y + dy * reach)) ?? []) {
          if (!other.taken && Math.hypot(other.x - spot.x, other.y - spot.y) <= reach) near.push(other);
        }
      }
    }
    for (const other of near) other.taken = true;
    const x = near.reduce((sum, other) => sum + other.x, 0) / near.length;
    const y = near.reduce((sum, other) => sum + other.y, 0) / near.length;
    groups.push({ lat: latOf(y), lon: lonOf(x), pins: near.map((other) => other.pin) });
  }
  return groups;
}

/** Break a name into as few lines as fit in `room`, and make those about the same length. */
export function wrap(text: string, room: number, measure: (text: string) => number): string[] {
  const words = text.split(' ').map((word) => ({ word, wide: measure(word) }));
  const space = measure(' ');
  const fill = (most: number) => {
    const lines: string[] = [];
    let line = '';
    let long = 0;
    for (const { word, wide } of words) {
      if (line && long + space + wide > most) {
        lines.push(line);
        line = word;
        long = wide;
      } else {
        line = line ? `${line} ${word}` : word;
        long += (long ? space : 0) + wide;
      }
    }
    return line ? [...lines, line] : lines;
  };
  let best = fill(room);
  if (best.length < 2) return best;
  for (let [low, high] = [room / 3, room]; high - low > 2; ) {
    const middle = (low + high) / 2;
    const tighter = fill(middle);
    if (tighter.length > best.length) low = middle;
    else {
      best = tighter;
      high = middle;
    }
  }
  return best;
}

const FONT = '"Atkinson Hyperlegible Next Variable", system-ui, sans-serif';
/** Shapes are kept in pixels at this zoom, measured from the start point, so the numbers stay small and sharp. */
const BASE = 12;
const ORIGIN = { x: mercatorX(START.lon), y: mercatorY(START.lat) };

function shapeOf(rings: number[][]): Path2D {
  const path = new Path2D();
  const size = pixelsPerWorld(BASE);
  for (const ring of rings) {
    for (let i = 0; i + 1 < ring.length; i += 2) {
      const x = (mercatorX(ring[i] as number) - ORIGIN.x) * size;
      const y = (mercatorY(ring[i + 1] as number) - ORIGIN.y) * size;
      if (i === 0) path.moveTo(x, y);
      else path.lineTo(x, y);
    }
    path.closePath();
  }
  return path;
}

/** A park's name goes in its middle, from the zoom where it fits inside. */
function parkLabel(name: string, ring: number[]): Label {
  let [west, east, south, north] = [180, -180, 90, -90];
  for (let i = 0; i + 1 < ring.length; i += 2) {
    west = Math.min(west, ring[i] as number);
    east = Math.max(east, ring[i] as number);
    south = Math.min(south, ring[i + 1] as number);
    north = Math.max(north, ring[i + 1] as number);
  }
  const longest = Math.max(...name.split(' ').map((word) => word.length));
  const from = Math.log2((longest * 9) / (mercatorX(east) - mercatorX(west)) / pixelsPerWorld(0));
  return { name, kind: 'park', from: Math.max(11, from), lat: (south + north) / 2, lon: (west + east) / 2 };
}

/** How each kind of name is written. The simple map has no streets, so names do more of the work. */
const WRITING = {
  borough: { size: 17, weight: 700, color: 'borough', room: 200 },
  hood: { size: 14, weight: 700, color: 'hood', room: 100 },
  station: { size: 12, weight: 700, color: 'station', room: 100 },
  park: { size: 12, weight: 600, color: 'parkName', room: 90 },
  mark: { size: 12, weight: 500, color: 'landmark', room: 90 },
  water: { size: 13, weight: 600, color: 'waterName', room: 80 },
  river: { size: 13, weight: 600, color: 'waterName', room: 40 },
} as const;
const FIRST: Label['kind'][] = ['borough', 'water', 'river', 'station', 'hood', 'park', 'mark'];

export interface LiteEngine extends Engine {
  /** Go somewhere at once, without telling anyone. */
  follow(where: Goal | (LatLon & { zoom: number })): void;
  /** Off screen it does nothing at all. */
  setShown(on: boolean): void;
  /** A finger is on it, or it is still moving. */
  readonly busy: boolean;
}

export function createLite(
  options: EngineOptions,
  land: Promise<Land | null>,
  names: Promise<SearchFile | null>,
): LiteEngine {
  const { container, reducedMotion } = options;
  let { theme, padding } = options;
  const canvas = document.createElement('canvas');
  canvas.className = 'map-lite';
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'region');
  canvas.setAttribute('aria-label', options.label ?? LABEL);
  container.appendChild(canvas);
  const ctx = canvas.getContext('2d', { alpha: false }) as CanvasRenderingContext2D;

  const firstPlace = keepInCity(options.view, options.view.zoom);
  let view: FlatView = { x: mercatorX(firstPlace.lon), y: mercatorY(firstPlace.lat), zoom: firstPlace.zoom };
  let width = 1;
  let height = 1;
  let ratio = 1;
  let shown = true;
  let frame = 0;
  let pins: MapPin[] = [];
  let selected: string | null = null;
  let user: UserFix | null = null;
  let picking = false;
  let shapes: Path2D[] = [];
  let greens: Path2D[] = [];
  let labels: (Label & { lines?: string[]; wide?: number })[] = [...boroughs(), ...waters()];
  let grouped: { step: number; groups: Group[] } | null = null;
  const sprites = new Map<string, Sprite & { canvas: HTMLCanvasElement }>();

  const middle = () => middleOf(width, height, padding);
  const chosen = () => (selected === null ? undefined : pins.find((pin) => pin.id === selected));
  const redraw = () => {
    if (shown && !frame) frame = requestAnimationFrame(draw);
  };

  // ---- Drawing

  function sprite(name: string, make: () => Sprite) {
    const key = `${theme}-${name}`;
    let ready = sprites.get(key);
    if (!ready) {
      const made = make();
      const picture = document.createElement('canvas');
      picture.width = made.image.width;
      picture.height = made.image.height;
      picture.getContext('2d')?.putImageData(made.image, 0, 0);
      ready = { ...made, canvas: picture };
      sprites.set(key, ready);
    }
    return ready;
  }

  /** `lift` puts the tip of a pin on its place. Round things sit in the middle. */
  function stamp(name: string, make: () => Sprite, x: number, y: number, size = 1) {
    const { canvas: picture, width: w, height: h, lift } = sprite(name, make);
    const top = lift ? y - (h - lift) * size : y - (h * size) / 2;
    ctx.drawImage(picture, x - (w * size) / 2, top, w * size, h * size);
  }

  function write(text: string, x: number, y: number, size: number, weight: number, color: string, halo = 3) {
    const colors = paletteFor(theme);
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.lineWidth = halo;
    ctx.strokeStyle = color === colors.waterName ? colors.water : colors.halo;
    ctx.fillStyle = color;
    ctx.strokeText(text, x, y);
    ctx.fillText(text, x, y);
  }

  function name(label: (typeof labels)[number], x: number, y: number, placed: Box[]) {
    const { size, weight, color, room } = WRITING[label.kind];
    const colors = paletteFor(theme);
    if (!label.lines) {
      ctx.font = `${weight} ${size}px ${FONT}`;
      const measure = (text: string) => ctx.measureText(text).width;
      label.lines = wrap(label.name, room, measure);
      label.wide = Math.max(...label.lines.map(measure));
    }
    const signed = label.kind === 'station' || label.kind === 'mark';
    const line = size * 1.15;
    const tall = label.lines.length * line;
    const half = (label.wide ?? 0) / 2 + 3;
    // A borough is worth finding room for: right here, or else beside whatever is in the way.
    const steps = label.kind === 'borough' ? [0, -34, 34, -62, 62] : [0];
    const step = steps.find((down) => {
      const top = y + down - (signed ? 9 : tall / 2);
      return claim(placed, { left: x - half, right: x + half, top, bottom: top + tall + (signed ? 18 : 0) });
    });
    if (step === undefined) return;
    const top = signed ? y + 9 : y + step - tall / 2;
    if (label.kind === 'station') stamp('station', () => stationSprite(colors, 3), x, y);
    if (label.kind === 'mark') stamp('mark', () => markSprite(colors, 3), x, y);
    label.lines.forEach((text, i) => {
      write(text, x, top + (i + 0.5) * line, size, weight, colors[color]);
    });
  }

  /** The big pin with its name, and the room they take together, so that no other name ends up under them. */
  function signFor(pick: MapPin, { x, y }: { x: number; y: number }) {
    ctx.font = `700 16px ${FONT}`;
    const measure = (text: string) => ctx.measureText(text).width;
    const lines = wrap(pick.label, 148, measure).slice(0, 3);
    const wide = Math.max(0, ...lines.map(measure));
    const right = x + 36 + wide < width - padding.right || x < width / 2;
    const tall = Math.max(30, lines.length * 9);
    const box = {
      left: x - (right ? 26 : 36 + wide),
      right: x + (right ? 36 + wide : 26),
      top: y - 38 - tall,
      bottom: y,
    };
    return { x, y, lines, right, box };
  }

  function draw(now: number) {
    frame = 0;
    if (!shown) return;
    const moving = step(now);
    const colors = paletteFor(theme);
    const at = middle();
    const scale = 2 ** (view.zoom - BASE);
    const size = pixelsPerWorld(view.zoom);
    const finest = Math.min(4, Math.ceil(ratio));
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.lineJoin = 'round';
    ctx.fillStyle = colors.water;
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.translate(at.x + (ORIGIN.x - view.x) * size, at.y + (ORIGIN.y - view.y) * size);
    ctx.scale(scale, scale);
    ctx.fillStyle = colors.land;
    ctx.strokeStyle = colors.shore;
    ctx.lineWidth = 1.2 / scale;
    for (const shape of shapes) {
      ctx.fill(shape, 'evenodd');
      ctx.stroke(shape);
    }
    ctx.fillStyle = colors.park;
    for (const green of greens) ctx.fill(green, 'evenodd');
    ctx.restore();

    const pinSize = clamp(0.72 + (view.zoom - 12) * 0.08, 0.72, 1);
    const seen = groups()
      .map((group) => ({ group, ...toScreen(group, view, at) }))
      .filter(({ x, y }) => x > -40 && x < width + 40 && y > -20 && y < height + 60);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // Names give way to pins, and to more important names.
    const placed: Box[] = seen.map(({ group, x, y }) => {
      const half = group.pins.length > 1 ? CLUSTER_SIZE[clusterSize(group.pins.length)] / 2 : 13;
      const down = group.pins.length > 1 ? half : 2;
      return { left: x - half, right: x + half, top: y - (group.pins.length > 1 ? half : 36), bottom: y + down };
    });
    const pick = chosen();
    const sign = pick && signFor(pick, toScreen(pick, view, at));
    if (sign) placed.push(sign.box);
    for (const label of labels) {
      // Here a river's name lies flat, so it waits until the river is wide enough.
      const from = label.kind === 'river' ? 13 : label.from;
      if (view.zoom < from || (label.kind === 'borough' && view.zoom > 12.6)) continue;
      const spot = toScreen(label, view, at);
      if (spot.x < -90 || spot.x > width + 90 || spot.y < -40 || spot.y > height + 40) continue;
      name(label, spot.x, spot.y, placed);
    }

    if (user?.accuracy && user.accuracy > 12) {
      const spot = toScreen(user, view, at);
      ctx.beginPath();
      ctx.arc(spot.x, spot.y, user.accuracy * pixelsPerMeter(user.lat, view.zoom), 0, Math.PI * 2);
      ctx.fillStyle = `${colors.you}1f`;
      ctx.fill();
      ctx.strokeStyle = `${colors.you}66`;
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    if (user && pick) {
      const from = toScreen(user, view, at);
      const to = toScreen(pick, view, at);
      ctx.lineCap = 'round';
      ctx.setLineDash([0, 11]);
      for (const [wide, color] of [
        [7, colors.hintEdge],
        [4.2, colors.hint],
      ] as const) {
        ctx.lineWidth = wide;
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(to.x, to.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    const singles = seen
      .filter(({ group }) => group.pins.length === 1 && group.pins[0]?.id !== selected)
      .sort((a, b) => Number(isLive(looks(a.group))) - Number(isLive(looks(b.group))) || a.y - b.y);
    for (const { group, x, y } of singles) {
      const look = looks(group);
      stamp(`pin-${look}`, () => pinSprite(look, false, colors, finest), x, y, pinSize);
    }
    for (const { group, x, y } of seen) {
      const count = group.pins.length;
      if (count < 2) continue;
      const big = clusterSize(count);
      const live = group.pins.some((pin) => isLive(pin.state));
      stamp(`cluster-${big}-${live}`, () => clusterSprite(big as ClusterSize, live, colors, finest), x, y);
      ctx.font = `700 ${big === 's' ? 14 : big === 'm' ? 15 : 16}px ${FONT}`;
      ctx.fillStyle = colors.paper;
      ctx.fillText(String(count), x, y + 0.5);
    }

    if (user) {
      const spot = toScreen(user, view, at);
      if (user.heading !== undefined) {
        ctx.save();
        ctx.translate(spot.x, spot.y);
        ctx.rotate((user.heading * Math.PI) / 180);
        stamp('cone', () => coneSprite(colors, finest), 0, 0);
        ctx.restore();
      }
      stamp('you', () => youSprite(colors, finest), spot.x, spot.y);
    }

    if (pick && sign) {
      const look = pick.state === 'closed' ? 'closed' : 'open';
      stamp(`chosen-${look}`, () => pinSprite(look, true, colors, finest), sign.x, sign.y);
      ctx.textAlign = sign.right ? 'left' : 'right';
      sign.lines.forEach((line, i) => {
        const y = sign.y - 38 + (i - (sign.lines.length - 1) / 2) * 18;
        write(line, sign.x + (sign.right ? 32 : -32), y, 16, 700, theme === 'dark' ? colors.paper : colors.ink, 5);
      });
    }
    if (moving) redraw();
  }

  const looks = (group: Group): Look => group.pins[0]?.state ?? 'unknown';
  function groups(): Group[] {
    const whole = Math.min(Math.floor(view.zoom), GROUP.until + 1);
    if (grouped?.step !== whole) {
      grouped = {
        step: whole,
        groups: groupPins(
          pins.filter((pin) => pin.id !== selected),
          whole,
        ),
      };
    }
    return grouped.groups;
  }

  // ---- Camera

  let flight: { from: FlatView; to: FlatView; start: number; time: number; byUser: boolean } | null = null;
  let glide: { x: number; y: number; at: number } | null = null;
  let restTimer: ReturnType<typeof setTimeout> | undefined;

  const place = (at: LatLon, zoom: number): FlatView => {
    const kept = keepInCity(at, zoom);
    return { x: mercatorX(kept.lon), y: mercatorY(kept.lat), zoom: kept.zoom };
  };
  const setView = (next: FlatView) => {
    view = place({ lat: latOf(next.y), lon: lonOf(next.x) }, next.zoom);
    redraw();
  };
  const rest = (byUser: boolean) => options.onMove(getView(), byUser);
  /** Wheel turns and key presses come in bursts. Say it once, when they stop. */
  const restSoon = () => {
    clearTimeout(restTimer);
    restTimer = setTimeout(() => rest(true), 160);
  };
  const stop = () => {
    flight = null;
    glide = null;
  };

  function step(now: number): boolean {
    if (flight) {
      const t = clamp((now - flight.start) / flight.time, 0, 1);
      const k = 1 - (1 - t) ** 3;
      const { from, to } = flight;
      const zoom = from.zoom + (to.zoom - from.zoom) * k;
      // Move in step with the zoom, so the target drifts straight to the middle instead of swinging past.
      const grow = 2 ** (from.zoom - zoom);
      const total = 2 ** (from.zoom - to.zoom);
      const along = Math.abs(1 - total) < 0.001 ? k : (1 - grow) / (1 - total);
      view = { x: from.x + (to.x - from.x) * along, y: from.y + (to.y - from.y) * along, zoom };
      if (t < 1) return true;
      const { byUser } = flight;
      flight = null;
      queueMicrotask(() => rest(byUser));
      return false;
    }
    if (glide) {
      const size = pixelsPerWorld(view.zoom);
      const time = Math.min(40, now - glide.at);
      glide.at = now;
      const slower = 0.994 ** time;
      setView({ x: view.x - (glide.x * time) / size, y: view.y - (glide.y * time) / size, zoom: view.zoom });
      glide.x *= slower;
      glide.y *= slower;
      if (Math.hypot(glide.x, glide.y) > 0.03) return true;
      glide = null;
      queueMicrotask(() => rest(true));
    }
    return false;
  }

  function fly(to: FlatView, time: number, byUser = false) {
    stop();
    if (reducedMotion || document.hidden || !shown || time === 0) {
      view = to;
      redraw();
      rest(byUser);
      return;
    }
    flight = { from: view, to, start: performance.now(), time, byUser };
    redraw();
  }

  const target = (goal: Goal | (LatLon & { zoom: number })): FlatView | null => {
    if (!('type' in goal)) return place(goal, goal.zoom);
    if (goal.type === 'focus') return place(goal.at, goal.zoom ?? Math.max(view.zoom, ZOOM.focus));
    const shot = shotFor(goal.points, { width, height, padding }, () => 0);
    return shot && place(shot, shot.zoom);
  };

  function go(goal: Goal) {
    const to = target(goal);
    if (!to) return;
    const away = metersBetween({ lat: latOf(view.y), lon: lonOf(view.x) }, { lat: latOf(to.y), lon: lonOf(to.x) });
    const screens = (away * pixelsPerMeter(40.7, Math.min(view.zoom, to.zoom))) / height;
    fly(to, screens > 3 ? FLIGHT.near * 1.5 : FLIGHT.near);
  }

  /** Zoom while the place under the finger stays under the finger. */
  function zoomAround(x: number, y: number, zoom: number) {
    const at = middle();
    const under = toGround(x, y, view, at);
    const next = { ...view, zoom: clamp(zoom, ZOOM.min, ZOOM.max) };
    const now = toScreen(under, next, at);
    const size = pixelsPerWorld(next.zoom);
    return { x: next.x + (now.x - x) / size, y: next.y + (now.y - y) / size, zoom: next.zoom };
  }

  const getView = (): MapView => {
    const at = middle();
    const northWest = toGround(padding.left, padding.top, view, at);
    const southEast = toGround(
      Math.max(padding.left, width - padding.right),
      Math.max(padding.top, height - padding.bottom),
      view,
      at,
    );
    return {
      lat: latOf(view.y),
      lon: lonOf(view.x),
      zoom: view.zoom,
      pitch: 0,
      bearing: 0,
      bounds: { west: northWest.lon, south: southEast.lat, east: southEast.lon, north: northWest.lat },
    };
  };

  // ---- Fingers, mouse and keys

  const fingers = new Map<number, { x: number; y: number }>();
  let press: { x: number; y: number; at: number; moved: boolean } | null = null;
  let hold: ReturnType<typeof setTimeout> | undefined;
  let bareTap: ReturnType<typeof setTimeout> | undefined;
  let lastTap = { x: 0, y: 0, at: 0 };
  let speed = { x: 0, y: 0, at: 0 };

  const where = (event: MouseEvent) => {
    const box = canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };

  function under(x: number, y: number): Group | null {
    const at = middle();
    const pick = chosen();
    if (pick) {
      const spot = toScreen(pick, view, at);
      const head = (MARK.tip.y - MARK.core.y) * PIN_SCALE.chosen;
      if (Math.hypot(spot.x - x, spot.y - head - y) < TAP * 0.6) return { ...pick, pins: [pick] };
    }
    let best: Group | null = null;
    let bestAway = TAP / 2 + 6;
    for (const group of groups()) {
      const spot = toScreen(group, view, at);
      const look = looks(group);
      const single = group.pins.length === 1;
      const head = single ? (MARK.tip.y - MARK.core.y) * PIN_SCALE[look] : 0;
      const bonus = single ? (isLive(look) ? 4 : 0) : CLUSTER_SIZE[clusterSize(group.pins.length)] / 5;
      const away = Math.hypot(spot.x - x, spot.y - head - y) - bonus;
      if (away < bestAway) {
        best = group;
        bestAway = away;
      }
    }
    return best;
  }

  function tap(x: number, y: number) {
    clearTimeout(bareTap);
    if (picking) return options.onPick(toGround(x, y, view, middle()));
    const now = performance.now();
    const second = now - lastTap.at < 320 && Math.hypot(lastTap.x - x, lastTap.y - y) < 32;
    lastTap = { x, y, at: second ? 0 : now };
    const group = under(x, y);
    if (group?.pins.length === 1) return options.onSelect(group.pins[0]?.id ?? null);
    if (group) {
      const shot = shotFor(group.pins, { width, height, padding }, () => 0);
      if (shot) fly(place(shot, Math.max(shot.zoom, view.zoom + 1)), FLIGHT.near);
      return;
    }
    if (second) return fly(zoomAround(x, y, view.zoom + 1), FLIGHT.zoom, true);
    bareTap = setTimeout(() => options.onSelect(null), 260);
  }

  const onDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    stop();
    const { x, y } = where(event);
    fingers.set(event.pointerId, { x, y });
    clearTimeout(hold);
    if (fingers.size > 1) {
      if (press) press.moved = true;
      return;
    }
    press = { x, y, at: performance.now(), moved: false };
    speed = { x: 0, y: 0, at: performance.now() };
    if (event.pointerType === 'mouse') return;
    hold = setTimeout(() => {
      if (!press || press.moved) return;
      press = null;
      options.onPick(toGround(x, y, view, middle()));
    }, 550);
  };

  const onDrag = (event: PointerEvent) => {
    const { x, y } = where(event);
    const finger = fingers.get(event.pointerId);
    if (!finger) {
      if (event.pointerType === 'mouse') canvas.style.cursor = picking ? 'crosshair' : under(x, y) ? 'pointer' : 'grab';
      return;
    }
    const before = [...fingers.values()].map((at) => ({ ...at }));
    if (press && !press.moved && Math.hypot(x - press.x, y - press.y) < 8) return;
    if (press) press.moved = true;
    clearTimeout(hold);
    const dx = x - finger.x;
    const dy = y - finger.y;
    finger.x = x;
    finger.y = y;
    if (fingers.size === 1) {
      canvas.style.cursor = event.pointerType === 'mouse' ? 'grabbing' : '';
      const size = pixelsPerWorld(view.zoom);
      const now = performance.now();
      const time = Math.max(1, now - speed.at);
      const weight = clamp(time / 60, 0.2, 1);
      speed = {
        x: speed.x * (1 - weight) + (dx / time) * weight,
        y: speed.y * (1 - weight) + (dy / time) * weight,
        at: now,
      };
      setView({ x: view.x - dx / size, y: view.y - dy / size, zoom: view.zoom });
      return;
    }
    const after = [...fingers.values()];
    const [a0, b0] = before;
    const [a1, b1] = after;
    if (!a0 || !b0 || !a1 || !b1) return;
    const apart = Math.hypot(a1.x - b1.x, a1.y - b1.y) / Math.max(1, Math.hypot(a0.x - b0.x, a0.y - b0.y));
    const from = { x: (a0.x + b0.x) / 2, y: (a0.y + b0.y) / 2 };
    const to = { x: (a1.x + b1.x) / 2, y: (a1.y + b1.y) / 2 };
    const zoomed = zoomAround(from.x, from.y, view.zoom + Math.log2(apart));
    const size = pixelsPerWorld(zoomed.zoom);
    setView({ x: zoomed.x - (to.x - from.x) / size, y: zoomed.y - (to.y - from.y) / size, zoom: zoomed.zoom });
  };

  const onUp = (event: PointerEvent) => {
    if (!fingers.delete(event.pointerId)) return;
    clearTimeout(hold);
    if (fingers.size) return;
    canvas.style.cursor = '';
    const pressed = press;
    press = null;
    if (!pressed) return;
    if (!pressed.moved) {
      if (event.type === 'pointerup') tap(pressed.x, pressed.y);
      return;
    }
    const fresh = performance.now() - speed.at < 60;
    if (fresh && !reducedMotion && Math.hypot(speed.x, speed.y) > 0.25) {
      glide = { x: speed.x, y: speed.y, at: performance.now() };
      redraw();
    } else rest(true);
  };

  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    stop();
    const lines = event.deltaMode === 1 ? 18 : 1;
    const pinch = event.ctrlKey ? 4 : 1;
    const { x, y } = where(event);
    const turn = clamp((-event.deltaY * lines * pinch) / 420, -0.6, 0.6);
    setView(zoomAround(x, y, view.zoom + turn));
    restSoon();
  };

  const onKey = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const size = pixelsPerWorld(view.zoom);
    const pan: Record<string, [number, number]> = {
      ArrowLeft: [-100, 0],
      ArrowRight: [100, 0],
      ArrowUp: [0, -100],
      ArrowDown: [0, 100],
    };
    const [x, y] = pan[event.key] ?? [0, 0];
    const zoom = event.key === '+' || event.key === '=' ? 1 : event.key === '-' ? -1 : 0;
    if (!x && !y && !zoom) return;
    event.preventDefault();
    const from = flight?.to ?? view;
    const to = place({ lat: latOf(from.y + y / size), lon: lonOf(from.x + x / size) }, from.zoom + zoom);
    fly(to, FLIGHT.zoom, true);
  };

  const onMenu = (event: MouseEvent) => {
    event.preventDefault();
    // Touch screens send this after a long press, which `hold` has already handled.
    if ((event as PointerEvent).pointerType === 'touch') return;
    const { x, y } = where(event);
    options.onPick(toGround(x, y, view, middle()));
  };

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onDrag);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('keydown', onKey);
  canvas.addEventListener('contextmenu', onMenu);

  // ---- Size and data

  const measure = () => {
    width = container.clientWidth || 1;
    height = container.clientHeight || 1;
    const sharp = Math.min(devicePixelRatio || 1, 2);
    if (sharp !== ratio) sprites.clear();
    ratio = sharp;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    // The canvas is empty now, so draw before the browser shows it.
    cancelAnimationFrame(frame);
    frame = 0;
    draw(performance.now());
  };
  const sizes = new ResizeObserver(measure);
  sizes.observe(container);
  measure();

  const addLabels = (more: Label[]) => {
    labels = [...labels, ...more].sort((a, b) => FIRST.indexOf(a.kind) - FIRST.indexOf(b.kind) || a.from - b.from);
    redraw();
  };
  land.then((file) => {
    if (!file) return;
    shapes = file.land.map(({ rings }) => shapeOf(rings));
    greens = file.parks.map(({ rings }) => shapeOf(rings));
    addLabels(file.parks.flatMap(({ name, rings }) => (rings[0] ? [parkLabel(name, rings[0])] : [])));
  });
  names.then((file) => file && addLabels([...hoodsIn(file), ...stationsIn(file), ...marksIn(file)]));
  document.fonts?.load(`700 16px ${FONT}`).then(
    () => {
      for (const label of labels) delete label.lines;
      redraw();
    },
    () => {},
  );

  return {
    get busy() {
      return fingers.size > 0 || flight !== null || glide !== null;
    },
    setShown(on) {
      shown = on;
      if (on) redraw();
      else {
        cancelAnimationFrame(frame);
        frame = 0;
        stop();
      }
    },
    follow(at) {
      const to = target(at);
      if (!to) return;
      stop();
      view = to;
      redraw();
    },
    setPins(next) {
      if (samePins(pins, next)) return;
      pins = next;
      grouped = null;
      redraw();
    },
    setSelected(id) {
      if (id === selected) return;
      selected = id;
      grouped = null;
      redraw();
    },
    setUser(at) {
      user = at;
      redraw();
    },
    focus: (at, zoom) => go(zoom === undefined ? { type: 'focus', at } : { type: 'focus', at, zoom }),
    fit(points) {
      if (points.length) go({ type: 'fit', points });
    },
    setPadding(next) {
      if (samePadding(padding, next)) return;
      // The same place stays in the middle of what is left of the screen, so the picture slides there.
      const before = middle();
      padding = { ...next };
      if (reducedMotion || !shown || fingers.size) return redraw();
      const after = middle();
      const size = pixelsPerWorld(view.zoom);
      const to = flight?.to ?? view;
      const { byUser = false } = flight ?? {};
      view = { ...view, x: view.x + (after.x - before.x) / size, y: view.y + (after.y - before.y) / size };
      flight = { from: view, to, start: performance.now(), time: FLIGHT.padding, byUser };
      redraw();
    },
    setTheme(next) {
      theme = next;
      redraw();
    },
    setPicking(on) {
      picking = on;
      canvas.style.cursor = on ? 'crosshair' : '';
    },
    zoomBy(steps) {
      const to = flight?.to ?? view;
      fly({ ...to, zoom: clamp(to.zoom + steps, ZOOM.min, ZOOM.max) }, FLIGHT.zoom);
    },
    resetBearing() {},
    getView,
    destroy() {
      stop();
      shown = false;
      cancelAnimationFrame(frame);
      clearTimeout(restTimer);
      clearTimeout(hold);
      clearTimeout(bareTap);
      sizes.disconnect();
      canvas.remove();
    },
  };
}
