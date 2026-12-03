/** web과 공유하는 API 응답 타입. 타입만 둔다 (런타임 코드 없음). */
import type { GameMode, InputRle } from '@game/core';

/** 본문이 없거나 mode가 없으면 클래식이다. */
export interface CreateSessionRequest {
  mode?: GameMode;
}

export interface SessionResponse {
  sessionId: string;
  seed: number;
  mode: GameMode;
  /** 그 모드의 규칙 버전. */
  rulesetVersion: number;
}

export interface SubmitRunRequest {
  sessionId: string;
  inputs: InputRle;
  claimedTicks: number;
  nickname?: string;
}

export interface RunResponse {
  runId: number;
  ticks: number;
  /** 이 기록이 현재 랭킹에서 차지하는 순위 (1부터). 보류된 기록이면 공개됐을 때의 순위다. */
  rank: number;
  /**
   * 함께 보낸 닉네임이 금칙어에 걸려 닉네임 없이 저장했다.
   * 기록은 살아 있으므로 다른 닉네임을 붙이면 된다 (PUT /api/runs/:id/nickname).
   */
  nicknameRejected?: true;
  /** 입력 패턴이 자동 입력처럼 보여 랭킹에 올리지 않고 운영자 확인을 기다리는 기록. */
  held: boolean;
}

export interface RankingEntry {
  rank: number;
  runId: number;
  nickname: string;
  ticks: number;
  createdAt: number;
}

export interface RankingsResponse {
  mode: GameMode;
  rulesetVersion: number;
  entries: RankingEntry[];
}

export interface ReplayResponse {
  runId: number;
  nickname: string | null;
  ticks: number;
  mode: GameMode;
  rulesetVersion: number;
  seed: number;
  inputs: InputRle;
}

export type ApiErrorCode =
  | 'bad-request'
  | 'not-found'
  | 'rate-limited'
  | 'session-not-found'
  | 'session-used'
  | 'session-expired'
  | 'version-mismatch'
  | 'ticks-mismatch'
  | 'too-fast'
  | 'too-slow'
  | 'replay-invalid'
  | 'nickname-forbidden'
  | 'nickname-rejected'
  | 'nickname-already-set'
  | 'internal';

export interface ApiError {
  error: ApiErrorCode;
}
