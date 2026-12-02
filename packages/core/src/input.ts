import { CONFIG } from './config.ts';

/** 틱마다 입력 4비트. 값의 범위는 0..15. */
export const INPUT_UP = 1;
export const INPUT_DOWN = 2;
export const INPUT_LEFT = 4;
export const INPUT_RIGHT = 8;
export const INPUT_MAX = 15;

/** 리플레이 입력의 RLE 압축: [입력값, 반복 틱 수][] */
export type InputRun = [value: number, count: number];
export type InputRle = InputRun[];

export function encodeRle(inputs: readonly number[]): InputRle {
  const runs: InputRle = [];
  let last: InputRun | undefined;
  for (const value of inputs) {
    if (last !== undefined && last[0] === value) {
      last[1]++;
    } else {
      last = [value, 1];
      runs.push(last);
    }
  }
  return runs;
}

/** 틱 단위로 입력을 받아 RLE로 쌓는 기록기. web이 플레이 중에 쓴다. */
export class InputRecorder {
  readonly runs: InputRle = [];
  private last: InputRun | undefined;

  push(value: number): void {
    if (this.last !== undefined && this.last[0] === value) {
      this.last[1]++;
    } else {
      this.last = [value, 1];
      this.runs.push(this.last);
    }
  }
}

export function rleTickCount(runs: InputRle): number {
  let total = 0;
  for (const run of runs) total += run[1];
  return total;
}

/**
 * 신뢰할 수 없는 값이 올바른 RLE 입력인지 검사한다.
 * 올바르면 총 틱 수를, 아니면 null을 돌려준다.
 */
export function validateRle(value: unknown, maxTicks: number = CONFIG.maxTicks): number | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  let total = 0;
  for (const run of value) {
    if (!Array.isArray(run) || run.length !== 2) return null;
    const [input, count] = run as unknown[];
    if (typeof input !== 'number' || !Number.isInteger(input) || input < 0 || input > INPUT_MAX) return null;
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > maxTicks) return null;
    total += count;
    if (total > maxTicks) return null;
  }
  return total;
}
