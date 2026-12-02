import { CONFIG } from '@game/core';

/**
 * 한 판의 일시정지 허용량 (설계 7.6절).
 * 시간 합계(재개 카운트다운 포함)나 횟수가 상한을 넘으면 그 판은 제출 불가 기록이 된다.
 */
export class PauseBudget {
  private usedMs = 0;
  private openedAt: number | null = null;
  count = 0;

  constructor(
    private readonly allowanceMs: number = CONFIG.pause.allowanceMs,
    private readonly maxCount: number = CONFIG.pause.maxCount,
  ) {}

  /** 일시정지 시작. 재개 카운트다운 중에 다시 멈춘 경우에도 횟수는 센다. */
  begin(now: number): void {
    this.count++;
    if (this.openedAt === null) this.openedAt = now;
  }

  /** 카운트다운이 끝나 게임이 다시 진행되는 시점. */
  end(now: number): void {
    if (this.openedAt === null) return;
    this.usedMs += now - this.openedAt;
    this.openedAt = null;
  }

  totalMs(now: number): number {
    return this.usedMs + (this.openedAt === null ? 0 : now - this.openedAt);
  }

  remainingMs(now: number): number {
    return Math.max(0, this.allowanceMs - this.totalMs(now));
  }

  remainingCount(): number {
    return Math.max(0, this.maxCount - this.count);
  }

  exceeded(now: number): boolean {
    return this.count > this.maxCount || this.totalMs(now) > this.allowanceMs;
  }
}
