// The red dragon's body pose as pure maths: a four-footed walk with planted feet (each leg solved as a two-bone
// reach to where its foot stands), the wing beat, the tail's travelling wave, the neck and the jaws, in the
// skeleton's own units (model faces +z, x is its left, ground at y = 0). Every bone's bind rotation is identity,
// so a bone's rotation in model space is its turn away from the sculpted pose. Joint positions: scripts/dragon/joints.py.
import rig from './dragon-rig.json';

export const DRAGON_BONES = [
  'Hips', 'Spine', 'Chest', 'Neck', 'Neck2', 'Head', 'Jaw',
  'LArm', 'LFore', 'LPaw', 'RArm', 'RFore', 'RPaw', 'LThigh', 'LShin', 'LFoot', 'RThigh', 'RShin', 'RFoot',
  'LWingArm', 'LWingFore', 'LFinger1', 'LFinger2', 'LFinger3', 'LFinger4', 'RWingArm', 'RWingFore', 'RFinger1', 'RFinger2', 'RFinger3', 'RFinger4',
  'Tail1', 'Tail2', 'Tail3', 'Tail4', 'Tail5', 'Tail6', 'Tail7', 'Tail8',
] as const;
export type DragonBone = typeof DRAGON_BONES[number];
export type Vec = [number, number, number];
/** x, y, z, w */
export type Quat = [number, number, number, number];
export type DragonPose = {
  /** Each bone's rotation relative to its parent. */
  local: Record<DragonBone, Quat>;
  /** How far the hips sit from their bind position. */
  hips: Vec;
};
export type DragonPoseInput = {
  /** Walk cycle angle: one full turn steps every foot once, in the order left hind, left fore, right hind, right fore. */
  gait: number;
  /** 0 standing to 1 stepping. */
  walk: number;
  /** Share of each step that carries the body forward: 1 walking straight, 0 stepping on the spot to turn. */
  travel: number;
  /** Seconds, for breathing, looking around and the idle tail. */
  time: number;
  /** Flight weights from dragonDisplay. */
  rear: number; flap: number; beat: number; roar: number; spread: number; lift: number; crouch: number;
  /** How far the tail swings behind a turn, in radians over its whole length. */
  tail: number;
};

const vec = (a: readonly number[] | undefined): Vec => [a?.[0] ?? 0, a?.[1] ?? 0, a?.[2] ?? 0];
/** A sculpt's joints: where each bone starts in model space. */
export type DragonRig = { head: Record<string, number[]> };
/** What differs between sculpts driven by the same pose. */
export type DragonTune = {
  /** How far ahead of its sculpted spot each foot's stride is centred. */
  centre?: Partial<Record<DragonLeg, number>>;
  /** The jaw's angle at rest and how much further it opens to roar, in radians. */
  jaw?: readonly [number, number];
  /** How far the head tips up to roar, in radians. */
  roarLift?: number;
  /** 'fan': sculpted spread out sideways, folding along the back. 'raised': sculpted half open above the back, staying there. */
  wings?: 'fan' | 'raised';
};

const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: Vec) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: Vec): Vec => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

const IDENTITY: Quat = [0, 0, 0, 1];
const X: Vec = [1, 0, 0], Y: Vec = [0, 1, 0], Z: Vec = [0, 0, 1];
function about(axis: Vec, angle: number): Quat { const s = Math.sin(angle / 2); return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)]; }
function qmul(a: Quat, b: Quat): Quat {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}
const inv = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];
function turn(q: Quat, v: Vec): Vec {
  const u: Vec = [q[0], q[1], q[2]], t = mul(cross(u, v), 2);
  return add(add(v, mul(t, q[3])), cross(u, t));
}
/** The shortest turn taking unit vector `from` to unit vector `to`. */
function arc(from: Vec, to: Vec): Quat {
  const d = dot(from, to);
  if (d < -.9999) return about(unit(Math.abs(from[0]) < .9 ? cross(from, X) : cross(from, Y)), Math.PI);
  const c = cross(from, to), w = 1 + d, l = Math.hypot(c[0], c[1], c[2], w) || 1;
  return [c[0] / l, c[1] / l, c[2] / l, w / l];
}
/** Yaw, then roll, then pitch: positive pitch tips the nose down, positive yaw turns to the dragon's left. */
const ypr = (yaw: number, pitch: number, roll: number): Quat => qmul(qmul(about(Y, yaw), about(Z, roll)), about(X, pitch));

