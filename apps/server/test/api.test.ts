import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import {
  CONFIG,
  createGame,
  encodeRle,
  type GameMode,
  type InputRle,
  RULESET_VERSION,
  RULESET_VERSIONS,
  step,
  TICK_RATE,
} from '@game/core';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { botInput } from '../../../packages/core/test/bot.ts';
import type { RankingsResponse, RunResponse, SessionResponse } from '../src/api-types.ts';
import { buildApp } from '../src/app.ts';
import { detectBot } from '../src/botcheck.ts';
import { type Db, openDb } from '../src/db/index.ts';
import { runs, sessions } from '../src/db/schema.ts';
import { LIMITS } from '../src/limits.ts';

let db: Db;
let app: FastifyInstance;
let now: number;

beforeEach(async () => {
  db = openDb(':memory:');
  now = 1_800_000_000_000;
  app = await buildApp({ db, now: () => now, rateLimit: false });
});

afterEach(async () => {
  await app.close();
});

/** 주어진 시드로 가만히 있다가(또는 주어진 입력으로) 맞을 때까지의 입력. */
function playUntilHit(seed: number, input = 0, mode: GameMode = 'classic'): number[] {
  const state = createGame(seed, mode);
  const inputs: number[] = [];
  while (!state.dead) {
    inputs.push(input);
    step(state, input);
  }
  return inputs;
}

const simMs = (ticks: number): number => (ticks * 1000) / TICK_RATE;

async function newSession(mode?: GameMode): Promise<SessionResponse> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/sessions',
    ...(mode === undefined ? {} : { payload: { mode } }),
  });
  expect(response.statusCode).toBe(200);
  return response.json();
}

function submit(body: { sessionId: string; inputs: InputRle; claimedTicks: number; nickname?: string }) {
  return app.inject({ method: 'POST', url: '/api/runs', payload: body });
}

/** 세션을 받고, 정상적으로 플레이하고, 플레이 시간만큼 시계를 돌린 뒤 제출한다. */
async function playAndSubmit(
  nickname?: string,
  input = 0,
  mode?: GameMode,
): Promise<RunResponse & { sessionId: string }> {
  const session = await newSession(mode);
  const inputs = playUntilHit(session.seed, input, session.mode);
  now += simMs(inputs.length) + 2000;
  const response = await submit({
    sessionId: session.sessionId,
    inputs: encodeRle(inputs),
    claimedTicks: inputs.length,
    ...(nickname === undefined ? {} : { nickname }),
  });
  expect(response.statusCode).toBe(200);
  return { ...response.json(), sessionId: session.sessionId };
}

async function rankings(mode?: GameMode): Promise<RankingsResponse> {
  const url = mode === undefined ? '/api/rankings' : `/api/rankings?mode=${mode}`;
  return (await app.inject({ method: 'GET', url })).json();
}

describe('POST /api/sessions', () => {
  it('issues a session with a server-chosen 32-bit seed', async () => {
    const a = await newSession();
    const b = await newSession();
    expect(a.rulesetVersion).toBe(RULESET_VERSION);
    expect(Number.isInteger(a.seed)).toBe(true);
    expect(a.seed).toBeGreaterThanOrEqual(-(2 ** 31));
    expect(a.seed).toBeLessThan(2 ** 31);
    expect(a.sessionId).not.toBe(b.sessionId);
    expect(a.sessionId.length).toBeGreaterThanOrEqual(32);
  });
});

