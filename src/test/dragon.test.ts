import { describe, expect, it } from 'vitest';
import { canStand } from '@/game/sim/ground';
import { createDragonPose, dragonAnkle, dragonFoot, dragonPose, DRAGON_STANCE, type DragonLeg } from '@/game/dragon-pose';
import { createDragon, dragonDisplay, stepDragon, DRAGON_FLY_HEIGHT, DRAGON_STRIDE_UNITS } from '@/game/sim/dragon';

const LEGS: DragonLeg[] = ['LH', 'LF', 'RH', 'RF'];
const TAU = Math.PI * 2;

describe('dragon walk', () => {
  it('keeps a planted foot on its spot: it moves back exactly as far as the body walks forward', () => {
    for (const leg of LEGS) {
      const offset = { LH: 0, LF: .25, RH: .5, RF: .75 }[leg];
      const a = dragonFoot(leg, (offset + .1) * TAU, 1, 1, DRAGON_STRIDE_UNITS), b = dragonFoot(leg, (offset + .4) * TAU, 1, 1, DRAGON_STRIDE_UNITS);
      expect(a.at[2] - b.at[2]).toBeCloseTo(.3 * DRAGON_STRIDE_UNITS, 6);
      expect(a.at[1]).toBe(b.at[1]);
    }
  });

  it('has at most one foot in the air at a time', () => {
    for (let i = 0; i < 200; i++) {
      const gait = i / 200 * TAU;
      const lifted = LEGS.filter(leg => dragonFoot(leg, gait, 1, 1, DRAGON_STRIDE_UNITS).at[1] > dragonFoot(leg, 0, 0, 1, DRAGON_STRIDE_UNITS).at[1] + 1e-6);
      expect(lifted.length).toBeLessThanOrEqual(1);
    }
    expect(DRAGON_STANCE).toBeGreaterThanOrEqual(.74);
  });

  it('reaches every foot target with the leg bones through the whole cycle', () => {
    const pose = createDragonPose();
    for (let i = 0; i < 120; i++) {
      const gait = i / 120 * TAU;
      dragonPose({ gait, walk: 1, travel: 1, time: i * .1, rear: 0, flap: 0, beat: 0, roar: 0, spread: 0, lift: 0, crouch: 0, tail: 0 }, DRAGON_STRIDE_UNITS, pose);
      for (const leg of LEGS) {
        const want = dragonFoot(leg, gait, 1, 1, DRAGON_STRIDE_UNITS).at, got = dragonAnkle(pose, leg);
        expect(Math.hypot(got[0] - want[0], got[1] - want[1], got[2] - want[2])).toBeLessThan(.004);
      }
    }
  });
});

describe('dragon beat', () => {
  it('wanders on open ground, never onto trees, bushes or walls, flying once at each stop', () => {
    const s = createDragon();
    const stops = new Set<string>();
    for (let i = 0; i < 60 * 400 && s.displays < 5; i++) {
      if (stepDragon(s, 1 / 60)) stops.add(`${Math.round(s.x / 20)},${Math.round(s.y / 20)}`);
      expect(canStand(s.x, s.y, 2)).toBe(true);
    }
    expect(s.displays).toBe(5);
    expect(stops.size).toBeGreaterThanOrEqual(3);
  });

  it('keeps its wings folded and its feet on the ground whenever it is not flying', () => {
    const s = createDragon();
    for (let i = 0; i < 60 * 120; i++) {
      stepDragon(s, 1 / 60);
      if (s.mode === 'display') continue;
      expect(dragonDisplay(s.display).spread).toBe(0);
      expect(s.height).toBe(0);
    }
  });

  it('flies up to full height beating its wings, and is back on the ground with them folded when the flight ends', () => {
    const s = createDragon();
    let top = 0, flights = 0;
    for (let i = 0; i < 60 * 60 && flights < 1; i++) {
      const ended = stepDragon(s, 1 / 60);
      if (s.mode === 'display') {
        const show = dragonDisplay(s.display);
        top = Math.max(top, s.height);
        // It never leaves the ground without open, beating wings.
        if (s.height > .01) { expect(show.spread).toBeGreaterThan(.99); expect(show.flap).toBeGreaterThan(.5); }
      }
      if (ended) { flights++; expect(s.height).toBe(0); }
    }
    expect(flights).toBe(1);
    expect(top).toBeCloseTo(DRAGON_FLY_HEIGHT, 2);
    expect(dragonDisplay(.999).spread).toBeLessThan(.01);
  });

  it('swings its tail out behind a turn and lets it settle back to the middle', () => {
    const s = createDragon();
    let swung = 0;
    for (let i = 0; i < 60 * 60 && s.displays < 1; i++) stepDragon(s, 1 / 60);
    // After the flight it turns for the next mark: the tail trails, then comes to rest once it stops turning.
    for (let i = 0; i < 60 * 6; i++) { stepDragon(s, 1 / 60); swung = Math.max(swung, Math.abs(s.tail)); }
    expect(swung).toBeGreaterThan(.15);
    for (let i = 0; i < 60 * 60 && s.mode !== 'display'; i++) stepDragon(s, 1 / 60);
    // In the air it holds its heading, so the swing dies away.
    for (let i = 0; i < 60 * 4; i++) stepDragon(s, 1 / 60);
    expect(Math.abs(s.tail)).toBeLessThan(.02);
  });
});