const smooth = (t: number) => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c); };
const frac = (v: number) => v - Math.floor(v);
const TAU = Math.PI * 2;

export type DragonLeg = 'LH' | 'LF' | 'RH' | 'RF';
type LegSpec = {
  upper: DragonBone; lower: DragonBone; foot: DragonBone; root: 'Hips' | 'Chest';
  /** Where in the cycle this foot lands. */
  offset: number;
  /** How far ahead of its sculpted spot the foot's stride is centred. */
  centre: number;
  lift: number; curl: number;
};
/** A walking gait: one foot in the air at a time, each fore foot following the hind foot on its own side. */
const LEGS: Record<DragonLeg, LegSpec> = {
  LH: { upper: 'LThigh', lower: 'LShin', foot: 'LFoot', root: 'Hips', offset: 0, centre: 0, lift: .1, curl: .6 },
  LF: { upper: 'LArm', lower: 'LFore', foot: 'LPaw', root: 'Chest', offset: .25, centre: -.1, lift: .13, curl: .95 },
  RH: { upper: 'RThigh', lower: 'RShin', foot: 'RFoot', root: 'Hips', offset: .5, centre: -.02, lift: .1, curl: .6 },
  RF: { upper: 'RArm', lower: 'RFore', foot: 'RPaw', root: 'Chest', offset: .75, centre: -.1, lift: .13, curl: .95 },
};
/** Share of the cycle a foot spends on the ground: three feet are always down. */
export const DRAGON_STANCE = .76;

export const createDragonPose = (): DragonPose => ({
  local: Object.fromEntries(DRAGON_BONES.map(n => [n, [...IDENTITY] as Quat])) as Record<DragonBone, Quat>, hips: [0, 0, 0],
});

