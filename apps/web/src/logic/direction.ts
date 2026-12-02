import { INPUT_DOWN, INPUT_LEFT, INPUT_RIGHT, INPUT_UP } from '@game/core';

/** tan(67.5°). 이보다 한 축이 압도적이면 그 축만 쓴다 → 8방향이 45°씩 고르게 나뉜다. */
const AXIS_DOMINANCE = 2.414213562373095;

/**
 * 조이스틱 벡터를 8방향으로 양자화해 키보드와 같은 4비트 입력으로 바꾼다 (설계 7.4절).
 * x는 오른쪽이 +, y는 아래쪽이 +. force는 0..1, 데드존보다 작으면 입력 없음.
 */
export function quantizeDirection(x: number, y: number, force: number, deadzone = 0.25): number {
  if (force < deadzone) return 0;
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  if (ax === 0 && ay === 0) return 0;
  let bits = 0;
  if (ax * AXIS_DOMINANCE >= ay) bits |= x > 0 ? INPUT_RIGHT : INPUT_LEFT;
  if (ay * AXIS_DOMINANCE >= ax) bits |= y > 0 ? INPUT_DOWN : INPUT_UP;
  return bits;
}

const KEY_BITS: Record<string, number> = {
  ArrowUp: INPUT_UP,
  ArrowDown: INPUT_DOWN,
  ArrowLeft: INPUT_LEFT,
  ArrowRight: INPUT_RIGHT,
  KeyW: INPUT_UP,
  KeyS: INPUT_DOWN,
  KeyA: INPUT_LEFT,
  KeyD: INPUT_RIGHT,
};

/** KeyboardEvent.code → 입력 비트. 이동 키가 아니면 0. */
export function keyBit(code: string): number {
  return KEY_BITS[code] ?? 0;
}
