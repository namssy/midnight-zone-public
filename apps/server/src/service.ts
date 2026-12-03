import { randomBytes, randomInt } from 'node:crypto';
import {
  CONFIG,
  type GameMode,
  type InputRle,
  isGameMode,
  isNicknameBanned,
  RULESET_VERSIONS,
  simulateReplay,
  TICK_RATE,
} from '@game/core';
import { and, eq, isNull, lt, sql } from 'drizzle-orm';
import type {
  ApiErrorCode,
  RankingEntry,
  ReplayResponse,
  RunResponse,
  SessionResponse,
} from './api-types.ts';
import { detectBot } from './botcheck.ts';
import type { Db } from './db/index.ts';
import { runs, sessions } from './db/schema.ts';
import { LIMITS } from './limits.ts';

export class ServiceError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    readonly status: number,
  ) {
    super(code);
  }
}

/** DB에 적힌 모드 문자열을 확인한다. 알 수 없는 값이면 이 서버가 모르는 모드의 기록이다. */
function modeOf(value: string): GameMode {
  if (!isGameMode(value)) throw new ServiceError('version-mismatch', 409);
  return value;
}

/** 자동 판별에 걸려 아직 숨겨져 있는 기록. 운영자가 숨김을 풀면 더는 보류가 아니다. */
function isHeld(run: { hidden: boolean; flag: string | null }): boolean {
  return run.hidden && run.flag !== null;
}

export interface SubmitInput {
  sessionId: string;
  inputs: InputRle;
  claimedTicks: number;
  nickname?: string | undefined;
}

export class GameService {
  constructor(
    private readonly db: Db,
    private readonly now: () => number = Date.now,
  ) {}

  /** 모드는 여기서만 정한다. 제출 때는 받지 않으므로 다른 모드의 랭킹에 기록을 올릴 수 없다. */
  createSession(mode: GameMode = 'classic'): SessionResponse {
    const session = {
      id: randomBytes(24).toString('base64url'),
      // 시드는 반드시 서버가 고른다 (32비트 정수).
      seed: randomInt(0, 0x1_0000_0000) | 0,
      mode,
      rulesetVersion: RULESET_VERSIONS[mode],
      createdAt: this.now(),
    };
    this.db.insert(sessions).values(session).run();
    return { sessionId: session.id, seed: session.seed, mode, rulesetVersion: session.rulesetVersion };
  }

  /** 설계 8.2절의 검증. 싼 검사를 먼저 하고 재시뮬레이션은 마지막에 한다. */
  submitRun(input: SubmitInput): RunResponse & { mode: GameMode } {
    const now = this.now();
    const session = this.db.select().from(sessions).where(eq(sessions.id, input.sessionId)).get();
    if (!session) throw new ServiceError('session-not-found', 404);
    if (session.usedAt !== null) throw new ServiceError('session-used', 409);

    const elapsedMs = now - session.createdAt;
    if (elapsedMs > LIMITS.sessionTtlMs) throw new ServiceError('session-expired', 410);
    const mode = modeOf(session.mode);
    if (session.rulesetVersion !== RULESET_VERSIONS[mode]) throw new ServiceError('version-mismatch', 409);

    let totalTicks = 0;
    for (const run of input.inputs) totalTicks += run[1];
    if (totalTicks !== input.claimedTicks || totalTicks > CONFIG.maxTicks) {
      throw new ServiceError('ticks-mismatch', 422);
    }

    const simMs = (totalTicks * 1000) / TICK_RATE;
    const minElapsedMs = simMs - LIMITS.minElapsedToleranceMs - simMs * LIMITS.minElapsedToleranceRatio;
    if (elapsedMs < minElapsedMs) throw new ServiceError('too-fast', 422);
    if (elapsedMs > simMs + CONFIG.pause.allowanceMs + LIMITS.maxElapsedSlackMs) {
      throw new ServiceError('too-slow', 422);
    }

    const result = simulateReplay({
      mode,
      rulesetVersion: session.rulesetVersion,
      seed: session.seed,
      inputs: input.inputs,
    });
    if (!result.ok || result.ticks !== input.claimedTicks) {
      throw new ServiceError('replay-invalid', 422);
    }

    // 금칙어 닉네임은 기록까지 버리지 않고 닉네임만 뗀다. 플레이는 정상이고,
    // 브라우저에 저장된 예전 닉네임이 나중에 금칙어가 된 경우도 여기로 온다.
    const nicknameRejected = input.nickname !== undefined && isNicknameBanned(input.nickname);
    const nickname = nicknameRejected ? undefined : input.nickname;
    // 검증은 통과했지만 자동 입력으로 보이면 숨긴 채 저장한다. 운영자가 리플레이를 보고 풀어 준다.
    const flag = detectBot(input.inputs);

    // 세션 사용 처리와 기록 저장을 한 트랜잭션으로 묶는다.
    // 같은 세션을 동시에 제출해도 하나만 통과한다.
    const runId = this.db.transaction((tx) => {
      const claimed = tx
        .update(sessions)
        .set({ usedAt: now })
        .where(and(eq(sessions.id, session.id), isNull(sessions.usedAt)))
        .run();
      if (claimed.changes !== 1) throw new ServiceError('session-used', 409);
      const inserted = tx
        .insert(runs)
        .values({
          sessionId: session.id,
          nickname: nickname ?? null,
          ticks: result.ticks,
          mode,
          rulesetVersion: session.rulesetVersion,
          inputs: JSON.stringify(input.inputs),
          hidden: flag !== null,
          flag,
          createdAt: now,
        })
        .run();
      return Number(inserted.lastInsertRowid);
    });

    return {
      runId,
      ticks: result.ticks,
      rank: this.rankOf(mode, result.ticks, now, nickname),
      held: flag !== null,
      mode,
      ...(nicknameRejected ? { nicknameRejected: true as const } : {}),
    };
  }