describe('POST /api/runs', () => {
  it('accepts a legitimate replay and stores it', async () => {
    const run = await playAndSubmit('테스터');
    expect(run.rank).toBe(1);
    const stored = db.select().from(runs).where(eq(runs.id, run.runId)).get();
    expect(stored).toMatchObject({ ticks: run.ticks, nickname: '테스터', hidden: false });
  });

  it('rejects tampered claimedTicks', async () => {
    const session = await newSession();
    const inputs = playUntilHit(session.seed);
    now += simMs(inputs.length + 600) + 2000;
    const response = await submit({
      sessionId: session.sessionId,
      inputs: encodeRle(inputs),
      claimedTicks: inputs.length + 600,
    });
    expect(response.statusCode).toBe(422);
    expect(response.json()).toEqual({ error: 'ticks-mismatch' });
  });

  it('rejects a replay without a hit', async () => {
    const session = await newSession();
    const inputs = playUntilHit(session.seed).slice(0, -1);
    now += simMs(inputs.length) + 2000;
    const response = await submit({
      sessionId: session.sessionId,
      inputs: encodeRle(inputs),
      claimedTicks: inputs.length,
    });
    expect(response.json()).toEqual({ error: 'replay-invalid' });
  });

  it('rejects a replay with input after the hit', async () => {
    const session = await newSession();
    const inputs = [...playUntilHit(session.seed), 0, 0, 0];
    now += simMs(inputs.length) + 2000;
    const response = await submit({
      sessionId: session.sessionId,
      inputs: encodeRle(inputs),
      claimedTicks: inputs.length,
    });
    expect(response.json()).toEqual({ error: 'replay-invalid' });
  });

  it('rejects a replay recorded for another seed', async () => {
    const session = await newSession();
    const inputs = playUntilHit(session.seed + 1, 9);
    now += simMs(inputs.length) + 2000;
    const response = await submit({
      sessionId: session.sessionId,
      inputs: encodeRle(inputs),
      claimedTicks: inputs.length,
    });
    expect(response.json()).toEqual({ error: 'replay-invalid' });
  });

  it('rejects a reused session', async () => {
    const session = await newSession();
    const inputs = playUntilHit(session.seed);
    now += simMs(inputs.length) + 2000;
    const body = { sessionId: session.sessionId, inputs: encodeRle(inputs), claimedTicks: inputs.length };
    expect((await submit(body)).statusCode).toBe(200);
    const second = await submit(body);
    expect(second.statusCode).toBe(409);
    expect(second.json()).toEqual({ error: 'session-used' });
  });

  it('lets only one of two concurrent submissions through', async () => {
    const session = await newSession();
    const inputs = playUntilHit(session.seed);
    now += simMs(inputs.length) + 2000;
    const body = { sessionId: session.sessionId, inputs: encodeRle(inputs), claimedTicks: inputs.length };
    const results = await Promise.all([submit(body), submit(body), submit(body)]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409, 409]);
    expect(db.select().from(runs).all()).toHaveLength(1);
  });

  it('rejects an unknown session', async () => {
    const response = await submit({ sessionId: 'nope', inputs: [[0, 10]], claimedTicks: 10 });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: 'session-not-found' });
  });

  it('rejects an expired session', async () => {
    const session = await newSession();
    const inputs = playUntilHit(session.seed);
    now += LIMITS.sessionTtlMs + 1;
    const response = await submit({
      sessionId: session.sessionId,
      inputs: encodeRle(inputs),
      claimedTicks: inputs.length,
    });
    expect(response.statusCode).toBe(410);
    expect(response.json()).toEqual({ error: 'session-expired' });
  });

  it('rejects a session issued for another ruleset version', async () => {
    const session = await newSession();
    db.update(sessions)
      .set({ rulesetVersion: RULESET_VERSION + 1 })
      .run();
    const inputs = playUntilHit(session.seed);
    now += simMs(inputs.length) + 2000;
    const response = await submit({
      sessionId: session.sessionId,
      inputs: encodeRle(inputs),
      claimedTicks: inputs.length,
    });
    expect(response.json()).toEqual({ error: 'version-mismatch' });
  });

  it('rejects a submission faster than the simulated time', async () => {
    const session = await newSession();
    const inputs = playUntilHit(session.seed);
    now += simMs(inputs.length) - LIMITS.minElapsedToleranceMs - 500;
    const response = await submit({
      sessionId: session.sessionId,
      inputs: encodeRle(inputs),
      claimedTicks: inputs.length,
    });
    expect(response.json()).toEqual({ error: 'too-fast' });
  });

  it('rejects a submission slower than simulated time + pause allowance + slack', async () => {
    const session = await newSession();
    const inputs = playUntilHit(session.seed);
    now += simMs(inputs.length) + CONFIG.pause.allowanceMs + LIMITS.maxElapsedSlackMs + 1000;
    const response = await submit({
      sessionId: session.sessionId,
      inputs: encodeRle(inputs),
      claimedTicks: inputs.length,
    });
    expect(response.json()).toEqual({ error: 'too-slow' });
  });

  it('accepts a legitimate run that used the whole pause allowance', async () => {
    const session = await newSession();
    const inputs = playUntilHit(session.seed);
    now += simMs(inputs.length) + CONFIG.pause.allowanceMs + 3000;
    const response = await submit({
      sessionId: session.sessionId,
      inputs: encodeRle(inputs),
      claimedTicks: inputs.length,
    });
    expect(response.statusCode).toBe(200);
  });

  it('keeps the session usable after a rejected submission', async () => {
    const session = await newSession();
    const inputs = playUntilHit(session.seed);
    now += simMs(inputs.length) + 2000;
    const bad = await submit({
      sessionId: session.sessionId,
      inputs: encodeRle(inputs.slice(0, -1)),
      claimedTicks: inputs.length - 1,
    });
    expect(bad.statusCode).toBe(422);
    const good = await submit({
      sessionId: session.sessionId,
      inputs: encodeRle(inputs),
      claimedTicks: inputs.length,
    });
    expect(good.statusCode).toBe(200);
  });

  it.each([
    ['missing inputs', { sessionId: 'x', claimedTicks: 1 }],
    ['empty inputs', { sessionId: 'x', inputs: [], claimedTicks: 1 }],
    ['input out of range', { sessionId: 'x', inputs: [[16, 1]], claimedTicks: 1 }],
    ['zero-length run', { sessionId: 'x', inputs: [[0, 0]], claimedTicks: 1 }],
    ['fractional run', { sessionId: 'x', inputs: [[0, 1.5]], claimedTicks: 1 }],
    ['too long', { sessionId: 'x', inputs: [[0, CONFIG.maxTicks + 1]], claimedTicks: 1 }],
    ['bad nickname', { sessionId: 'x', inputs: [[0, 1]], claimedTicks: 1, nickname: '<script>' }],
  ])('rejects a malformed body: %s', async (_name, payload) => {
    const response = await app.inject({ method: 'POST', url: '/api/runs', payload });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: 'bad-request' });
  });
});

