/**
 * 골든 리플레이 테스트 (설계 10절).
 * 저장해 둔 리플레이의 결과 틱 수와 최종 상태 해시가 항상 같아야 한다.
 * 이 테스트가 깨졌는데 RULESET_VERSION을 올리지 않았다면 버그다.
 * 의도한 규칙 변경이면 버전을 올리고 `UPDATE_GOLDEN=1 pnpm test`로 다시 만든다.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  createGame,
  InputRecorder,
  type Replay,
  RULESET_VERSION,
  simulateReplay,
  step,
} from '../src/index.ts';
import { botInput } from './bot.ts';

interface Golden {
  replay: Replay;
  ticks: number;
  hash: string;
}

const file = new URL(`./golden/v${RULESET_VERSION}.json`, import.meta.url);
const SEEDS = [1, 20261202, -559038737, 0x7fffffff];

function record(seed: number, policy: (tick: number) => number | null): Golden {
  const state = createGame(seed);
  const recorder = new InputRecorder();
  while (!state.dead) {
    const input = policy(state.tick) ?? botInput(state);
    recorder.push(input);
    step(state, input);
  }
  const replay: Replay = { rulesetVersion: RULESET_VERSION, seed, inputs: recorder.runs };
  const result = simulateReplay(replay);
  if (!result.ok) throw new Error('recorded replay does not verify');
  return { replay, ticks: result.ticks, hash: result.hash };
}

if (process.env.UPDATE_GOLDEN === '1') {
  const goldens = [
    // 가만히 있기, 한쪽 벽에 붙기: 벽 제한과 초반 생성 경로를 지난다.
    record(7, () => 0),
    record(8, () => 5),
    ...SEEDS.map((seed) => record(seed, () => null)),
  ];
  writeFileSync(file, JSON.stringify(goldens) + '\n');
}

describe('golden replays', () => {
  it('has a golden file for the current ruleset version', () => {
    expect(existsSync(file)).toBe(true);
  });

  const goldens: Golden[] = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
  it.each(goldens.map((g, i) => [i, g] as const))('golden #%i reproduces exactly', (_i, golden) => {
    const result = simulateReplay(golden.replay);
    expect(result).toEqual({ ok: true, ticks: golden.ticks, hash: golden.hash });
  });
});
