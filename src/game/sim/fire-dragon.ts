import { VIEW_ELEVATION } from './player';
import { createRoam, heldUp, mayStep, planLeg, roamTarget, type Roam } from './roam';

// The fire dragon, in native map pixels. It prowls the palace lawn beside the red dragon on all fours and, at each
// stop, turns side on to the viewer, rears, lifts its wings and breathes a long jet of fire, then settles and walks on.
export const FIRE_DRAGON_HOME = { x: 690, y: 370 };
/** How far from its post it wanders, and how far its feet keep from trees, bushes and walls, in map pixels. */
export const FIRE_DRAGON_ROAM = 150;
export const FIRE_DRAGON_BODY = 14;
/** Map pixels to one model unit: it stands 1.32 units to its wing claws and is 2.4 long with its tail. */
export const FIRE_DRAGON_UNIT = 44;
/** Ground covered by one full walk cycle (each foot steps once) in model units; the pose plants the feet to this. */
export const FIRE_DRAGON_STRIDE_UNITS = .6;
const STRIDE = FIRE_DRAGON_STRIDE_UNITS * FIRE_DRAGON_UNIT;
/** Walking speed over the ground in map pixels a second: a heavy prowl. */
export const FIRE_DRAGON_WALK = 21;
const ACCEL = 22, TURN = 1.7;
/** Ground the feet cover for each radian turned, in map pixels: it steps round, it does not spin on planted feet. */
const TURN_ARM = 20;
/** Seconds it stands at a stop before breathing fire, turning side on, and after it. */
export const FIRE_DRAGON_PAUSE = 1.2;
export const FIRE_DRAGON_REST = 1.6;
/** Seconds one fire breath takes, from rearing up to settling again. */
export const FIRE_DRAGON_BREATH = 6.4;
/** Where it faces to breathe fire: side on and a little toward the viewer, so the whole flame shows. It alternates sides. */
export const FIRE_DRAGON_AIM = 1.15;

export type FireDragonMode = 'patrol' | 'pause' | 'breath' | 'rest';
export type FireDragonState = {
  x: number; y: number; yaw: number;
  /** Ground speed in map pixels a second. */
  speed: number;
  mode: FireDragonMode; timer: number;
  /** Walk cycle angle, advanced by ground walked and by stepping round a turn. */
  gait: number;
  /** How fast the feet are stepping, in map pixels of foot travel a second (walking plus turning). */
  stepping: number;
  /** Share of that stepping that carries the body forward, 0 turning on the spot to 1 walking straight. */
  travel: number;
  /** Progress of the current fire breath, 0..1. */
  breath: number;
  /** How far the tail swings behind a turn, in radians over its whole length (a damped spring), and its speed. */
  tail: number; tailVel: number;
  /** Fire breaths finished so far. */
  breaths: number;
  /** Its wandering: the open spot it is walking to and the way there round the scenery. */
  roam: Roam;
};
export function createFireDragon(): FireDragonState {
  const roam = createRoam(FIRE_DRAGON_HOME, FIRE_DRAGON_ROAM, FIRE_DRAGON_BODY, 211);
  return { ...roam.home, yaw: FIRE_DRAGON_AIM, speed: 0, mode: 'pause', timer: FIRE_DRAGON_PAUSE, gait: 0, stepping: 0, travel: 1, breath: 0, tail: 0, tailVel: 0, breaths: 0, roam };
}

const smooth = (t: number) => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c); };
const FLAT = Math.sin(VIEW_ELEVATION);

export type FireBreath = {
  /** Lifts the chest and neck. */ rear: number;
  /** Wing shudder strength and its angle. */ flap: number; beat: number;
  /** Opens the jaws. */ roar: number;
  /** 0 wings as it carries them to 1 lifted and opened wide. */ spread: number;
  lift: number; crouch: number;
  /** How hard the flame blows, 0 none to 1 full. */
  fire: number;
};
const CALM: FireBreath = { rear: 0, flap: 0, beat: 0, roar: 0, spread: 0, lift: 0, crouch: 0, fire: 0 };
/** One fire breath as weights: it dips, rears and lifts its wings, the jaws open, the flame blows and dies, the jaws close and it settles. */
export function fireBreath(s: FireDragonState): FireBreath {
  if (s.mode !== 'breath') return CALM;
  const d = s.breath, fire = smooth((d - .25) / .07) * (1 - smooth((d - .74) / .08));
  return {
    rear: smooth((d - .04) / .16) * (1 - smooth((d - .84) / .14)),
    flap: .5 * fire, beat: d * FIRE_DRAGON_BREATH * 9,
    roar: smooth((d - .17) / .08) * (1 - smooth((d - .8) / .08)),
    spread: smooth((d - .06) / .18) * (1 - smooth((d - .82) / .16)),
    lift: 0, crouch: smooth(d / .06) * (1 - smooth((d - .08) / .1)), fire,
  };
}
/** The side it turns to for its next breath. */
const aim = (s: FireDragonState) => s.breaths % 2 ? -FIRE_DRAGON_AIM : FIRE_DRAGON_AIM;