/** core의 회피 봇을 3틱(20Hz)마다 한 번씩만 결정하게 돌린다. 실제로 랭킹에 올라온 봇과 같은 모양이다. */
function botRun(seed: number): number[] {
  const state = createGame(seed, 'classic');
  const inputs: number[] = [];
  let input = 0;
  while (!state.dead && inputs.length < CONFIG.maxTicks) {
    if (state.tick % 3 === 0) input = botInput(state);
    inputs.push(input);
    step(state, input);
  }
  return inputs;
}

describe('자동 입력 판별', () => {
  async function submitBot(nickname?: string) {
    let session = await newSession();
    let inputs = botRun(session.seed);
    // 시드에 따라 일찍 맞거나 방향을 덜 바꿔 판별 기준에 못 미칠 수 있다.
    // 여기서는 판별에 걸린 기록을 서버가 어떻게 다루는지만 본다 (기준 자체는 botcheck.test.ts).
    for (let i = 0; i < 100 && detectBot(encodeRle(inputs)) === null; i++) {
      session = await newSession();
      inputs = botRun(session.seed);
    }
    expect(detectBot(encodeRle(inputs))).toBe('periodic-3');
    now += simMs(inputs.length) + 2000;
    const response = await submit({
      sessionId: session.sessionId,
      inputs: encodeRle(inputs),
      claimedTicks: inputs.length,
      ...(nickname === undefined ? {} : { nickname }),
    });
    expect(response.statusCode).toBe(200);
    return { ...(response.json() as RunResponse), sessionId: session.sessionId };
  }

  it('정상 기록은 보류하지 않는다', async () => {
    const run = await playAndSubmit('사람');
    expect(run.held).toBe(false);
  });

  it('주기적으로 빠르게 바뀌는 입력은 숨긴 채 저장하고 보류라고 알린다', async () => {
    const run = await submitBot('봇계정');
    expect(run.held).toBe(true);
    const stored = db.select().from(runs).where(eq(runs.id, run.runId)).get();
    expect(stored).toMatchObject({ hidden: true, flag: 'periodic-3', nickname: '봇계정' });
    expect((await rankings()).entries).toHaveLength(0);
  });

  it('보류된 기록에도 닉네임은 붙일 수 있고, 계속 보류 상태로 알린다', async () => {
    const run = await submitBot();
    const response = await app.inject({
      method: 'PUT',
      url: `/api/runs/${run.runId}/nickname`,
      payload: { sessionId: run.sessionId, nickname: '나중' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ held: true });
    expect((await rankings()).entries).toHaveLength(0);
  });

  it('운영자가 숨김을 풀면 랭킹에 나온다', async () => {
    const run = await submitBot('오탐');
    db.update(runs).set({ hidden: false }).where(eq(runs.id, run.runId)).run();
    expect((await rankings()).entries.map((e) => e.nickname)).toEqual(['오탐']);
  });
});

describe('PUT /api/runs/:id/nickname', () => {
  const put = (runId: number, sessionId: string, nickname: string) =>
    app.inject({ method: 'PUT', url: `/api/runs/${runId}/nickname`, payload: { sessionId, nickname } });

  it('attaches a nickname once, using the sessionId as proof', async () => {
    const run = await playAndSubmit();
    expect((await rankings()).entries).toHaveLength(0);

    const response = await put(run.runId, run.sessionId, '  새  이름 ');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ runId: run.runId, rank: 1 });
    expect((await rankings()).entries[0]).toMatchObject({ nickname: '새 이름', runId: run.runId });
  });

  it('rejects a wrong sessionId', async () => {
    const run = await playAndSubmit();
    const other = await newSession();
    const response = await put(run.runId, other.sessionId, 'thief');
    expect(response.statusCode).toBe(403);
    expect((await rankings()).entries).toHaveLength(0);
  });

  it('does not reveal whether a run exists', async () => {
    const response = await put(9999, 'whatever', 'someone');
    expect(response.statusCode).toBe(403);
  });

  it('rejects attaching a nickname twice', async () => {
    const run = await playAndSubmit();
    expect((await put(run.runId, run.sessionId, 'first')).statusCode).toBe(200);
    const second = await put(run.runId, run.sessionId, 'second');
    expect(second.statusCode).toBe(409);
    expect((await rankings()).entries[0]?.nickname).toBe('first');
  });

  it('rejects renaming a run submitted with a nickname', async () => {
    const run = await playAndSubmit('original');
    expect((await put(run.runId, run.sessionId, 'changed')).statusCode).toBe(409);
  });

  it.each(['a', 'x'.repeat(13), 'bad<name>', '   '])('rejects invalid nickname %j', async (nickname) => {
    const run = await playAndSubmit();
    expect((await put(run.runId, run.sessionId, nickname)).statusCode).toBe(400);
  });
});

