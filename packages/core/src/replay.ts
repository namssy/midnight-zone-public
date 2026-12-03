import { type GameMode, RULESET_VERSIONS } from './config.ts';
import type { InputRle } from './input.ts';
import { createGame, hashState, step } from './sim.ts';

export interface Replay {
  /** 없으면 클래식이다. */
  mode?: GameMode;
  /** 그 모드의 규칙 버전. */
  rulesetVersion: number;
  seed: number;
  inputs: InputRle;
}

export type ReplayResult =
  /** 마지막 입력 틱에서 정확히 피격되었다. 유효한 리플레이다. */
  | { ok: true; ticks: number; hash: string }
  | { ok: false; reason: 'version-mismatch' | 'no-hit' | 'input-after-hit'; ticks: number };

/**
 * 리플레이를 처음부터 다시 시뮬레이션한다.
 * 입력 형식은 이미 검사되었다고 가정한다 (validateRle).
 */
export function simulateReplay(replay: Replay): ReplayResult {
  const mode = replay.mode ?? 'classic';
  if (replay.rulesetVersion !== RULESET_VERSIONS[mode]) {
    return { ok: false, reason: 'version-mismatch', ticks: 0 };
  }
  const state = createGame(replay.seed, mode);
  for (const [input, count] of replay.inputs) {
    for (let i = 0; i < count; i++) {
      if (state.dead) return { ok: false, reason: 'input-after-hit', ticks: state.tick };
      step(state, input);
    }
  }
  if (!state.dead) return { ok: false, reason: 'no-hit', ticks: state.tick };
  return { ok: true, ticks: state.tick, hash: hashState(state) };
}
