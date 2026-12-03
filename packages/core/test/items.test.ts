/** 아이템전 규칙 테스트 (docs/design-item-mode.md 4~6절). */
import { describe, expect, it } from 'vitest';
import {
  BULLET_AIMED,
  CONFIG,
  createGame,
  type GameEvent,
  type GameState,
  hashState,
  INPUT_RIGHT,
  InputRecorder,
  ITEM_BOOST,
  ITEM_CONFIG,
  ITEM_DECOY,
  ITEM_INK,
  ITEM_SHIELD,
  ITEM_SHRINK,
  ITEM_SLOW,
  ITEM_SONAR,
  ITEM_TSUNAMI,
  type ItemKind,
  itemBulletSpeed,
  itemFastPercent,
  itemPickupInterval,
  itemTargetBulletCount,
  RULESET_VERSIONS,
  simulateReplay,
  step,
} from '../src/index.ts';

const REFILL_TICKS = ITEM_CONFIG.refill.holdTicks + ITEM_CONFIG.refill.rampTicks;

/** 플레이어 자리에 아이템을 놓고 한 틱 진행해 먹게 한다. */
function grab(state: GameState, kind: ItemKind): GameEvent[] {
  state.items!.pickup = { kind, x: state.player.x, y: state.player.y, life: 100 };
  return step(state, 0);
}

/** 플레이어에게서 (dx, dy)만큼 떨어진 곳에 멈춰 있는 총알을 놓는다. */
function placeBullet(state: GameState, dx: number, dy: number, vx = 0, vy = 0): void {
  state.bullets.push({ x: state.player.x + dx, y: state.player.y + dy, vx, vy, kind: BULLET_AIMED });
}

describe('modes', () => {
  it('keeps classic free of item state', () => {
    const state = createGame(1);
    expect(state.mode).toBe('classic');
    expect(state.items).toBeNull();
    for (let i = 0; i < 600 && !state.dead; i++) {
      for (const event of step(state, 0)) expect(['spawn', 'hit']).toContain(event.type);
    }
  });

  it('starts item mode with one shield and no effects', () => {
    const state = createGame(1, 'item');
    expect(state.items).toMatchObject({
      shields: 1,
      pickup: null,
      shrink: 0,
      slow: 0,
      ink: 0,
      decoy: 0,
      held: 0,
      heldFrom: 0,
      refillTicks: 0,
      boost: 0,
    });
  });

  it('gives different results for the same seed in each mode', () => {
    const classic = createGame(5);
    const item = createGame(5, 'item');
    for (let i = 0; i < 60; i++) {
      step(classic, 0);
      step(item, 0);
    }
    expect(hashState(classic)).not.toBe(hashState(item));
  });

  it('is deterministic', () => {
    const run = (): string => {
      const state = createGame(99, 'item');
      while (!state.dead && state.tick < 5000) step(state, (state.tick >> 4) & 15);
      return `${state.tick}:${hashState(state)}`;
    };
    expect(run()).toBe(run());
  });
});