describe('GET /api/rankings', () => {
  /** 검증을 거치지 않고 기록을 직접 넣는다 (정렬·필터 테스트용). */
  function insertRun(values: {
    nickname: string | null;
    ticks: number;
    createdAt: number;
    hidden?: boolean;
    version?: number;
  }): number {
    const id = `s${Math.random()}`;
    db.insert(sessions)
      .values({ id, seed: 1, rulesetVersion: RULESET_VERSION, createdAt: 0, usedAt: 1 })
      .run();
    const result = db
      .insert(runs)
      .values({
        sessionId: id,
        nickname: values.nickname,
        ticks: values.ticks,
        rulesetVersion: values.version ?? RULESET_VERSION,
        inputs: '[[0,1]]',
        hidden: values.hidden ?? false,
        createdAt: values.createdAt,
      })
      .run();
    return Number(result.lastInsertRowid);
  }

  it('shows the best run per nickname, ties broken by earlier submission', async () => {
    insertRun({ nickname: 'A', ticks: 100, createdAt: 10 });
    const bestA = insertRun({ nickname: 'A', ticks: 500, createdAt: 20 });
    insertRun({ nickname: 'A', ticks: 300, createdAt: 30 });
    const late = insertRun({ nickname: 'Late', ticks: 500, createdAt: 40 });
    const top = insertRun({ nickname: 'Top', ticks: 900, createdAt: 50 });

    const { entries, rulesetVersion } = await rankings();
    expect(rulesetVersion).toBe(RULESET_VERSION);
    expect(entries.map((e) => [e.rank, e.nickname, e.runId, e.ticks])).toEqual([
      [1, 'Top', top, 900],
      [2, 'A', bestA, 500],
      [3, 'Late', late, 500],
    ]);
  });

  it('excludes runs without a nickname, hidden runs and other ruleset versions', async () => {
    insertRun({ nickname: null, ticks: 999, createdAt: 1 });
    insertRun({ nickname: 'Cheater', ticks: 999, createdAt: 2, hidden: true });
    insertRun({ nickname: 'Old', ticks: 999, createdAt: 3, version: RULESET_VERSION + 1 });
    insertRun({ nickname: 'Visible', ticks: 10, createdAt: 4 });
    expect((await rankings()).entries.map((e) => e.nickname)).toEqual(['Visible']);
  });

  it('limits the list to the top 100', async () => {
    for (let i = 0; i < 105; i++) insertRun({ nickname: `p${i}`, ticks: 1000 - i, createdAt: i });
    const { entries } = await rankings();
    expect(entries).toHaveLength(LIMITS.rankingSize);
    expect(entries.at(-1)).toMatchObject({ rank: 100, nickname: 'p99' });
  });

  it('reports the rank of a new run among other nicknames', async () => {
    insertRun({ nickname: 'God', ticks: CONFIG.maxTicks, createdAt: 1 });
    insertRun({ nickname: 'God', ticks: CONFIG.maxTicks - 1, createdAt: 2 });
    insertRun({ nickname: 'Hidden', ticks: CONFIG.maxTicks, createdAt: 3, hidden: true });
    insertRun({ nickname: 'Low', ticks: 1, createdAt: 4 });
    const run = await playAndSubmit('Me');
    expect(run.rank).toBe(2);
  });
});

