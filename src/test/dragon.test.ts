import { describe, expect, it } from 'vitest';
import { canStand } from '@/game/sim/ground';
import { createDragonPose, dragonAnkle, dragonFoot, dragonPose, DRAGON_STANCE, type DragonLeg } from '@/game/dragon-pose';
import { createDragon, dragonDisplay, stepDragon, DRAGON_CLEAR, DRAGON_CRUISE, DRAGON_RISE, DRAGON_STRIDE_UNITS } from '@/game/sim/dragon';
import { sceneryTop } from '@/game/sim/scenery-tops';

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

describe('dragon flight', () => {
  // The boundary wall in native map px (scripts/ground/build.py): the east wall and the south wall's line.
  const SOUTH_WALL: [number, number][] = [[-20, 560], [150, 720], [165, 780], [430, 805], [680, 800], [940, 775], [1000, 690], [1015, 600]];
  const insideWall = (x: number, y: number) => {
    if (x < 0 || x > 985 || y < 40) return false;
    for (let i = 0; i + 1 < SOUTH_WALL.length; i++) {
      const a = SOUTH_WALL[i], b = SOUTH_WALL[i + 1];
      if (!a || !b || x < a[0] || x > b[0]) continue;
      return y < a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]) - 17;
    }
    return true;
  };
  const flyOnce = (each: (s: ReturnType<typeof createDragon>) => void) => {
    const s = createDragon();
    for (let i = 0; i < 60 * 120; i++) { const ended = stepDragon(s, 1 / 60); each(s); if (ended) return s; }
    throw new Error('the flight never ended');
  };

  it('never leaves the ground without open, beating wings, and stands with them folded', () => {
    const s = createDragon();
    for (let i = 0; i < 60 * 150; i++) {
      stepDragon(s, 1 / 60);
      const show = dragonDisplay(s);
      if (s.height > .01) { expect(show.spread).toBeGreaterThan(.99); expect(show.flap).toBeGreaterThan(.5); }
      if (s.mode === 'rest') { expect(show.spread).toBe(0); expect(s.height).toBe(0); }
    }
    expect(s.flights).toBeGreaterThanOrEqual(2);
  });

  it('stays inside the palace boundary wall the whole way round', () => {
    flyOnce(s => expect(insideWall(s.x, s.y)).toBe(true));
  });

  it('passes all four sides of the lion court: east, south, west and north of the statue', () => {
    const sides = new Set<string>(), LION = { x: 410, y: 370 };
    flyOnce(s => {
      if (s.height < 1) return;
      const dx = s.x - LION.x, dy = s.y - LION.y;
      if (Math.abs(dx) > Math.abs(dy) * 1.5) sides.add(dx > 0 ? 'east' : 'west');
      else if (Math.abs(dy) > Math.abs(dx)) sides.add(dy > 0 ? 'south' : 'north');
    });
    expect([...sides].sort()).toEqual(['east', 'north', 'south', 'west']);
  });

  it('flies over whatever stands in its way, climbing above its cruising height for the tall things', () => {
    let top = 0;
    flyOnce(s => {
      if (s.mode !== 'fly') return;
      expect(s.height).toBeGreaterThanOrEqual(DRAGON_CRUISE - 1e-6);
      // The spot it is over is sampled between the traced path points, so a neighbouring cell may apply.
      const under = Math.min(sceneryTop(s.x, s.y), sceneryTop(s.x - 3, s.y), sceneryTop(s.x + 3, s.y), sceneryTop(s.x, s.y - 3), sceneryTop(s.x, s.y + 3));
      if (under > 0) expect(s.height * DRAGON_RISE).toBeGreaterThanOrEqual(under + DRAGON_CLEAR - 1);
      top = Math.max(top, s.height);
    });
    // The lion statue stands taller than the cruising height: it has to go well above it.
    expect(top).toBeGreaterThan(DRAGON_CRUISE * 1.8);
  });

  it('comes back to its own spot and lands there', () => {
    const start = createDragon();
    const s = flyOnce(() => {});
    expect(s.x).toBeCloseTo(start.x, 6); expect(s.y).toBeCloseTo(start.y, 6);
    expect(s.height).toBe(0); expect(s.mode).toBe('rest'); expect(s.flights).toBe(1);
    expect(canStand(s.x, s.y, 2)).toBe(true);
  });

  it('swings its tail out behind a turn and lets it settle once it is down', () => {
    let swung = 0;
    const s = flyOnce(d => { swung = Math.max(swung, Math.abs(d.tail)); });
    expect(swung).toBeGreaterThan(.15);
    for (let i = 0; i < 60 * 2.5; i++) stepDragon(s, 1 / 60);
    expect(Math.abs(s.tail)).toBeLessThan(.03);
  });
});