describe('difficulty curve', () => {
  const EASY = 2100; // 35초

  it('grows slowly for 35 seconds, then faster, up to the cap', () => {
    expect(ITEM_CONFIG.easyTicks).toBe(EASY);
    expect(itemTargetBulletCount(0)).toBe(16);
    expect(itemTargetBulletCount(99)).toBe(16);
    expect(itemTargetBulletCount(100)).toBe(17);
    expect(itemTargetBulletCount(EASY)).toBe(37);
    expect(itemTargetBulletCount(EASY + ITEM_CONFIG.spawn.hardTicksPerExtra)).toBe(38);
    expect(itemTargetBulletCount(60 * 60)).toBe(78);
    expect(itemTargetBulletCount(1_000_000)).toBe(ITEM_CONFIG.spawn.maxCount);
  });

  it('does not jump much where the pressure phase starts', () => {
    // 압박 구간의 탄 수 증가 속도는 수월 구간의 3배를 넘지 않는다 (예전에는 10배였다).
    const { easyTicksPerExtra, hardTicksPerExtra } = ITEM_CONFIG.spawn;
    expect(easyTicksPerExtra / hardTicksPerExtra).toBeLessThanOrEqual(3);
    const { baseSpeed, easyEndSpeed, maxSpeed, maxSpeedTick } = ITEM_CONFIG.bullet;
    const easySlope = (easyEndSpeed - baseSpeed) / EASY;
    const hardSlope = (maxSpeed - easyEndSpeed) / (maxSpeedTick - EASY);
    expect(hardSlope / easySlope).toBeLessThanOrEqual(1.1);
  });

  it('raises bullet speed piecewise linearly', () => {
    expect(itemBulletSpeed(0)).toBe(1.3);
    expect(itemBulletSpeed(EASY)).toBeCloseTo(1.5, 10);
    expect(itemBulletSpeed(ITEM_CONFIG.bullet.maxSpeedTick)).toBeCloseTo(3.0, 10);
    expect(itemBulletSpeed(1_000_000)).toBe(3.0);
    for (let tick = 1; tick < 20000; tick++) {
      expect(itemBulletSpeed(tick)).toBeGreaterThanOrEqual(itemBulletSpeed(tick - 1));
    }
  });

  it('has no fast bullets at first', () => {
    expect(itemFastPercent(0)).toBe(0);
    expect(itemFastPercent(1199)).toBe(0);
    expect(itemFastPercent(1200)).toBe(12);
    expect(itemFastPercent(EASY)).toBe(12);
    expect(itemFastPercent(EASY + 180)).toBe(13);
    expect(itemFastPercent(1_000_000)).toBe(25);
    const state = createGame(3, 'item');
    for (let i = 0; i < 1199 && !state.dead; i++) {
      for (const event of step(state, 0)) {
        if (event.type === 'spawn') expect(event.kind).toBe(BULLET_AIMED);
      }
    }
  });

  it('spaces items further apart after 35 seconds', () => {
    expect(itemPickupInterval(0)).toBe(300);
    expect(itemPickupInterval(EASY)).toBe(300);
    expect(itemPickupInterval(EASY + 100)).toBe(310);
    expect(itemPickupInterval(1_000_000)).toBe(540);
    expect(ITEM_CONFIG.pickup.lifeTicks).toBeLessThanOrEqual(ITEM_CONFIG.pickup.easyInterval);
  });
});

describe('pickups', () => {
  it('appears away from the player, one at a time, and expires', () => {
    const state = createGame(11, 'item');
    state.items!.shields = 1_000_000; // 죽지 않게 해서 등장과 소멸만 본다.
    let spawns = 0;
    let expires = 0;
    let spawnTick = -1;
    while (state.tick < 1500) {
      const tick = state.tick;
      for (const event of step(state, 0)) {
        if (event.type === 'item-spawn') {
          expect(spawnTick === -1 || tick - spawnTick >= ITEM_CONFIG.pickup.easyInterval).toBe(true);
          spawns++;
          spawnTick = tick;
          const { margin, minDistance } = ITEM_CONFIG.pickup;
          expect(event.x).toBeGreaterThanOrEqual(margin);
          expect(event.x).toBeLessThanOrEqual(CONFIG.width - margin);
          expect(event.y).toBeGreaterThanOrEqual(margin);
          expect(event.y).toBeLessThanOrEqual(CONFIG.height - margin);
          const dx = event.x - state.player.x;
          const dy = event.y - state.player.y;
          expect(dx * dx + dy * dy).toBeGreaterThanOrEqual(minDistance * minDistance);
        }
        if (event.type === 'item-expire') {
          expires++;
          expect(tick - spawnTick).toBe(ITEM_CONFIG.pickup.lifeTicks);
        }
      }
    }
    expect(spawns).toBe(5); // 3초에 처음, 그 뒤 5초마다
    expect(expires).toBe(4);
  });

  it('is collected on contact and reports it', () => {
    const state = createGame(1, 'item');
    const events = grab(state, ITEM_SLOW);
    expect(events).toContainEqual(expect.objectContaining({ type: 'item-pickup', kind: ITEM_SLOW }));
    expect(state.items!.pickup).toBeNull();
  });

  it('is not collected from outside its radius', () => {
    const state = createGame(1, 'item');
    const reach = CONFIG.player.hitRadius + ITEM_CONFIG.pickup.radius;
    state.items!.pickup = { kind: ITEM_SLOW, x: state.player.x + reach + 0.5, y: state.player.y, life: 100 };
    step(state, 0);
    expect(state.items!.pickup).not.toBeNull();
    expect(state.items!.slow).toBe(0);
  });
});

