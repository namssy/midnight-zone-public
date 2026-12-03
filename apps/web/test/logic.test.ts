import { CONFIG, INPUT_DOWN, INPUT_LEFT, INPUT_RIGHT, INPUT_UP } from '@game/core';
import { describe, expect, it } from 'vitest';
import { TICK_MS, TickClock } from '../src/logic/clock.ts';
import { keyBit, quantizeDirection } from '../src/logic/direction.ts';
import {
  checkNickname,
  formatSeconds,
  NICKNAME_BANNED_MESSAGE,
  NICKNAME_FORMAT_MESSAGE,
  normalizeNickname,
} from '../src/logic/nickname.ts';
import { PauseBudget } from '../src/logic/pause.ts';

describe('TickClock', () => {
  it('advances one tick per 1/60 s regardless of frame rate', () => {
    for (const frameMs of [1000 / 30, 1000 / 60, 1000 / 144]) {
      const clock = new TickClock();
      let ticks = 0;
      for (let t = 0; t < 10_000; t += frameMs) ticks += clock.advance(frameMs);
      expect(Math.abs(ticks - 600)).toBeLessThanOrEqual(2);
    }
  });

  it('never runs faster than real time', () => {
    const clock = new TickClock();
    let ticks = 0;
    let elapsed = 0;
    for (let i = 0; i < 5000; i++) {
      const delta = 3 + ((i * 7919) % 40);
      elapsed += delta;
      ticks += clock.advance(delta);
      expect(ticks * TICK_MS).toBeLessThanOrEqual(elapsed + 1e-6);
    }
  });

  it('caps catch-up after a long frame and drops the rest', () => {
    const clock = new TickClock(5);
    expect(clock.advance(1000)).toBe(5);
    expect(clock.advance(0)).toBe(0);
    expect(clock.advance(TICK_MS + 0.01)).toBe(1);
  });

  it('ignores negative deltas', () => {
    const clock = new TickClock();
    expect(clock.advance(-500)).toBe(0);
    expect(clock.advance(TICK_MS + 0.01)).toBe(1);
  });
});

describe('PauseBudget', () => {
  it('sums pause time including the resume countdown', () => {
    const budget = new PauseBudget(10_000, 5);
    budget.begin(1000);
    expect(budget.remainingMs(4000)).toBe(7000);
    budget.end(5000);
    expect(budget.totalMs(9000)).toBe(4000);
    budget.begin(10_000);
    budget.end(15_000);
    expect(budget.totalMs(20_000)).toBe(9000);
    expect(budget.exceeded(20_000)).toBe(false);
  });

  it('is exceeded when the time allowance runs out, even while still paused', () => {
    const budget = new PauseBudget(10_000, 5);
    budget.begin(0);
    expect(budget.exceeded(10_000)).toBe(false);
    expect(budget.exceeded(10_001)).toBe(true);
    expect(budget.remainingMs(20_000)).toBe(0);
  });

  it('is exceeded when the pause count passes the limit', () => {
    const budget = new PauseBudget(1_000_000, 2);
    for (let i = 0; i < 2; i++) {
      budget.begin(i * 10);
      budget.end(i * 10 + 1);
    }
    expect(budget.exceeded(100)).toBe(false);
    expect(budget.remainingCount()).toBe(0);
    budget.begin(100);
    expect(budget.exceeded(100)).toBe(true);
  });

  it('counts a re-pause during the countdown without double-counting time', () => {
    const budget = new PauseBudget(10_000, 5);
    budget.begin(0);
    budget.begin(2000);
    budget.end(3000);
    expect(budget.count).toBe(2);
    expect(budget.totalMs(3000)).toBe(3000);
  });

  it('uses the shared core limits by default', () => {
    const budget = new PauseBudget();
    expect(budget.remainingMs(0)).toBe(CONFIG.pause.allowanceMs);
    expect(budget.remainingCount()).toBe(CONFIG.pause.maxCount);
  });
});

describe('quantizeDirection', () => {
  it('returns nothing inside the dead zone', () => {
    expect(quantizeDirection(1, 0, 0.1)).toBe(0);
    expect(quantizeDirection(0, 0, 1)).toBe(0);
  });

  it('splits the circle into eight even 45° sectors', () => {
    const expected = [
      INPUT_RIGHT,
      INPUT_RIGHT | INPUT_DOWN,
      INPUT_DOWN,
      INPUT_DOWN | INPUT_LEFT,
      INPUT_LEFT,
      INPUT_LEFT | INPUT_UP,
      INPUT_UP,
      INPUT_UP | INPUT_RIGHT,
    ];
    for (let degree = 0; degree < 360; degree++) {
      const sector = Math.floor(((degree + 22.5) % 360) / 45);
      if ((degree + 22.5) % 45 === 0) continue;
      const rad = (degree * Math.PI) / 180;
      expect(quantizeDirection(Math.cos(rad), Math.sin(rad), 1), `${degree}°`).toBe(expected[sector]);
    }
  });
});

describe('keyBit', () => {
  it('maps arrows and WASD to the same bits', () => {
    expect(keyBit('ArrowUp')).toBe(INPUT_UP);
    expect(keyBit('KeyW')).toBe(INPUT_UP);
    expect(keyBit('KeyD')).toBe(INPUT_RIGHT);
    expect(keyBit('Space')).toBe(0);
  });
});

describe('checkNickname', () => {
  it('returns the cleaned nickname when it is usable', () => {
    expect(checkNickname('  심해  탐험가 ')).toEqual({ nickname: '심해 탐험가' });
  });
  it('explains a format problem and a banned word differently', () => {
    expect(checkNickname('a')).toEqual({ error: NICKNAME_FORMAT_MESSAGE });
    expect(checkNickname('씨 발')).toEqual({ error: NICKNAME_BANNED_MESSAGE });
    expect(checkNickname('f_u_c_k')).toEqual({ error: NICKNAME_BANNED_MESSAGE });
  });
});

describe('nickname', () => {
  it('normalizes whitespace and accepts letters, digits, space, _ and -', () => {
    expect(normalizeNickname('  새  이름 ')).toBe('새 이름');
    expect(normalizeNickname('Player_1-a')).toBe('Player_1-a');
  });

  it('rejects bad lengths and characters', () => {
    for (const bad of ['a', ' ', 'x'.repeat(13), '<b>hi</b>', 'a@b']) {
      expect(normalizeNickname(bad)).toBeNull();
    }
  });

  it('formats ticks as seconds with two decimals', () => {
    expect(formatSeconds(0)).toBe('0.00');
    expect(formatSeconds(754)).toBe('12.57');
  });
});
