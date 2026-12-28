import { nearestFree, type Point } from './ground';
import { sceneryTop } from './scenery-tops';

// The red dragon, in native map pixels. It lives on the palace lawn inside the boundary wall. From its own spot it
// opens its wings, takes off and flies one round of the palace grounds, past all four sides of the lion court,
// climbing higher wherever a tree, a wall or the statue stands in its way, and lands back on its own spot.
export const DRAGON_HOME = { x: 850, y: 300 };
/** How far its feet keep from trees, bushes and walls where it stands, in map pixels. */
export const DRAGON_BODY = 13;
/** Map pixels to one model unit: the dragon stands 1.58 units to its wing claws and is 2 long. */
export const DRAGON_UNIT = 41.2;
/** Ground covered by one full walk cycle in model units; the pose plants the feet to this. */
export const DRAGON_STRIDE_UNITS = .56;
/** Feet travel at which the pose counts as fully walking (it only steps round on the spot now). */
export const DRAGON_WALK = 19.5;
/** Map pixels the dragon is drawn higher for each model unit it flies up: the map models are seen from 35 degrees up. */
export const DRAGON_RISE = DRAGON_UNIT * Math.cos(35 * Math.PI / 180);

/** The round it flies, as ground spots in map pixels, all inside the boundary wall: from home down the east lawn,
 * along the south lawn, up the west side and across the palace front, north of the lion, back home. */
export const DRAGON_ROUTE: readonly Point[] = [
  { x: 800, y: 410 }, { x: 790, y: 560 }, { x: 640, y: 640 }, { x: 440, y: 630 }, { x: 280, y: 590 }, { x: 160, y: 480 },
  { x: 175, y: 350 }, { x: 255, y: 240 }, { x: 400, y: 192 }, { x: 560, y: 172 }, { x: 710, y: 195 },
];
/** Height it cruises at over open ground, in model units (it stands 1.58 tall). */
export const DRAGON_CRUISE = 2.4;
/** Map pixels it keeps between its feet and the top of whatever it flies over. */
export const DRAGON_CLEAR = 14;
/** Flying speed over the ground in map pixels a second. */
export const DRAGON_FLY_SPEED = 62;
/** Steepest climb or descent: model units of height for each map pixel flown. */
const SLOPE = .024;
const TURN = 2.6;
/** Seconds standing on its spot between flights, taking off and landing. */
export const DRAGON_REST = 3;
export const DRAGON_TAKEOFF = 2.6;
export const DRAGON_LANDING = 3;
/** Wing beats a second. */
const BEATS = 2.1;
/** Where it faces on its spot: out of the map and a little to its left, so both wings show. */
export const DRAGON_DISPLAY_YAW = .35;

export type DragonMode = 'rest' | 'takeoff' | 'fly' | 'land';
export type DragonState = {
  /** Its ground spot: where it stands, or the spot it is flying over. */
  x: number; y: number; yaw: number;
  /** Ground speed in map pixels a second. */
  speed: number;
  mode: DragonMode;
  /** Seconds spent in the current mode. */
  timer: number;
  /** Map pixels flown along the round. */
  along: number;
  /** Walk cycle fields the pose reads; it no longer walks, so they stay still. */
  gait: number; stepping: number; travel: number;
  /** Height of the feet above the ground in model units: 0 except in flight. */
  height: number;
  /** Wing stroke angle. */
  beat: number;
  /** How upright it hangs from its wings: 1 hovering, less while it flies forward. */
  rear: number;
  /** How far the tail swings behind a turn, in radians over its whole length (a damped spring), and its speed. */
  tail: number; tailVel: number;
  /** Rounds finished so far. */
  flights: number;
  home: Point;
};

const smooth = (t: number) => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c); };

export type DragonFlightPath = {
  /** Ground spots a few pixels apart, from home round and back to home. */
  points: Point[];
  /** Map pixels flown to reach each spot. */
  far: number[];
  /** Height flown over each spot, in model units. */
  height: number[];
  length: number;
};

/** The round from `home` through the route and back, as a smooth closed curve, with the height flown over each spot:
 * cruising height over open ground and, ahead of anything taller, a steady climb that tops it with room to spare. */
