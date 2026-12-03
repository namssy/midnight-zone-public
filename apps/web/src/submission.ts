/** 한 판의 기록 제출 상태 (설계 8.2절). 피격 즉시 시작하고, 게임오버 화면이 이어받아 보여 준다. */
import type { RunResponse, SubmitRunRequest } from '@game/server/api';
import { ApiRequestError, api } from './api.ts';
import { clearNickname, saveNickname } from './storage.ts';

export type SubmissionState =
  | { status: 'unsubmittable'; reason: 'offline' | 'pause-exceeded' }
  | { status: 'pending' }
  /** nicknameRejected: 저장해 둔 닉네임이 금칙어에 걸려 닉네임 없이 저장됐다. 새로 정해야 한다. */
  | { status: 'done'; run: RunResponse; nickname: string | null; nicknameRejected?: boolean }
  | { status: 'failed'; retryable: boolean; code: string };

export class Submission {
  state: SubmissionState;
  private listener: (() => void) | null = null;

  /** @param request 제출할 내용. 제출할 수 없는 판이면 그 이유. */
  constructor(private readonly request: SubmitRunRequest | 'offline' | 'pause-exceeded') {
    if (typeof request === 'string') {
      this.state = { status: 'unsubmittable', reason: request };
    } else {
      this.state = { status: 'pending' };
      void this.send(request);
    }
  }

  onChange(listener: (() => void) | null): void {
    this.listener = listener;
  }

  retry(): void {
    if (typeof this.request === 'string' || this.state.status !== 'failed') return;
    this.set({ status: 'pending' });
    void this.send(this.request);
  }

  /** 닉네임 없이 저장된 기록에 닉네임을 붙인다. 실패하면 ApiRequestError를 던진다. */
  async attachNickname(nickname: string): Promise<void> {
    if (typeof this.request === 'string' || this.state.status !== 'done') return;
    const run = await api.setNickname(this.state.run.runId, this.request.sessionId, nickname);
    saveNickname(nickname);
    this.set({ status: 'done', run, nickname });
  }

  private async send(request: SubmitRunRequest): Promise<void> {
    try {
      const run = await api.submitRun(request);
      if (run.nicknameRejected) {
        // 저장된 닉네임은 다시 보내 봐야 또 거절된다. 지우고 새로 받는다.
        clearNickname();
        this.set({ status: 'done', run, nickname: null, nicknameRejected: true });
      } else {
        this.set({ status: 'done', run, nickname: request.nickname ?? null });
      }
    } catch (error) {
      const code = error instanceof ApiRequestError ? error.code : 'network';
      this.set({ status: 'failed', retryable: code === 'network' || code === 'rate-limited', code });
    }
  }

  private set(state: SubmissionState): void {
    this.state = state;
    this.listener?.();
  }
}
