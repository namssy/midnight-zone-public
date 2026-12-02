import { TICK_RATE } from '@game/core';

export const TICK_MS = 1000 / TICK_RATE;

/**
 * 렌더 프레임과 무관하게 누적 시간으로 60Hz 고정 틱을 센다 (설계 7.2절).
 * 한 번에 따라잡는 틱 수에 상한을 두고 넘치는 시간은 버린다.
 * 실제 시간보다 빨리 진행하는 일은 없다 (서버의 "너무 빠른 제출" 검사에 걸리지 않게).
 */
export class TickClock {
  private accumulated = 0;

  constructor(private readonly maxCatchUpTicks = 5) {}

  reset(): void {
    this.accumulated = 0;
  }

  /** 지난 시간(ms)을 더하고, 이번에 진행할 틱 수를 돌려준다. */
  advance(deltaMs: number): number {
    if (deltaMs > 0) this.accumulated += deltaMs;
    const ticks = Math.floor(this.accumulated / TICK_MS);
    if (ticks > this.maxCatchUpTicks) {
      this.accumulated = 0;
      return this.maxCatchUpTicks;
    }
    this.accumulated -= ticks * TICK_MS;
    return ticks;
  }
}