/** The pose functions for one sculpt. */
export function createDragonKit(rig: DragonRig, tune: DragonTune = {}) {
  const HEAD = Object.fromEntries(DRAGON_BONES.map(n => [n, vec(rig.head[n])])) as Record<DragonBone, Vec>;
  const [jawRest, jawOpen] = tune.jaw ?? [0, .3], roarLift = tune.roarLift ?? .3;

  /** Where one foot's ankle stands in model space, and how far its toes curl down, at this point of the walk. */
  function dragonFoot(leg: DragonLeg, gait: number, walk: number, travel: number, stride: number): { at: Vec; curl: number } {
    const spec = LEGS[leg], rest = HEAD[spec.foot], p = frac(gait / TAU - spec.offset), half = DRAGON_STANCE * stride / 2 * travel;
    let z: number, lift = 0, curl = 0;
    if (p < DRAGON_STANCE) z = half * (1 - 2 * p / DRAGON_STANCE);
    else {
      // In the air: the foot peels off, is picked up quickly, carried forward and reaches out to land flat.
      const v = (p - DRAGON_STANCE) / (1 - DRAGON_STANCE), up = Math.sin(Math.PI * v ** .75);
      z = half * (2 * smooth(v) - 1); lift = spec.lift * up; curl = spec.curl * Math.sin(Math.PI * Math.min(1, v * 1.25)) * (1 - .5 * v);
    }
    return { at: [rest[0], rest[1] + lift * walk, rest[2] + ((tune.centre?.[leg] ?? spec.centre) + z) * walk], curl: curl * walk };
  }

  /** Two-bone reach: the model-space rotations of the upper and lower leg that put the ankle on `target`, bending the way the sculpt bends. */
  function reach(spec: LegSpec, hip: Vec, target: Vec, parent: Quat): { upper: Quat; lower: Quat } {
    const a0 = HEAD[spec.upper], b0 = HEAD[spec.lower], c0 = HEAD[spec.foot];
    const u0 = sub(b0, a0), v0 = sub(c0, b0), e0 = unit(sub(c0, a0)), n0 = unit(cross(u0, v0));
    const a = len(u0), b = len(v0), want = sub(target, hip);
    const d = Math.min(Math.max(len(want), Math.abs(a - b) + .01), (a + b) * .995);
    const signed = (from: Vec, to: Vec) => Math.atan2(dot(n0, cross(from, to)), dot(from, to));
    const s0 = signed(e0, u0), alpha = Math.acos(Math.min(1, Math.max(-1, (a * a + d * d - b * b) / (2 * a * d))));
    const bendUpper = about(n0, Math.sign(s0) * alpha - s0);
    const bendLower = about(n0, signed(v0, sub(mul(e0, d), turn(bendUpper, u0))));
    const swing = qmul(arc(turn(parent, e0), unit(want)), parent);
    return { upper: qmul(swing, bendUpper), lower: qmul(swing, bendLower) };
  }

  const deg = Math.PI / 180;
  // Wing finger fan: how far each finger closes toward the innermost one when the wing folds (left wing, about +z).
  const FOLD = [-60, -32, -18, 0] as const;
  // The folded wing, in degrees: the arm and forearm lie back along the spine and the closed fan hinges back at the wrist.
  const FOLD_ARM_PITCH = -48, FOLD_ARM_ROLL = 8, FOLD_FORE_PITCH = -38, FOLD_FINGER_PITCH = 116;
  // In flight each foot is drawn up under the body: [up, forward] in model units, hind and fore.
  const TUCK = { Hips: [.1, .07], Chest: [.15, -.1] } as const;

  /** Writes the whole body's pose into `out` and returns it. `stride` is the ground one walk cycle covers, in model units. */
  function dragonPose(input: DragonPoseInput, stride: number, out: DragonPose): DragonPose {
    const { gait: g, time: t, rear, flap, roar, lift, crouch } = input;
    const spread = Math.min(1, Math.max(0, input.spread)), fold = 1 - spread;
    const walk = Math.min(1, Math.max(0, input.walk)), still = 1 - walk;
    const breath = Math.sin(t * 1.5);
    const set = (name: DragonBone, q: Quat) => { const o = out.local[name]; o[0] = q[0]; o[1] = q[1]; o[2] = q[2]; o[3] = q[3]; };

    // Body: the hips and shoulders each dip as their own pair of legs passes, the spine bends side to side toward
    // the hind foot reaching forward, and the weight shifts over the feet still on the ground.
    // A prowl: low to the ground, the spine swinging like a lizard's, shoulders and hips rolling over the planted feet.
    const hipYaw = .13 * walk * Math.sin(g + .5), chestYaw = -.11 * walk * Math.sin(g - 1.07);
    const hipRoll = .06 * walk * Math.sin(g + 1.2), chestRoll = -.065 * walk * Math.sin(g - .4);
    // In the air the body hangs nose up from the wings and rocks with each beat.
    const rock = flap * lift * Math.sin(input.beat - .5);
    const hipPitch = -.035 * walk + .025 * walk * Math.sin(2 * g + .6) - .16 * lift + .025 * rock, chestPitch = -.15 * rear - .2 * lift + .04 * rock + .012 * breath + .05 * walk - .028 * walk * Math.sin(2 * g + 2.1);
    const hips = ypr(hipYaw, hipPitch - .03 * rear, hipRoll);
    const chest = ypr(chestYaw, chestPitch, chestRoll);
    const spine = ypr((hipYaw + chestYaw) / 2, (hipPitch + chestPitch) / 2 - .02 * rear, (hipRoll + chestRoll) / 2);
    out.hips[0] = .03 * walk * Math.sin(g + 2.2);
    out.hips[1] = -.03 * walk - .016 * walk * Math.cos(2 * g + .4) + .004 * breath * still - .012 * rear * (1 - lift) - .06 * crouch + .045 * rock;
    out.hips[2] = .016 * walk * Math.sin(2 * g);
    const hipsAt = add(HEAD.Hips, out.hips);
    const spineAt = add(hipsAt, turn(hips, sub(HEAD.Spine, HEAD.Hips)));
    const chestAt = add(spineAt, turn(spine, sub(HEAD.Chest, HEAD.Spine)));
    set('Hips', hips); set('Spine', qmul(inv(hips), spine)); set('Chest', qmul(inv(spine), chest));

    // Legs: each ankle is put where its foot stands on the ground, so a planted foot stays planted while the body moves over it.
    for (const leg of ['LH', 'LF', 'RH', 'RF'] as const) {
      const spec = LEGS[leg], parent = spec.root === 'Hips' ? hips : chest, origin = spec.root === 'Hips' ? hipsAt : chestAt;
      const hip = add(origin, turn(parent, sub(HEAD[spec.upper], HEAD[spec.root])));
      const foot = dragonFoot(leg, g, walk, input.travel, stride), tuck = TUCK[spec.root], dangle = lift * .012 * Math.sin(input.beat - 1.4 - spec.offset * 3);
      // Off the ground the foot leaves its spot: drawn up under the body, swinging a little behind each beat, toes hanging.
      const at: Vec = [foot.at[0], foot.at[1] + lift * tuck[0] + out.hips[1] * lift + dangle, foot.at[2] + lift * tuck[1] + dangle];
      const { upper, lower } = reach(spec, hip, at, parent);
      set(spec.upper, qmul(inv(parent), upper)); set(spec.lower, qmul(inv(upper), lower)); set(spec.foot, qmul(inv(lower), about(X, foot.curl + .55 * lift)));
    }

    // Neck and head: the neck takes out the shoulders' swing so the head rides level, looks around slowly, and
    // stretches up and forward to roar.
    const look = .2 * Math.sin(t * .37) + .09 * Math.sin(t * .83 + 1), nod = .05 * Math.sin(t * .53 + .7);
    const shake = roar * (.02 * Math.sin(t * 31) + .014 * Math.sin(t * 47));
    // Walking, the neck reaches forward and low and the head stays level, nodding a little behind each fore step.
    set('Neck', ypr(-chestYaw * .5 + look * .3, -.1 * rear - chestPitch * .4 + nod * .4 + walk * (.2 + .05 * Math.sin(2 * g + 1.2)), -chestRoll * .5));
    set('Neck2', ypr(-chestYaw * .5 + look * .35, -.08 * rear + .1 * roar + nod * .3 + walk * (.1 + .05 * Math.sin(2 * g + .5)), -chestRoll * .5));
    set('Head', ypr(look * .45 + shake, .16 * rear - roarLift * roar + nod * .5 - walk * (.3 + .04 * Math.sin(2 * g + .2)), .06 * Math.sin(t * .29) + shake));
    // The sculpt's mouth is open: it hangs a little less open at rest, pants with the breath and gapes to roar.
    set('Jaw', about(X, jawRest + .035 * breath * (1 - roar) + jawOpen * roar + .02 * roar * Math.sin(t * 39)));

    // Wings: folded along the back on the ground, riding the body's bounce; in flight they open and beat, the arm
    // leading and the hand and fingers trailing behind it, the fan opening on the way down and closing on the way up.
    const sway = Math.sin(t * .9), stroke = Math.sin(input.beat), late = Math.sin(input.beat - .9), later = Math.sin(input.beat - 1.7);
    const bounce = walk * Math.sin(2 * g + 2.6), bounceLate = walk * Math.sin(2 * g + 1.7), settle = fold * (1.2 * breath * still + 1.5 * bounce);
    for (const [side, m] of [['L', 1], ['R', -1]] as const) {
      if (tune.wings === 'raised') {
        // Sculpted half open above the back: they breathe with the body, rock with the walk, and lift and open wide,
        // shuddering, when it rears to breathe fire.
        const up = 3 * breath * still + 4 * bounce + 16 * spread + flap * 7 * stroke, open = 2 * sway * still + 11 * spread + flap * 5 * late;
        set(`${side}WingArm`, ypr(m * (-9 * spread - flap * 3 * stroke) * deg, (-6 * spread + 2 * bounceLate) * deg, m * up * deg));
        set(`${side}WingFore`, ypr(m * -open * .5 * deg, 0, m * (5 * spread + flap * 5 * late + 1.5 * bounceLate) * deg));
        for (let i = 0; i < 4; i++) set(`${side}Finger${(i + 1) as 1 | 2 | 3 | 4}`, ypr(m * -(open * (.4 + i * .35) + flap * (2 + i) * later) * deg, (1.5 * bounceLate * (1 + i * .4) + flap * 3 * later) * deg, 0));
        continue;
      }
      // m mirrors the turns about the up and forward axes for the right wing; pitch about the sideways axis is shared.
      const armPitch = (FOLD_ARM_PITCH * fold + flap * (10 + 38 * stroke) + settle + 1.5 * sway * still * spread) * deg;
      const armRoll = (FOLD_ARM_ROLL * fold - flap * (8 + 17 * stroke) - 1.5 * sway * still * spread) * deg;
      set(`${side}WingArm`, ypr(m * -flap * 7 * stroke * deg, armPitch, m * armRoll));
      set(`${side}WingFore`, ypr(0, (FOLD_FORE_PITCH * fold + flap * 18 * late + 1.5 * fold * bounceLate) * deg, m * -flap * 9 * late * deg));
      FOLD.forEach((closed, i) => {
        const fan = flap * (6 - i * 1.5) * later, trail = flap * (13 + i * 2.5) * later;
        // The fan closes in its own plane, then the whole hand hinges at the wrist.
        set(`${side}Finger${(i + 1) as 1 | 2 | 3 | 4}`, qmul(about(X, (FOLD_FINGER_PITCH * fold + trail + fold * (1 + i * .5) * bounceLate) * deg), about(Z, m * (closed * fold + fan + 1.2 * sway * still * spread * (2 - i)) * deg)));
      });
    }

    // Tail: it carries on from the spine. A wave starts at the hips and runs to the tip, growing as it goes: it answers
    // the stride when walking and sways slowly at rest, with a quick flick of the tip now and then. It swings out
    // behind a turn and back past the middle, rises and falls with the body's bounce, and in the air it hangs lower
    // and ripples behind each wing beat.
    const flick = Math.max(0, Math.sin(t * .55 + 1)) ** 14 * still * (1 - lift);
    for (let i = 0; i < 8; i++) {
      const along = (i + 1) / 8, late = i * .62;
      const stride = (2.4 + i * 1.25) * walk * Math.sin(g + Math.PI - .4 - late) + (.5 + i * .3) * walk * Math.sin(2 * g - late * 1.3);
      const idle = (1.4 + i * 1.05) * still * (Math.sin(t * 1.05 - late * .8) + .35 * Math.sin(t * .43 + 2 - late * .5));
      const air = lift * (1.2 + i * .7) * Math.sin(input.beat * .5 - late);
      const whip = i > 3 ? flick * (i - 3) * 7 * Math.sin(t * 11 - i * .9) : 0;
      const swing = input.tail * along / 4.5;
      const yaw = (stride + idle + air + whip) * deg + swing - (i === 0 ? hipYaw * .7 : 0);
      const ride = (.5 + i * .4) * walk * Math.sin(2 * g + 1 - late) + (.5 + i * .3) * still * Math.sin(t * .7 - late * .6);
      const beat = flap * lift * (1 + i * .75) * Math.sin(input.beat - 1.2 - late * .8);
      const pitch = (ride + beat - lift * (2 + along * 3.5) - crouch * 2 * along + rear * (1 - lift) * 1.5 * along) * deg - (i === 0 ? hipPitch * .6 : 0);
      set(`Tail${(i + 1) as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`, ypr(yaw, pitch, 0));
    }
    return out;
  }

  /** Where a pose puts a leg's ankle in model space, worked back from its bone rotations (for checks). */
  function dragonAnkle(pose: DragonPose, leg: DragonLeg): Vec {
    const spec = LEGS[leg], chain: DragonBone[] = spec.root === 'Hips' ? ['Hips'] : ['Hips', 'Spine', 'Chest'];
    chain.push(spec.upper, spec.lower, spec.foot);
    let at = add(HEAD.Hips, pose.hips), world: Quat = IDENTITY;
    for (let i = 0; i < chain.length - 1; i++) {
      const bone = chain[i], next = chain[i + 1];
      if (!bone || !next) break;
      world = qmul(world, pose.local[bone]);
      at = add(at, turn(world, sub(HEAD[next], HEAD[bone])));
    }
    return at;
  }

  return { pose: dragonPose, foot: dragonFoot, ankle: dragonAnkle, joints: HEAD };
}
export type DragonKit = ReturnType<typeof createDragonKit>;

// The red dragon's sculpt: its mouth is open (it hangs a little less open at rest) and its fore feet stride ahead of their sculpted spot.
const red = createDragonKit(rig, { centre: { LF: -.1, RH: -.02, RF: -.1 }, jaw: [-.12, .3], roarLift: .3, wings: 'fan' });
export const dragonPose = red.pose, dragonFoot = red.foot, dragonAnkle = red.ankle;