describe('shield', () => {
  it('charges up to three', () => {
    const state = createGame(1, 'item');
    expect(state.items!.shields).toBe(1);
    grab(state, ITEM_SHIELD);
    expect(state.items!.shields).toBe(2);
    grab(state, ITEM_SHIELD);
    expect(state.items!.shields).toBe(3);
    grab(state, ITEM_SHIELD);
    expect(state.items!.shields).toBe(3);
    expect(state.items!.pickup).toBeNull();
  });

  it('absorbs one hit per charge and clears nearby bullets', () => {
    const state = createGame(1, 'item');
    state.items!.shields = 2;
    placeBullet(state, 1, 0);
    placeBullet(state, ITEM_CONFIG.shield.clearRadius - 1, 0);
    placeBullet(state, ITEM_CONFIG.shield.clearRadius + 40, 0);
    const before = state.bullets.length;
    const events = step(state, 0);
    expect(state.dead).toBe(false);
    expect(state.items!.shields).toBe(1);
    expect(events).toContainEqual(expect.objectContaining({ type: 'shield-break', shields: 1 }));
    const spawned = events.filter((e) => e.type === 'spawn').length;
    expect(state.bullets.length).toBe(before + spawned - 2);
  });

  it('ends the run when a hit comes with no charge left', () => {
    const state = createGame(1, 'item');
    state.items!.shields = 0;
    placeBullet(state, 1, 0);
    const events = step(state, 0);
    expect(state.dead).toBe(true);
    expect(events).toContainEqual(expect.objectContaining({ type: 'hit' }));
  });

  it('lets an idle player outlive the first hit', () => {
    const state = createGame(7, 'item');
    let breaks = 0;
    while (!state.dead) breaks += step(state, 0).filter((e) => e.type === 'shield-break').length;
    expect(breaks).toBeGreaterThanOrEqual(1);
  });
});

