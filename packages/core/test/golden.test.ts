/**
 * 골든 리플레이 테스트 (설계 10절).
 * 저장해 둔 리플레이의 결과 틱 수와 최종 상태 해시가 항상 같아야 한다.
 * 이 테스트가 깨졌는데 그 모드의 규칙 버전을 올리지 않았다면 버그다.
 * 의도한 규칙 변경이면 버전을 올리고 `UPDATE_GOLDEN=1 pnpm test`로 다시 만든다.
 * 파일은 모드별로 따로 둔다: 클래식은 v<버전>.json, 아이템전은 item-v<버전>.json.
 * 버전을 올리지 않은 모드의 파일은 다시 만들어도 내용이 같아야 한다.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  createGame,
  type GameMode,
  InputRecorder,
  ITEM_KIND_COUNT,
  type Replay,
  RULESET_VERSIONS,
  simulateReplay,
  step,
} from '../src/index.ts';
import { botInput } from './bot.ts';

interface Golden {
  replay: Replay;
  ticks: number;
  hash: string;
}

const fileOf = (mode: GameMode): URL =>
  new URL(`./golden/${mode === 'classic' ? '' : `${mode}-`}v${RULESET_VERSIONS[mode]}.json`, import.meta.url);
const SEEDS = [1, 20261202, -559038737, 0x7fffffff];
/** 아이템전: 아이템을 쫓는 봇으로 기록한다. 8종이 모두 한 번 이상 발동하도록 고른 시드다. */
const ITEM_SEEDS = [1, 20261202, -559038737, 0x7fffffff, 9, 21];

function record(seed: number, policy: (tick: number) => number | null, mode: GameMode = 'classic'): Golden {
  const state = createGame(seed, mode);
  const recorder = new InputRecorder();
  while (!state.dead) {
    const input = policy(state.tick) ?? botInput(state, mode === 'item' ? 6 : 0);
    recorder.push(input);
    step(state, input);
  }
  // 클래식의 리플레이에는 mode를 적지 않는다 (없으면 클래식이고, 기존 파일과 같은 내용이 된다).
  const replay: Replay =
    mode === 'classic'
      ? { rulesetVersion: RULESET_VERSIONS[mode], seed, inputs: recorder.runs }
      : { mode, rulesetVersion: RULESET_VERSIONS[mode], seed, inputs: recorder.runs };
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
  writeFileSync(fileOf('classic'), JSON.stringify(goldens) + '\n');
  const itemGoldens = [
    record(7, () => 0, 'item'),
    record(8, () => 5, 'item'),
    ...ITEM_SEEDS.map((seed) => record(seed, () => null, 'item')),
  ];
  writeFileSync(fileOf('item'), JSON.stringify(itemGoldens) + '\n');
}

describe.each(['classic', 'item'] as const)('golden replays (%s)', (mode) => {
  const file = fileOf(mode);
  it('has a golden file for the current ruleset version', () => {
    expect(existsSync(file)).toBe(true);
  });

  const goldens: Golden[] = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
  it.each(goldens.map((g, i) => [i, g] as const))('golden #%i reproduces exactly', (_i, golden) => {
    expect(golden.replay.mode ?? 'classic').toBe(mode);
    const result = simulateReplay(golden.replay);
    expect(result).toEqual({ ok: true, ticks: golden.ticks, hash: golden.hash });
  });

  if (mode === 'item') {
    it('triggers every item kind at least once across the goldens', () => {
      const seen = new Set<number>();
      let shieldBreaks = 0;
      for (const golden of goldens) {
        const state = createGame(golden.replay.seed, 'item');
        for (const [input, count] of golden.replay.inputs) {
          for (let i = 0; i < count; i++) {
            for (const event of step(state, input)) {
              if (event.type === 'item-pickup') seen.add(event.kind);
              if (event.type === 'shield-break') shieldBreaks++;
            }
          }
        }
      }
      expect([...seen].sort()).toEqual(Array.from({ length: ITEM_KIND_COUNT }, (_, kind) => kind));
      expect(shieldBreaks).toBeGreaterThan(0);
    });
  }
});
