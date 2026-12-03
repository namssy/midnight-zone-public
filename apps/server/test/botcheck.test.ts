import { type InputRle, TICK_RATE } from '@game/core';
import { describe, expect, it } from 'vitest';
import { BOT_CHECK, detectBot } from '../src/botcheck.ts';

/** 첫 구간(대기)과 마지막 구간(피격)을 붙인 기록. 가운데 구간은 방향을 번갈아 바꾼다. */
function record(lengths: readonly number[]): InputRle {
  const directions = [1, 9, 8, 10, 2, 6, 4, 5];
  return [[0, 17], ...lengths.map((length, i): [number, number] => [directions[i % 8] ?? 0, length]), [0, 7]];
}

/** 0 이상 1 미만의 재현 가능한 난수. */
function random(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2 ** 31;
    return s / 2 ** 31;
  };
}

describe('detectBot', () => {
  it('flags inputs that change every 3 ticks, many times a second', () => {
    // 20Hz로 방향을 정하는 봇: 대부분 3틱, 가끔 같은 방향을 이어 6틱.
    const lengths = Array.from({ length: 300 }, (_, i) => (i % 5 === 0 ? 6 : 3));
    expect(detectBot(record(lengths))).toBe('periodic-3');
  });

  it('tolerates a few off-period segments', () => {
    const lengths = Array.from({ length: 200 }, (_, i) => (i % 40 === 0 ? 4 : 3));
    expect(detectBot(record(lengths))).toBe('periodic-3');
  });

  it('passes a human-like run at 60fps', () => {
    const next = random(1);
    const lengths = Array.from({ length: 400 }, () => 1 + Math.floor(next() * 20));
    expect(detectBot(record(lengths))).toBeNull();
  });

  it('passes a human on a 30fps device: every segment is even, but changes are not rapid', () => {
    // 한 프레임에 2틱씩 진행되면 사람의 입력도 모두 2의 배수가 된다.
    const next = random(2);
    const lengths = Array.from({ length: 400 }, () => 2 * (2 + Math.floor(next() * 8)));
    const ticks = lengths.reduce((a, b) => a + b, 0);
    expect(lengths.length / (ticks / TICK_RATE)).toBeLessThan(BOT_CHECK.minChangesPerSecond);
    expect(detectBot(record(lengths))).toBeNull();
  });

  it('passes rapid but irregular input (mobile joystick jitter)', () => {
    const next = random(3);
    const lengths = Array.from({ length: 400 }, () => 1 + Math.floor(next() * 6));
    expect(detectBot(record(lengths))).toBeNull();
  });

  it('does not judge short runs', () => {
    const lengths = Array.from({ length: BOT_CHECK.minSegments - 1 }, () => 3);
    expect(detectBot(record(lengths))).toBeNull();
  });

  it('ignores the first and last segments', () => {
    const inputs = record(Array.from({ length: 100 }, () => 3));
    inputs[0] = [0, 1];
    inputs[inputs.length - 1] = [0, 1];
    expect(detectBot(inputs)).toBe('periodic-3');
  });
});
