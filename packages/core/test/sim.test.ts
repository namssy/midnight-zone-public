import { describe, expect, it } from 'vitest';
import {
  CONFIG,
  createGame,
  encodeRle,
  hashState,
  INPUT_DOWN,
  INPUT_LEFT,
  INPUT_RIGHT,
  INPUT_UP,
  RULESET_VERSION,
  simulateReplay,
  step,
  targetBulletCount,
  validateRle,
} from '../src/index.ts';

function playUntilDead(seed: number, input: number): number[] {
  const state = createGame(seed);
  const inputs: number[] = [];
  while (!state.dead) {
    inputs.push(input);
    step(state, input);
  }
  return inputs;
}

describe('player movement', () => {
  it('moves at a constant speed in 8 directions', () => {
    const state = createGame(1);
    const { x, y } = state.player;
    step(state, INPUT_RIGHT);
    expect(state.player.x).toBe(x + CONFIG.player.speed);
    step(state, INPUT_UP | INPUT_LEFT);
    expect(state.player.x).toBeCloseTo(x + CONFIG.player.speed * (1 - Math.SQRT1_2), 10);
    expect(state.player.y).toBeCloseTo(y - CONFIG.player.speed * Math.SQRT1_2, 10);
  });

  it('cancels opposite directions', () => {
    const state = createGame(1);
    const { x, y } = state.player;
    step(state, INPUT_LEFT | INPUT_RIGHT | INPUT_UP | INPUT_DOWN);
    expect(state.player).toEqual({ x, y });
  });

  it('cannot leave the screen', () => {
    const state = createGame(3);
    for (let i = 0; i < 400 && !state.dead; i++) step(state, INPUT_LEFT | INPUT_UP);
    expect(state.player.x).toBeGreaterThanOrEqual(CONFIG.player.hitRadius);
    expect(state.player.y).toBeGreaterThanOrEqual(CONFIG.player.hitRadius);
  });
});

describe('bullets', () => {
  it('spawns at most maxPerTick per tick and never exceeds the target count', () => {
    const state = createGame(42);
    while (!state.dead && state.tick < 3000) {
      const tick = state.tick;
      const events = step(state, 0);
      const spawned = events.filter((e) => e.type === 'spawn').length;
      expect(spawned).toBeLessThanOrEqual(CONFIG.spawn.maxPerTick);
      expect(state.bullets.length).toBeLessThanOrEqual(targetBulletCount(tick));
    }
  });

  it('caps the target count', () => {
    expect(targetBulletCount(0)).toBe(CONFIG.spawn.initialCount);
    expect(targetBulletCount(CONFIG.maxTicks)).toBe(CONFIG.spawn.maxCount);
  });

  it('reports a hit event exactly on the final tick', () => {
    const state = createGame(5);
    let last = step(state, 0);
    while (!state.dead) {
      expect(last.some((e) => e.type === 'hit')).toBe(false);
      last = step(state, 0);
    }
    expect(last.some((e) => e.type === 'hit')).toBe(true);
    expect(() => step(state, 0)).toThrow();
  });
});

describe('determinism', () => {
  it('gives the same result for the same seed and inputs', () => {
    const run = (): string => {
      const state = createGame(123456);
      while (!state.dead) step(state, (state.tick >> 4) % 11);
      return `${state.tick}:${hashState(state)}`;
    };
    expect(run()).toBe(run());
  });

  it('gives different games for different seeds', () => {
    expect(playUntilDead(1, 0).length).not.toBe(playUntilDead(2, 0).length);
  });
});

describe('replay verification', () => {
  const seed = 99;
  const inputs = playUntilDead(seed, 0);
  const replay = (list: number[]) => ({ rulesetVersion: RULESET_VERSION, seed, inputs: encodeRle(list) });

  it('accepts a replay that is hit exactly on the last input tick', () => {
    const result = simulateReplay(replay(inputs));
    expect(result.ok).toBe(true);
    expect(result.ticks).toBe(inputs.length);
  });

  it('rejects a replay that ends before the hit', () => {
    expect(simulateReplay(replay(inputs.slice(0, -1)))).toMatchObject({ ok: false, reason: 'no-hit' });
  });

  it('rejects a replay with input after the hit', () => {
    expect(simulateReplay(replay([...inputs, 0]))).toMatchObject({ ok: false, reason: 'input-after-hit' });
  });

  it('rejects another ruleset version', () => {
    expect(simulateReplay({ ...replay(inputs), rulesetVersion: RULESET_VERSION + 1 })).toMatchObject({
      ok: false,
      reason: 'version-mismatch',
    });
  });
});

describe('RLE', () => {
  it('encodes runs', () => {
    expect(encodeRle([0, 0, 5, 5, 5, 0])).toEqual([
      [0, 2],
      [5, 3],
      [0, 1],
    ]);
  });

  it('validates untrusted input', () => {
    expect(
      validateRle([
        [0, 2],
        [15, 3],
      ]),
    ).toBe(5);
    for (const bad of [
      null,
      [],
      [[16, 1]],
      [[0, 0]],
      [[0, 1.5]],
      [[0, -1]],
      [[0]],
      [[0, 1, 2]],
      ['x'],
      [
        [0, CONFIG.maxTicks],
        [1, 1],
      ],
    ]) {
      expect(validateRle(bad)).toBeNull();
    }
  });
});