  /** 닉네임 없는 기록에 한 번만 닉네임을 붙인다. sessionId가 소유 증명이다. */
  setNickname(runId: number, sessionId: string, nickname: string): RunResponse {
    const run = this.db.select().from(runs).where(eq(runs.id, runId)).get();
    // 기록이 없는 경우와 sessionId가 틀린 경우를 구분해 주지 않는다.
    if (!run || run.sessionId !== sessionId) throw new ServiceError('nickname-forbidden', 403);
    if (run.nickname !== null) throw new ServiceError('nickname-already-set', 409);
    if (isNicknameBanned(nickname)) throw new ServiceError('nickname-rejected', 422);
    const updated = this.db
      .update(runs)
      .set({ nickname })
      .where(and(eq(runs.id, runId), isNull(runs.nickname)))
      .run();
    if (updated.changes !== 1) throw new ServiceError('nickname-already-set', 409);
    return {
      runId,
      ticks: run.ticks,
      rank: this.rankOf(modeOf(run.mode), run.ticks, run.createdAt, nickname),
      held: isHeld(run),
    };
  }

  /** 그 모드의 현재 규칙 버전, 닉네임별 최고 기록 상위 N. 동점은 먼저 올린 기록이 위. */
  rankings(mode: GameMode = 'classic'): RankingEntry[] {
    const rows = this.db.all<{ id: number; nickname: string; ticks: number; created_at: number }>(sql`
      SELECT id, nickname, ticks, created_at FROM (
        SELECT id, nickname, ticks, created_at,
               ROW_NUMBER() OVER (
                 PARTITION BY nickname ORDER BY ticks DESC, created_at ASC, id ASC
               ) AS position
        FROM runs
        WHERE mode = ${mode} AND ruleset_version = ${RULESET_VERSIONS[mode]}
          AND nickname IS NOT NULL AND hidden = 0
      )
      WHERE position = 1
      ORDER BY ticks DESC, created_at ASC, id ASC
      LIMIT ${LIMITS.rankingSize}
    `);
    return rows.map((row, i) => ({
      rank: i + 1,
      runId: row.id,
      nickname: row.nickname,
      ticks: row.ticks,
      createdAt: row.created_at,
    }));
  }

  replay(runId: number): ReplayResponse {
    const row = this.db
      .select({ run: runs, seed: sessions.seed })
      .from(runs)
      .innerJoin(sessions, eq(runs.sessionId, sessions.id))
      .where(and(eq(runs.id, runId), eq(runs.hidden, false)))
      .get();
    if (!row) throw new ServiceError('not-found', 404);
    return {
      runId: row.run.id,
      nickname: row.run.nickname,
      ticks: row.run.ticks,
      mode: modeOf(row.run.mode),
      rulesetVersion: row.run.rulesetVersion,
      seed: row.seed,
      inputs: JSON.parse(row.run.inputs) as InputRle,
    };
  }

  /** 만료된 미사용 세션과, 닉네임이 끝내 붙지 않은 오래된 기록을 지운다. */
  cleanup(): void {
    const now = this.now();
    this.db
      .delete(runs)
      .where(and(isNull(runs.nickname), lt(runs.createdAt, now - LIMITS.anonymousRunTtlMs)))
      .run();
    this.db
      .delete(sessions)
      .where(and(isNull(sessions.usedAt), lt(sessions.createdAt, now - LIMITS.sessionTtlMs)))
      .run();
  }

  /**
   * 같은 모드에서 이 기록보다 앞서는 다른 닉네임의 수 + 1.
   * 같은 닉네임의 다른 기록은 세지 않는다 (랭킹에는 닉네임별 최고 기록만 나온다).
   */
  private rankOf(mode: GameMode, ticks: number, createdAt: number, nickname: string | undefined): number {
    const row = this.db.get<{ ahead: number }>(sql`
      SELECT COUNT(DISTINCT nickname) AS ahead FROM runs
      WHERE mode = ${mode} AND ruleset_version = ${RULESET_VERSIONS[mode]}
        AND nickname IS NOT NULL AND hidden = 0
        AND nickname IS NOT ${nickname ?? null}
        AND (ticks > ${ticks} OR (ticks = ${ticks} AND created_at < ${createdAt}))
    `);
    return (row?.ahead ?? 0) + 1;
  }
}
