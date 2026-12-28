import { VIEW_ELEVATION } from './player';
import { createRoam, heldUp, mayStep, planLeg, roamTarget, type Roam } from './roam';

// The red dragon, in native map pixels. It prowls a beat on the palace lawn, well clear of the fight board, on all fours with its wings folded and,
// at each stop, squares up to the viewer, opens its wings, beats them and flies up, roars in the air and lands again.
export const DRAGON_HOME = { x: 850, y: 300 };
/** How far from its post it wanders, and how far its feet keep from trees, bushes and walls, in map pixels. */
export const DRAGON_ROAM = 210;
export const DRAGON_BODY = 13;
/** Map pixels to one model unit: the dragon stands 1.58 units to its wing claws and is 2 long. */
export const DRAGON_UNIT = 41.2;
/** Ground covered by one full walk cycle (each foot steps once) in model units; the pose plants the feet to this. */
export const DRAGON_STRIDE_UNITS = .56;
const STRIDE = DRAGON_STRIDE_UNITS * DRAGON_UNIT;
/** Walking speed over the ground in map pixels a second: a heavy prowl, each foot stepping about every 1.2 seconds. */
export const DRAGON_WALK = 19.5;
const ACCEL = 22, TURN = 1.7;
/** Ground the feet cover for each radian turned, in map pixels: the dragon steps round, it does not spin on planted feet. */
const TURN_ARM = 18;
/** Seconds it stands at a stop before the wing display, turning to face out of the map, and after it. */
export const DRAGON_PAUSE = 1.4;
export const DRAGON_REST = 1.3;
export const DRAGON_DISPLAY_TIME = 7.6;
/** Wing beats in one flight. */
export const DRAGON_BEATS = 14;
/** How high it flies, in model units (it stands 1.58 tall). */
export const DRAGON_FLY_HEIGHT = 1.9;
/** Where it faces to display: out of the map and a little to its left, so both wings show. */
export const DRAGON_DISPLAY_YAW = .35;

export type DragonMode = 'patrol' | 'pause' | 'display' | 'rest';
export type DragonState = {
  x: number; y: number; yaw: number;
  /** Ground speed in map pixels a second. */
  speed: number;
  mode: DragonMode; timer: number; waypoint: number;
  /** Walk cycle angle, advanced by ground walked and by stepping round a turn. */
  gait: number;
  /** How fast the feet are stepping, in map pixels of foot travel a second (walking plus turning). */
  stepping: number;
  /** Share of that stepping that carries the body forward, 0 turning on the spot to 1 walking straight. */
  travel: number;
  /** Progress of the current flight, 0..1. */
  display: number;
  /** Height of the feet above the ground in model units: 0 except in flight. */
  height: number;
  /** How far the tail swings behind a turn, in radians over its whole length (a damped spring), and its speed. */
  tail: number; tailVel: number;
  /** Displays finished so far. */
  displays: number;
  /** Its wandering: the open spot it is walking to and the way there round the scenery. */
  roam: Roam;
};
export function createDragon(): DragonState {
  const roam = createRoam(DRAGON_HOME, DRAGON_ROAM, DRAGON_BODY, 83);
  return { ...roam.home, yaw: DRAGON_DISPLAY_YAW, speed: 0, mode: 'pause', timer: DRAGON_PAUSE, waypoint: 0, gait: 0, stepping: 0, travel: 1, display: 0, height: 0, tail: 0, tailVel: 0, displays: 0, roam };
}

const smooth = (t: number) => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c); };
const FLAT = Math.sin(VIEW_ELEVATION);

export type DragonDisplay = {
  /** Lifts the chest and neck. */ rear: number;
  /** Wing beat strength and stroke angle. */ flap: number; beat: number;
  /** Opens the jaws. */ roar: number;
  /** 0 wings folded along the back to 1 fully open. */ spread: number;
  /** 0 on the ground to 1 at full height. */ lift: number;
  /** The dip before it springs off the ground. */ crouch: number;
};
const GROUNDED: DragonDisplay = { rear: 0, flap: 0, beat: 0, roar: 0, spread: 0, lift: 0, crouch: 0 };
/** The flight as weights: the wings open, it crouches, beats its wings and rises, hovers and roars, comes down still beating and folds its wings. */
export function dragonDisplay(display: number): DragonDisplay {
  if (display <= 0 || display >= 1) return GROUNDED;
  const d = display;
  return {
    rear: smooth((d - .03) / .12) * (1 - smooth((d - .86) / .12)),
    flap: smooth((d - .08) / .06) * (1 - smooth((d - .88) / .06)),
    beat: (d - .08) / .86 * DRAGON_BEATS * Math.PI * 2,
    roar: smooth((d - .42) / .06) * (1 - smooth((d - .56) / .08)),
    spread: smooth(d / .09) * (1 - smooth((d - .91) / .09)),
    lift: smooth((d - .14) / .22) * (1 - smooth((d - .64) / .22)),
    crouch: smooth((d - .04) / .08) * (1 - smooth((d - .13) / .05)),
  };
}

/** Turns toward `want`, stepping the feet round, and returns how far off it still is. */
function turn(s: DragonState, want: number, dt: number): number {
  const diff = Math.atan2(Math.sin(want - s.yaw), Math.cos(want - s.yaw));
  const by = diff * (1 - Math.exp(-TURN * dt));
  s.yaw += by;
  return Math.abs(by);
}