export function dragonFlightPath(home: Point): DragonFlightPath {
  const marks = [home, ...DRAGON_ROUTE], n = marks.length;
  const points: Point[] = [], far: number[] = [];
  let length = 0;
  for (let i = 0; i < n; i++) {
    const p0 = marks[(i + n - 1) % n], p1 = marks[i], p2 = marks[(i + 1) % n], p3 = marks[(i + 2) % n];
    if (!p0 || !p1 || !p2 || !p3) continue;
    const steps = Math.max(2, Math.ceil(Math.hypot(p2.x - p1.x, p2.y - p1.y) / 4));
    for (let k = 0; k < steps + (i === n - 1 ? 1 : 0); k++) {
      const t = k / steps, t2 = t * t, t3 = t2 * t;
      const at = (a: number, b: number, c: number, d: number) => .5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
      const p = { x: at(p0.x, p1.x, p2.x, p3.x), y: at(p0.y, p1.y, p2.y, p3.y) }, last = points[points.length - 1];
      if (last) length += Math.hypot(p.x - last.x, p.y - last.y);
      points.push(p); far.push(length);
    }
  }
  const must = points.map(p => { const top = sceneryTop(p.x, p.y); return top > 0 ? (top + DRAGON_CLEAR) / DRAGON_RISE : 0; });
  const height = points.map((_, i) => {
    let h = DRAGON_CRUISE;
    for (let j = 0; j < must.length; j++) h = Math.max(h, (must[j] ?? 0) - SLOPE * Math.abs((far[j] ?? 0) - (far[i] ?? 0)));
    return h;
  });
  return { points, far, height, length };
}

let flown: DragonFlightPath | null = null;
const flight = (home: Point) => flown ??= dragonFlightPath(home);

/** Where it is `along` map pixels into the round: its ground spot, the height it flies there, and which way the round heads. */
export function dragonFlightAt(path: DragonFlightPath, along: number): { x: number; y: number; height: number; dx: number; dy: number } {
  const { points, far, height } = path, d = Math.min(Math.max(along, 0), path.length);
  let lo = 0, hi = far.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if ((far[mid] ?? 0) <= d) lo = mid; else hi = mid; }
  const a = points[lo] ?? { x: 0, y: 0 }, b = points[hi] ?? a, span = (far[hi] ?? 0) - (far[lo] ?? 0), t = span > 0 ? (d - (far[lo] ?? 0)) / span : 0;
  const ha = height[lo] ?? DRAGON_CRUISE, hb = height[hi] ?? ha;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, height: ha + (hb - ha) * t, dx: b.x - a.x, dy: b.y - a.y };
}

export function createDragon(): DragonState {
  const home = nearestFree(DRAGON_HOME, DRAGON_BODY + 2) ?? { ...DRAGON_HOME };
  return { ...home, yaw: DRAGON_DISPLAY_YAW, speed: 0, mode: 'rest', timer: DRAGON_REST / 2, along: 0, gait: 0, stepping: 0, travel: 1, height: 0, beat: 0, rear: 0, tail: 0, tailVel: 0, flights: 0, home };
}

export type DragonDisplay = {
  /** Lifts the chest and neck. */ rear: number;
  /** Wing beat strength and stroke angle. */ flap: number; beat: number;
  /** Opens the jaws. */ roar: number;
  /** 0 wings folded along the back to 1 fully open. */ spread: number;
  /** 0 on the ground to 1 hanging clear of it. */ lift: number;
  /** The dip before it springs off the ground. */ crouch: number;
};
/** The pose weights for where it is in its flight: on its spot the wings are folded; taking off they open, it crouches,
 * beats them and rises; in the air it flies on open, beating wings; landing it comes down still beating and folds them. */
export function dragonDisplay(s: DragonState): DragonDisplay {
  const lift = Math.min(1, s.height / 1.2), beat = s.beat, rear = s.rear;
  if (s.mode === 'rest') return { rear: 0, flap: 0, beat, roar: 0, spread: 0, lift: 0, crouch: 0 };
  if (s.mode === 'takeoff') {
    const t = s.timer / DRAGON_TAKEOFF;
    return { rear, flap: smooth((t - .28) / .16), beat, roar: 0, spread: smooth(t / .3), lift, crouch: smooth((t - .16) / .16) * (1 - smooth((t - .4) / .1)) };
  }
  if (s.mode === 'land') {
    const t = s.timer / DRAGON_LANDING;
    return { rear, flap: 1 - smooth((t - .68) / .12), beat, roar: 0, spread: 1 - smooth((t - .78) / .22), lift, crouch: 0 };
  }
  // It roars once on the way round, over the palace front.
  const round = s.along / flight(s.home).length;
  return { rear, flap: 1, beat, roar: smooth((round - .68) / .02) * (1 - smooth((round - .74) / .03)), spread: 1, lift, crouch: 0 };
}