describe('clearing items', () => {
  it('sonar removes bullets within its radius only', () => {
    const state = createGame(1, 'item');
    const radius = ITEM_CONFIG.sonar.clearRadius;
    placeBullet(state, radius - 5, 0);
    placeBullet(state, 0, -(radius - 5));
    placeBullet(state, radius + 5, 0);
    const events = grab(state, ITEM_SONAR);
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'item-pickup', kind: ITEM_SONAR, cleared: 2 }),
    );
    const spawned = events.filter((e) => e.type === 'spawn').length;
    expect(state.bullets.length).toBe(1 + spawned);
  });

  it('tsunami removes every bullet', () => {
    const state = createGame(1, 'item');
    for (let i = 0; i < 120; i++) step(state, 0);
    const count = state.bullets.length;
    expect(count).toBeGreaterThan(10);
    const events = grab(state, ITEM_TSUNAMI);
    expect(events).toContainEqual(expect.objectContaining({ type: 'item-pickup', cleared: count }));
    expect(events.filter((e) => e.type === 'spawn')).toHaveLength(0);
    expect(state.bullets.length).toBe(0);
  });

  it('refills bullets cleared by the tsunami gradually instead of at once', () => {
    const state = createGame(1, 'item');
    for (let i = 0; i < 60 * 60; i++) {
      step(state, 0);
      state.dead = false;
    }
    const items = state.items!;
    items.pickup = null;
    items.nextPickupTick = Number.MAX_SAFE_INTEGER;
    const count = state.bullets.length;
    grab(state, ITEM_TSUNAMI);
    // 먹은 틱의 끝에서 한 틱 몫을 되돌렸지만, 올림이라 한 틱 만에는 줄지 않는다.
    expect(items.held).toBe(count);
    expect(items.refillTicks).toBe(REFILL_TICKS - 1);

    // 피격된 틱은 되돌리지 않으므로 (실제로는 거기서 끝난다) 틱 수 대신 남은 틱으로 진행한다.
    const stepUntil = (ticksLeft: number): void => {
      while (items.refillTicks > ticksLeft) {
        step(state, 0);
        state.dead = false;
      }
    };
    // 버티는 동안은 그사이 늘어난 목표 수만큼만 생긴다.
    stepUntil(ITEM_CONFIG.refill.rampTicks);
    expect(items.held).toBe(count);
    expect(state.bullets.length).toBeLessThanOrEqual(itemTargetBulletCount(state.tick) - count);

    // 되돌리는 시간의 절반이 지나면 빼 둔 수도 절반이고, 총알은 그만큼 덜 차 있다.
    stepUntil(ITEM_CONFIG.refill.rampTicks / 2);
    expect(items.held).toBe(Math.ceil(count / 2));
    expect(state.bullets.length).toBeLessThanOrEqual(itemTargetBulletCount(state.tick) - items.held + 2);

    stepUntil(0);
    expect(items.held).toBe(0);
    expect(items.refillTicks).toBe(0);
  });

  it('holds back bullets cleared by the sonar too, and stacks with later clears', () => {
    const state = createGame(1, 'item');
    const radius = ITEM_CONFIG.sonar.clearRadius;
    placeBullet(state, radius - 5, 0);
    placeBullet(state, 0, radius - 5);
    grab(state, ITEM_SONAR);
    expect(state.items).toMatchObject({ held: 2, heldFrom: 2, refillTicks: REFILL_TICKS - 1 });

    for (let i = 0; i < 3; i++) placeBullet(state, radius - 5, i);
    grab(state, ITEM_SONAR);
    // 남은 2에 새로 지운 3을 더하고, 되돌리는 시간은 처음 값으로 갱신한다.
    expect(state.items).toMatchObject({ held: 5, heldFrom: 5, refillTicks: REFILL_TICKS - 1 });
  });

  it('does not hold back bullets cleared by a shield', () => {
    const state = createGame(1, 'item');
    placeBullet(state, 0, 0);
    step(state, 0);
    expect(state.items).toMatchObject({ shields: 0, held: 0, refillTicks: 0 });
  });
});