/** Turns toward `want`, stepping the feet round, and returns how far it turned. */
function turn(s: FireDragonState, want: number, dt: number): number {
  const diff = Math.atan2(Math.sin(want - s.yaw), Math.cos(want - s.yaw));
  const by = diff * (1 - Math.exp(-TURN * dt));
  s.yaw += by;
  return Math.abs(by);
}

/** Advances the walk cycle by the ground walked and the ground the feet cover turning. */
function stepFeet(s: FireDragonState, walked: number, turned: number, dt: number) {
  const round = turned * TURN_ARM, total = walked + round;
  s.gait += total / STRIDE * Math.PI * 2;
  if (dt > 0) s.stepping += (total / dt - s.stepping) * (1 - Math.exp(-10 * dt));
  if (total > 1e-6) s.travel += (walked / total - s.travel) * (1 - Math.exp(-8 * dt));
}

// The tail trails a turn: it is pulled toward the side the body is turning away from and swings back past the middle.
const TAIL_DRAG = .55, TAIL_MAX = .8, TAIL_SPRING = 5.2, TAIL_DAMPING = .34;

/** Advances the dragon. Returns true on the single step in which a fire breath ends. */
export function stepFireDragon(s: FireDragonState, delta: number): boolean {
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

function advance(s: FireDragonState, dt: number): boolean {
  if (s.mode === 'breath') {
    s.breath += dt / FIRE_DRAGON_BREATH;
    s.speed = 0; stepFeet(s, 0, 0, dt);
    if (s.breath < 1) return false;
    s.breath = 0; s.breaths += 1; s.mode = 'rest'; s.timer = FIRE_DRAGON_REST;
    return true;
  }
  if (s.mode === 'pause' || s.mode === 'rest') {
    s.speed -= Math.min(s.speed, ACCEL * 2 * dt);
    const walked = s.speed * dt;
    const cx = s.x + Math.sin(s.yaw) * walked, cy = s.y + Math.cos(s.yaw) * walked * FLAT;
    if (mayStep(s.roam, cx, cy)) { s.x = cx; s.y = cy; } else s.speed = 0;
    s.timer -= dt;
    if (s.mode === 'pause') {
      const to = aim(s), off = Math.atan2(Math.sin(to - s.yaw), Math.cos(to - s.yaw));
      stepFeet(s, walked, turn(s, to, dt), dt);
      // It breathes fire only once it stands still and side on.
      if (s.timer <= 0 && Math.abs(off) < .1 && s.stepping < 1.5) { s.mode = 'breath'; s.breath = 0; }
    } else {
      stepFeet(s, walked, 0, dt);
      if (s.timer <= 0) { s.mode = 'patrol'; planLeg(s.roam, s); }
    }
    return false;
  }
  const target = roamTarget(s.roam, s, 7);
  if (!target) { s.mode = 'pause'; s.timer = FIRE_DRAGON_PAUSE; return false; }
  const last = s.roam.path.length <= 1;
  // Distances on the ground: the map is seen from above at an angle, so up/down pixels count for more.
  const dx = target.x - s.x, dz = (target.y - s.y) / FLAT, far = Math.hypot(dx, dz);
  if (far < .6) { s.roam.path = []; s.mode = 'pause'; s.timer = FIRE_DRAGON_PAUSE; return false; }
  const want = Math.atan2(dx, dz), off = Math.abs(Math.atan2(Math.sin(want - s.yaw), Math.cos(want - s.yaw)));
  const turned = turn(s, want, dt);
  // It walks where it faces, so it comes round in an arc: slowly while far off line, easing up as it arrives.
  const pace = FIRE_DRAGON_WALK * Math.max(.12, Math.cos(Math.min(off * 1.3, Math.PI / 2))) * (last ? Math.min(1, .25 + far / 10) : 1);
  s.speed += Math.min(Math.max(pace - s.speed, -ACCEL * 2 * dt), ACCEL * dt);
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
