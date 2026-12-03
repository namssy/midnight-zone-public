import type { GameMode } from '@game/core';
import type {
  ApiErrorCode,
  RankingsResponse,
  ReplayResponse,
  RunResponse,
  SessionResponse,
  SubmitRunRequest,
} from '@game/server/api';

/** 서버가 거부했으면 code가 서버의 오류 코드, 서버에 닿지 못했으면 'network'. */
export class ApiRequestError extends Error {
  constructor(readonly code: ApiErrorCode | 'network') {
    super(code);
  }
}

async function request<T>(method: string, url: string, body?: unknown, timeoutMs = 10_000): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      signal: AbortSignal.timeout(timeoutMs),
      ...(body === undefined
        ? {}
        : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiRequestError('network');
  }
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    // JSON이 아닌 응답은 서버가 아니라 프록시 등이 돌려준 것이다.
    throw new ApiRequestError('network');
  }
  if (!response.ok) {
    const code = (data as { error?: ApiErrorCode }).error;
    // 5xx는 다시 시도해 볼 만하므로 네트워크 오류처럼 다룬다.
    throw new ApiRequestError(response.status >= 500 || code === undefined ? 'network' : code);
  }
  return data as T;
}

export const api = {
  createSession: (mode: GameMode, timeoutMs: number) =>
    request<SessionResponse>('POST', '/api/sessions', { mode }, timeoutMs),
  submitRun: (body: SubmitRunRequest) => request<RunResponse>('POST', '/api/runs', body),
  setNickname: (runId: number, sessionId: string, nickname: string) =>
    request<RunResponse>('PUT', `/api/runs/${runId}/nickname`, { sessionId, nickname }),
  rankings: (mode: GameMode) => request<RankingsResponse>('GET', `/api/rankings?mode=${mode}`),
  replay: (runId: number) => request<ReplayResponse>('GET', `/api/runs/${runId}/replay`),
};