describe('닉네임 금칙어', () => {
  it('금칙어 닉네임과 함께 낸 기록은 닉네임 없이 저장하고 그 사실을 알린다', async () => {
    const run = await playAndSubmit('씨발');
    expect(run.nicknameRejected).toBe(true);
    expect(db.select().from(runs).where(eq(runs.id, run.runId)).get()?.nickname).toBeNull();
    expect((await rankings()).entries).toEqual([]);

    // 기록은 살아 있어서 다른 닉네임을 붙일 수 있다.
    const response = await app.inject({
      method: 'PUT',
      url: `/api/runs/${run.runId}/nickname`,
      payload: { sessionId: run.sessionId, nickname: '착한이름' },
    });
    expect(response.statusCode).toBe(200);
    expect((await rankings()).entries.map((e) => e.nickname)).toEqual(['착한이름']);
  });

  it('보통 닉네임에는 nicknameRejected가 붙지 않는다', async () => {
    const run = await playAndSubmit('테스터');
    expect(run.nicknameRejected).toBeUndefined();
  });

  it('금칙어 닉네임은 붙일 수 없고, 거절된 뒤에도 다른 닉네임을 붙일 수 있다', async () => {
    const run = await playAndSubmit();
    const attach = (nickname: string) =>
      app.inject({
        method: 'PUT',
        url: `/api/runs/${run.runId}/nickname`,
        payload: { sessionId: run.sessionId, nickname },
      });
    for (const nickname of ['개새끼', 'f u c k', 'sh1t', 'ㅅㅂ']) {
      const response = await attach(nickname);
      expect(response.statusCode).toBe(422);
      expect(response.json()).toEqual({ error: 'nickname-rejected' });
    }
    expect((await attach('시바견')).statusCode).toBe(200);
  });
});