// The tail trails a turn: it is pulled toward the side the body is turning away from and swings back past the middle.
const TAIL_DRAG = .55, TAIL_MAX = .8, TAIL_SPRING = 5.2, TAIL_DAMPING = .34;
/** How much flatter the ground looks up and down the map than across it: the heading is taken on the ground, not on the picture. */
const FLAT = Math.sin(Math.PI / 5);

function turn(s: DragonState, want: number, dt: number) {
  s.yaw += Math.atan2(Math.sin(want - s.yaw), Math.cos(want - s.yaw)) * (1 - Math.exp(-TURN * dt));
}

/** Advances the dragon. Returns true on the single step in which a flight ends, back on its own spot. */
export function stepDragon(s: DragonState, delta: number): boolean {
  const dt = Math.min(Math.max(delta, 0), .05), yaw = s.yaw;
  const done = advance(s, dt);
  if (dt > 0) {
    const rate = Math.atan2(Math.sin(s.yaw - yaw), Math.cos(s.yaw - yaw)) / dt;
    const want = Math.min(TAIL_MAX, Math.max(-TAIL_MAX, -rate * TAIL_DRAG));
    s.tailVel += (TAIL_SPRING * TAIL_SPRING * (want - s.tail) - 2 * TAIL_DAMPING * TAIL_SPRING * s.tailVel) * dt;
    s.tail += s.tailVel * dt;
  }
  return done;
}

function advance(s: DragonState, dt: number): boolean {
  const path = flight(s.home);
  s.timer += dt;
  if (s.mode !== 'rest') s.beat += dt * BEATS * Math.PI * 2;
  // Hovering it hangs upright from its wings; flying forward it levels out.
  const upright = s.mode === 'rest' ? 0 : s.mode === 'fly' ? 1 - .7 * Math.min(1, s.speed / DRAGON_FLY_SPEED) : 1;
  s.rear += (upright - s.rear) * (1 - Math.exp(-3 * dt));
  if (s.mode === 'rest') {
    s.speed = 0; s.height = 0; s.rear = Math.min(s.rear, .2);
    if (s.timer >= DRAGON_REST) { s.mode = 'takeoff'; s.timer = 0; s.along = 0; }
    return false;
  }
  if (s.mode === 'takeoff') {
    s.height = (path.height[0] ?? DRAGON_CRUISE) * smooth((s.timer / DRAGON_TAKEOFF - .42) / .58);
    if (s.timer >= DRAGON_TAKEOFF) { s.mode = 'fly'; s.timer = 0; }
    return false;
  }
  if (s.mode === 'land') {
    const t = s.timer / DRAGON_LANDING;
    turn(s, DRAGON_DISPLAY_YAW, dt);
    s.speed = 0;
    s.height = (path.height[path.height.length - 1] ?? DRAGON_CRUISE) * (1 - smooth(t / .66));
    if (t < 1) return false;
    s.height = 0; s.mode = 'rest'; s.timer = 0; s.flights += 1;
    return true;
  }
  const here = dragonFlightAt(path, s.along);
  const want = Math.atan2(here.dx, here.dy / FLAT), off = Math.abs(Math.atan2(Math.sin(want - s.yaw), Math.cos(want - s.yaw)));
  turn(s, want, dt);
  // It sets off gently, slows into its own spot, and waits to come round before it gathers speed.
  const aim = DRAGON_FLY_SPEED * Math.min(1, .12 + (path.length - s.along) / 70) * Math.max(.15, Math.cos(Math.min(off, Math.PI / 2)));
  s.speed += Math.min(Math.max(aim - s.speed, -90 * dt), 45 * dt);
  s.along = Math.min(path.length, s.along + s.speed * dt);
  const at = dragonFlightAt(path, s.along);
  s.x = at.x; s.y = at.y; s.height = at.height;
  if (s.along >= path.length) { s.x = s.home.x; s.y = s.home.y; s.mode = 'land'; s.timer = 0; }
  return false;
}