describe('timed effects', () => {
  it('slow halves bullet movement without changing velocity', () => {
    const state = createGame(1, 'item');
    placeBullet(state, 100, 0, 2, 0);
    const bullet = state.bullets[0]!;
    const x = bullet.x;
    grab(state, ITEM_SLOW);
    expect(bullet.x).toBe(x + 2 * ITEM_CONFIG.slow.speedFactor);
    expect(bullet.vx).toBe(2);
    state.items!.slow = 0;
    step(state, 0);
    expect(bullet.x).toBe(x + 2 * ITEM_CONFIG.slow.speedFactor + 2);
  });

  it('shrink halves the hit radius', () => {
    const near = CONFIG.player.hitRadius + CONFIG.bullet.hitRadius - 1; // 평소라면 맞는 거리
    const normal = createGame(1, 'item');
    normal.items!.shields = 0;
    placeBullet(normal, near, 0);
    step(normal, 0);
    expect(normal.dead).toBe(true);

    const shrunk = createGame(1, 'item');
    shrunk.items!.shields = 0;
    placeBullet(shrunk, near, 0);
    grab(shrunk, ITEM_SHRINK);
    expect(shrunk.dead).toBe(false);
  });

  it('boost speeds the player up from the next tick', () => {
    const state = createGame(1, 'item');
    grab(state, ITEM_BOOST);
    const x = state.player.x;
    step(state, INPUT_RIGHT);
    expect(state.player.x).toBeCloseTo(x + CONFIG.player.speed * ITEM_CONFIG.boost.speedFactor, 10);
  });

  it('decoy makes new bullets aim at the spot where it was taken', () => {
    const state = createGame(4, 'item');
    state.player.x = 100;
    state.player.y = 100;
    grab(state, ITEM_DECOY);
    expect(state.items).toMatchObject({ decoyX: 100, decoyY: 100 });
    // 플레이어는 멀리 옮긴다. 그 뒤에 생기는 총알은 미끼 쪽으로 가야 한다.
    state.player.x = 540;
    state.player.y = 400;
    state.bullets.length = 0;
    const limit = CONFIG.bullet.aimError * Math.SQRT2 + 1e-6;
    let checked = 0;
    for (let i = 0; i < 10; i++) {
      const before = state.bullets.length;
      step(state, 0);
      for (const b of state.bullets.slice(before)) {
        // 총알의 진행 직선과 미끼 사이의 거리가 조준 오차 안이어야 한다.
        const speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
        const distance = Math.abs((100 - b.x) * b.vy - (100 - b.y) * b.vx) / speed;
        expect(distance).toBeLessThanOrEqual(limit);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(5);
  });

  it('ink widens the aim error', () => {
    const spread = (ink: boolean): number => {
      const state = createGame(4, 'item');
      if (ink) grab(state, ITEM_INK);
      else step(state, 0);
      state.bullets.length = 0;
      let worst = 0;
      for (let i = 0; i < 20; i++) {
        const before = state.bullets.length;
        step(state, 0);
        for (const b of state.bullets.slice(before)) {
          const speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
          const d = Math.abs((state.player.x - b.x) * b.vy - (state.player.y - b.y) * b.vx) / speed;
          if (d > worst) worst = d;
        }
      }
      return worst;
    };
    expect(spread(false)).toBeLessThanOrEqual(CONFIG.bullet.aimError * Math.SQRT2 + 1e-6);
    expect(spread(true)).toBeGreaterThan(CONFIG.bullet.aimError * Math.SQRT2);
  });

  it('lasts its duration, then reports the end', () => {
    const state = createGame(1, 'item');
    state.items!.shields = 1_000_000;
    grab(state, ITEM_SLOW);
    expect(state.items!.slow).toBe(ITEM_CONFIG.slow.ticks - 1);
    let endedAfter = -1;
    for (let i = 1; i <= ITEM_CONFIG.slow.ticks && endedAfter < 0; i++) {
      if (step(state, 0).some((e) => e.type === 'effect-end' && e.kind === ITEM_SLOW)) endedAfter = i;
    }
    expect(endedAfter).toBe(ITEM_CONFIG.slow.ticks - 1);
    expect(state.items!.slow).toBe(0);
  });

  it('refreshes instead of adding up, and stacks with other effects', () => {
    const state = createGame(1, 'item');
    state.items!.shields = 1_000_000;
    grab(state, ITEM_SLOW);
    for (let i = 0; i < 100; i++) step(state, 0);
    grab(state, ITEM_SLOW);
    expect(state.items!.slow).toBe(ITEM_CONFIG.slow.ticks - 1);
    grab(state, ITEM_BOOST);
    expect(state.items!.slow).toBeGreaterThan(0);
    expect(state.items!.boost).toBeGreaterThan(0);
  });
});

describe('item mode replays', () => {
  function record(seed: number): { inputs: InputRecorder['runs']; ticks: number } {
    const state = createGame(seed, 'item');
    const recorder = new InputRecorder();
    while (!state.dead) {
      const input = (state.tick >> 5) & 15;
      recorder.push(input);
      step(state, input);
    }
    return { inputs: recorder.runs, ticks: state.tick };
  }

  it('verifies with its mode and ruleset version', () => {
    const { inputs, ticks } = record(123);
    const result = simulateReplay({ mode: 'item', rulesetVersion: RULESET_VERSIONS.item, seed: 123, inputs });
    expect(result).toMatchObject({ ok: true, ticks });
  });

  it('does not verify as a classic replay', () => {
    const { inputs, ticks } = record(123);
    const result = simulateReplay({ rulesetVersion: RULESET_VERSIONS.classic, seed: 123, inputs });
    expect(result.ok && result.ticks === ticks).toBe(false);
  });

  it('rejects a wrong ruleset version', () => {
    const { inputs } = record(123);
    const result = simulateReplay({
      mode: 'item',
      rulesetVersion: RULESET_VERSIONS.item + 1,
      seed: 123,
      inputs,
    });
    expect(result).toMatchObject({ ok: false, reason: 'version-mismatch' });
  });
});