/** Advances the walk cycle by the ground walked and the ground the feet cover turning. */
function stepFeet(s: DragonState, walked: number, turned: number, dt: number) {
  const round = turned * TURN_ARM, total = walked + round;
  s.gait += total / STRIDE * Math.PI * 2;
  if (dt > 0) s.stepping += (total / dt - s.stepping) * (1 - Math.exp(-10 * dt));
  if (total > 1e-6) s.travel += (walked / total - s.travel) * (1 - Math.exp(-8 * dt));
}

// The tail trails a turn: it is pulled toward the side the body is turning away from and swings back past the middle.
const TAIL_DRAG = .55, TAIL_MAX = .8, TAIL_SPRING = 5.2, TAIL_DAMPING = .34;

/** Advances the dragon. Returns true on the single step in which a flight ends. */
export function stepDragon(s: DragonState, delta: number): boolean {
  const dt = Math.min(Math.max(delta, 0), .05), yaw = s.yaw;
  const done = advance(s, dt);
  s.height = s.mode === 'display' ? dragonDisplay(s.display).lift * DRAGON_FLY_HEIGHT : 0;
  if (dt > 0) {
    const rate = Math.atan2(Math.sin(s.yaw - yaw), Math.cos(s.yaw - yaw)) / dt;
    const want = Math.min(TAIL_MAX, Math.max(-TAIL_MAX, -rate * TAIL_DRAG));
    s.tailVel += (TAIL_SPRING * TAIL_SPRING * (want - s.tail) - 2 * TAIL_DAMPING * TAIL_SPRING * s.tailVel) * dt;
    s.tail += s.tailVel * dt;
  }
  return done;
}

function advance(s: DragonState, dt: number): boolean {
  if (s.mode === 'display') {
    s.display += dt / DRAGON_DISPLAY_TIME;
    s.speed = 0; stepFeet(s, 0, 0, dt);
    if (s.display < 1) return false;
    s.display = 0; s.displays += 1; s.mode = 'rest'; s.timer = DRAGON_REST;
    return true;
  }
  if (s.mode === 'pause' || s.mode === 'rest') {
    s.speed -= Math.min(s.speed, ACCEL * 2 * dt);
    const walked = s.speed * dt;
    const cx = s.x + Math.sin(s.yaw) * walked, cy = s.y + Math.cos(s.yaw) * walked * FLAT;
    if (mayStep(s.roam, cx, cy)) { s.x = cx; s.y = cy; } else s.speed = 0;
    s.timer -= dt;
    if (s.mode === 'pause') {
      const want = Math.atan2(Math.sin(DRAGON_DISPLAY_YAW - s.yaw), Math.cos(DRAGON_DISPLAY_YAW - s.yaw));
      stepFeet(s, walked, turn(s, DRAGON_DISPLAY_YAW, dt), dt);
      if (s.timer <= 0 && Math.abs(want) < .1 && s.stepping < 1.5) { s.mode = 'display'; s.display = 0; }
    } else {
      stepFeet(s, walked, 0, dt);
      if (s.timer <= 0) { s.mode = 'patrol'; s.waypoint += 1; planLeg(s.roam, s); }
    }
    return false;
  }
  const target = roamTarget(s.roam, s, 7);
  if (!target) { s.mode = 'pause'; s.timer = DRAGON_PAUSE; return false; }
  const last = s.roam.path.length <= 1;
  // Distances on the ground: the map is seen from above at an angle, so up/down pixels count for more.
  const dx = target.x - s.x, dz = (target.y - s.y) / FLAT, far = Math.hypot(dx, dz);
  if (far < .6) { s.roam.path = []; s.mode = 'pause'; s.timer = DRAGON_PAUSE; return false; }
  const want = Math.atan2(dx, dz), off = Math.abs(Math.atan2(Math.sin(want - s.yaw), Math.cos(want - s.yaw)));
  const turned = turn(s, want, dt);
  // It walks where it faces, so it comes round in an arc: slowly while far off line, easing up as it arrives.
  const aim = DRAGON_WALK * Math.max(.12, Math.cos(Math.min(off * 1.3, Math.PI / 2))) * (last ? Math.min(1, .25 + far / 10) : 1);
  s.speed += Math.min(Math.max(aim - s.speed, -ACCEL * 2 * dt), ACCEL * dt);
  // Close in and nearly on line it finishes straight onto the mark instead of circling it.
  const walked = Math.min(far, s.speed * dt), direct = far < 4 || off < .12;
  const hx = direct ? dx / far : Math.sin(s.yaw), hz = direct ? dz / far : Math.cos(s.yaw);
  // It never steps onto a tree, a bush or a wall: where its arc would, it goes straight for the corner instead,
  // and held up even so it stands, keeps turning and looks for another way.
  let x = s.x + hx * walked, y = s.y + hz * walked * FLAT;
  if (!mayStep(s.roam, x, y)) { x = s.x + dx / far * walked; y = s.y + dz / far * walked * FLAT; }
  if (walked > 0 && !mayStep(s.roam, x, y)) { s.speed = 0; stepFeet(s, 0, turned, dt); heldUp(s.roam, s, dt); return false; }
  s.x = x; s.y = y; s.roam.held = 0;
  stepFeet(s, walked, turned, dt);
  return false;
}