describe('게임 모드', () => {
  it('mode가 없는 세션 요청은 클래식이다', async () => {
    const session = await newSession();
    expect(session).toMatchObject({ mode: 'classic', rulesetVersion: RULESET_VERSIONS.classic });
    const empty = await app.inject({ method: 'POST', url: '/api/sessions', payload: {} });
    expect(empty.json()).toMatchObject({ mode: 'classic' });
  });

  it('아이템전 세션을 발급하고, 알 수 없는 모드는 거절한다', async () => {
    const session = await newSession('item');
    expect(session).toMatchObject({ mode: 'item', rulesetVersion: RULESET_VERSIONS.item });
    const bad = await app.inject({ method: 'POST', url: '/api/sessions', payload: { mode: 'hard' } });
    expect(bad.statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/api/rankings?mode=hard' })).statusCode).toBe(400);
  });

  it('세션의 모드로 검증한다: 아이템전 세션에 클래식으로 플레이한 입력은 통과하지 못한다', async () => {
    const session = await newSession('item');
    const inputs = playUntilHit(session.seed, 0, 'classic');
    now += simMs(inputs.length) + 2000;
    const response = await submit({
      sessionId: session.sessionId,
      inputs: encodeRle(inputs),
      claimedTicks: inputs.length,
    });
    expect(response.statusCode).toBe(422);
    expect(response.json()).toEqual({ error: 'replay-invalid' });
  });

  it('제출 때 보낸 mode는 무시한다 (클래식 세션의 기록을 아이템전 랭킹에 올릴 수 없다)', async () => {
    const session = await newSession();
    const inputs = playUntilHit(session.seed);
    now += simMs(inputs.length) + 2000;
    const response = await app.inject({
      method: 'POST',
      url: '/api/runs',
      payload: {
        sessionId: session.sessionId,
        inputs: encodeRle(inputs),
        claimedTicks: inputs.length,
        nickname: '클래식',
        mode: 'item',
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().mode).toBeUndefined();
    expect((await rankings('item')).entries).toEqual([]);
    expect((await rankings('classic')).entries.map((e) => e.nickname)).toEqual(['클래식']);
  });

  it('랭킹과 순위는 모드별로 나뉘고, 닉네임은 두 모드에 같이 쓴다', async () => {
    const classicA = await playAndSubmit('같은이름', 0, 'classic');
    const itemA = await playAndSubmit('같은이름', 0, 'item');
    const itemB = await playAndSubmit('아이템만', 9, 'item');
    expect(classicA.rank).toBe(1);
    expect(itemA.rank).toBe(1);

    const classic = await rankings();
    expect(classic).toMatchObject({ mode: 'classic', rulesetVersion: RULESET_VERSIONS.classic });
    expect(classic.entries.map((e) => e.runId)).toEqual([classicA.runId]);

    const item = await rankings('item');
    expect(item).toMatchObject({ mode: 'item', rulesetVersion: RULESET_VERSIONS.item });
    expect(item.entries.map((e) => e.runId).sort()).toEqual([itemA.runId, itemB.runId].sort());
    expect(item.entries.map((e) => e.rank)).toEqual([1, 2]);
  });

  it('리플레이 응답에 모드가 들어 있고 그 모드로 재현된다', async () => {
    const run = await playAndSubmit('아이템', 5, 'item');
    const replay = (await app.inject({ method: 'GET', url: `/api/runs/${run.runId}/replay` })).json();
    expect(replay).toMatchObject({ mode: 'item', rulesetVersion: RULESET_VERSIONS.item, ticks: run.ticks });
    expect(playUntilHit(replay.seed, 5, 'item')).toHaveLength(run.ticks);
    expect(db.select().from(runs).where(eq(runs.id, run.runId)).get()?.mode).toBe('item');
  });

  it('나중에 붙인 닉네임의 순위도 그 기록의 모드에서 센다', async () => {
    await playAndSubmit('클래식고수', 0, 'classic');
    const run = await playAndSubmit(undefined, 0, 'item');
    const response = await app.inject({
      method: 'PUT',
      url: `/api/runs/${run.runId}/nickname`,
      payload: { sessionId: run.sessionId, nickname: '늦은이름' },
    });
    expect(response.json()).toMatchObject({ rank: 1 });
  });
});

describe('GET /api/runs/:id/replay', () => {
  it('returns seed, inputs and ruleset version that reproduce the run', async () => {
    const run = await playAndSubmit('replayer', 9);
    const response = await app.inject({ method: 'GET', url: `/api/runs/${run.runId}/replay` });
    expect(response.statusCode).toBe(200);
    const replay = response.json();
    expect(replay).toMatchObject({
      runId: run.runId,
      nickname: 'replayer',
      ticks: run.ticks,
      rulesetVersion: RULESET_VERSION,
    });
    expect(replay.sessionId).toBeUndefined();
    expect(playUntilHit(replay.seed, 9)).toHaveLength(run.ticks);
  });

  it('hides hidden runs and unknown ids', async () => {
    const run = await playAndSubmit('gone');
    db.update(runs).set({ hidden: true }).run();
    expect((await app.inject({ method: 'GET', url: `/api/runs/${run.runId}/replay` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/api/runs/12345/replay' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/api/runs/abc/replay' })).statusCode).toBe(400);
  });
});

describe('cleanup', () => {
  it('removes expired unused sessions and old runs without a nickname', async () => {
    const unused = await newSession();
    const anonymous = await playAndSubmit();
    const named = await playAndSubmit('keeper');
    now += LIMITS.anonymousRunTtlMs + 1;
    const fresh = await newSession();
    app.service.cleanup();

    const sessionIds = db
      .select()
      .from(sessions)
      .all()
      .map((s) => s.id);
    expect(sessionIds).not.toContain(unused.sessionId);
    expect(sessionIds).toContain(fresh.sessionId);
    const runIds = db
      .select()
      .from(runs)
      .all()
      .map((r) => r.id);
    expect(runIds).toEqual([named.runId]);
    expect(runIds).not.toContain(anonymous.runId);
  });
});

describe('rate limiting', () => {
  it('limits session creation per IP', async () => {
    const limited = await buildApp({ db, now: () => now });
    const codes: number[] = [];
    for (let i = 0; i < 32; i++) {
      codes.push((await limited.inject({ method: 'POST', url: '/api/sessions' })).statusCode);
    }
    await limited.close();
    expect(codes.filter((c) => c === 200)).toHaveLength(30);
    expect(codes.at(-1)).toBe(429);
  });

  it('keys the limit on the proxy-reported client IP and ignores spoofed X-Forwarded-For entries', async () => {
    const proxied = await buildApp({ db, now: () => now, trustProxyHops: 1 });
    const request = (forwardedFor: string) =>
      proxied.inject({ method: 'POST', url: '/api/sessions', headers: { 'x-forwarded-for': forwardedFor } });
    // 프록시는 실제 접속 IP를 맨 뒤에 덧붙인다. 앞부분은 클라이언트가 마음대로 넣을 수 있다.
    for (let i = 0; i < 30; i++) {
      expect((await request(`10.0.0.${i}, 203.0.113.7`)).statusCode).toBe(200);
    }
    expect((await request('10.9.9.9, 203.0.113.7')).statusCode).toBe(429);
    // 다른 실제 IP는 영향을 받지 않는다.
    expect((await request('203.0.113.8')).statusCode).toBe(200);
    await proxied.close();
  });
});

describe('웹 페이지의 링크 미리보기 메타 태그', () => {
  let webDist: string;
  let web: FastifyInstance;

  const html =
    '<meta property="og:url" content="/" /><meta property="og:image" content="/og.png" />' +
    '<meta name="twitter:image" content="/og.png" /><link rel="apple-touch-icon" href="/apple-touch-icon.png" />';

  beforeEach(() => {
    webDist = mkdtempSync(join(tmpdir(), 'web-dist-'));
    writeFileSync(join(webDist, 'index.html'), html);
  });

  afterEach(async () => {
    await web.close();
    rmSync(webDist, { recursive: true });
  });

  const page = async (headers: Record<string, string> = {}, url = '/') =>
    (await web.inject({ method: 'GET', url, headers })).body;

  it('요청의 Host로 절대 주소를 만들고, 다른 경로는 건드리지 않는다', async () => {
    web = await buildApp({ db, webDist, rateLimit: false });
    for (const url of ['/', '/index.html']) {
      const body = await page({ host: 'game.example.com' }, url);
      expect(body).toContain('property="og:url" content="http://game.example.com/"');
      expect(body).toContain('property="og:image" content="http://game.example.com/og.png"');
      expect(body).toContain('name="twitter:image" content="http://game.example.com/og.png"');
      expect(body).toContain('href="/apple-touch-icon.png"');
    }
  });

  it('믿는 프록시가 알려 준 프로토콜을 쓴다', async () => {
    web = await buildApp({ db, webDist, rateLimit: false, trustProxyHops: 1 });
    const body = await page({ host: 'game.example.com', 'x-forwarded-proto': 'https' });
    expect(body).toContain('content="https://game.example.com/og.png"');
  });

  it('공개 주소가 설정되어 있으면 Host 대신 그 값을 쓴다', async () => {
    web = await buildApp({ db, webDist, rateLimit: false, publicUrl: 'https://midnight.example/' });
    const body = await page({ host: 'other.example.com' });
    expect(body).toContain('content="https://midnight.example/og.png"');
    expect(body).not.toContain('other.example.com');
  });

  it('호스트 이름 모양이 아닌 Host는 HTML에 넣지 않는다', async () => {
    web = await buildApp({ db, webDist, rateLimit: false });
    expect(await page({ host: 'evil"><script>' })).toBe(html);
  });
});

describe('응답 압축', () => {
  let webDist: string;
  let web: FastifyInstance;
  const script = `console.log(${JSON.stringify('심해 '.repeat(2000))});`;

  beforeEach(async () => {
    webDist = mkdtempSync(join(tmpdir(), 'web-dist-'));
    writeFileSync(join(webDist, 'index.html'), '<!doctype html>');
    writeFileSync(join(webDist, 'app.js'), script);
    writeFileSync(join(webDist, 'song.m4a'), Buffer.alloc(5000, 1));
    web = await buildApp({ db, webDist, rateLimit: false });
  });

  afterEach(async () => {
    await web.close();
    rmSync(webDist, { recursive: true });
  });

  const get = (url: string, encoding?: string) =>
    web.inject({
      method: 'GET',
      url,
      headers: encoding === undefined ? {} : { 'accept-encoding': encoding },
    });

  it('브라우저가 받는다고 한 방식으로 JS를 압축한다 (brotli 우선)', async () => {
    const br = await get('/app.js', 'gzip, deflate, br');
    expect(br.headers['content-encoding']).toBe('br');
    expect(brotliDecompressSync(br.rawPayload).toString()).toBe(script);
    expect(br.rawPayload.length).toBeLessThan(script.length / 10);

    const gzip = await get('/app.js', 'gzip');
    expect(gzip.headers['content-encoding']).toBe('gzip');
    expect(gunzipSync(gzip.rawPayload).toString()).toBe(script);
  });

  it('압축을 받지 않는 클라이언트에는 그대로 보낸다', async () => {
    const plain = await get('/app.js');
    expect(plain.headers['content-encoding']).toBeUndefined();
    expect(plain.body).toBe(script);
  });

  it('이미 압축된 형식(음악)은 다시 압축하지 않는다', async () => {
    const song = await get('/song.m4a', 'gzip, br');
    expect(song.headers['content-encoding']).toBeUndefined();
    expect(song.rawPayload.length).toBe(5000);
  });
});

describe('보안 헤더, 캐시, 없는 주소', () => {
  let webDist: string;
  let web: FastifyInstance;

  beforeEach(async () => {
    webDist = mkdtempSync(join(tmpdir(), 'web-dist-'));
    mkdirSync(join(webDist, 'assets'));
    writeFileSync(join(webDist, 'index.html'), '<!doctype html>');
    writeFileSync(join(webDist, 'assets', 'index-abc123.js'), 'console.log(1)');
    writeFileSync(join(webDist, 'og.png'), Buffer.alloc(10));
    web = await buildApp({ db, webDist, rateLimit: false });
  });

  afterEach(async () => {
    await web.close();
    rmSync(webDist, { recursive: true });
  });

  const get = (url: string) => web.inject({ method: 'GET', url });

  it('페이지, 정적 파일, API 응답 모두에 보안 헤더를 붙인다', async () => {
    for (const url of ['/', '/assets/index-abc123.js', '/api/rankings', '/nope']) {
      const { headers } = await get(url);
      expect(headers['x-content-type-options'], url).toBe('nosniff');
      expect(headers['x-frame-options'], url).toBe('DENY');
      expect(headers['referrer-policy'], url).toBe('strict-origin-when-cross-origin');
      expect(headers['content-security-policy'], url).toContain("default-src 'self'");
      expect(headers['content-security-policy'], url).toContain("frame-ancestors 'none'");
    }
  });

  it('해시가 붙은 assets 파일만 오래 캐시하고, 이름이 고정된 파일은 매번 확인하게 둔다', async () => {
    expect((await get('/assets/index-abc123.js')).headers['cache-control']).toBe(
      'public, max-age=31536000, immutable',
    );
    expect((await get('/og.png')).headers['cache-control']).toBe('public, max-age=0');
    expect((await get('/')).headers['cache-control']).toBe('no-cache');
  });

  it('없는 페이지는 404 HTML로, 없는 API는 404 JSON으로 답한다', async () => {
    const page = await get('/nope');
    expect(page.statusCode).toBe(404);
    expect(page.headers['content-type']).toContain('text/html');
    expect(page.body).toContain('href="/"');

    const api = await get('/api/nope');
    expect(api.statusCode).toBe(404);
    expect(api.json()).toEqual({ error: 'not-found' });

    const post = await web.inject({ method: 'POST', url: '/nope' });
    expect(post.statusCode).toBe(404);
    expect(post.json()).toEqual({ error: 'not-found' });
  });
});
