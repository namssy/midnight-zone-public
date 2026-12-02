/**
 * 잠수정의 표시 자세 (설계 7.3절 "잠수정 좌우 회전 연출").
 * 표시만 정한다. 이동, 충돌, 리플레이와는 무관하다.
 *
 * 좌우 방향이 바뀌면 측면 → ¾ → 정면 → ¾ → 반대쪽 측면 순서로 몸을 돌린다.
 * 전환이 끝나면 최근 이동 방향(8방향)의 그림을 보여 준다.
 */

/** 좌우 전환 시트의 열: 왼쪽 측면, 왼쪽 ¾, 정면, 오른쪽 ¾, 오른쪽 측면. */
const LEFT = 0;
const FRONT = 2;
const RIGHT = 4;
const THREE_QUARTER_MS = 45;
const FRONT_MS = 60;

/** 이동 방향 시트의 열 순서: → ↘ ↓ ↙ ← ↖ ↑ ↗. [dy+1][dx+1]로 찾는다. */
const DIRECTION_COLUMN = [
  [5, 6, 7],
  [4, -1, 0],
  [3, 2, 1],
] as const;

export type SubFrame = { sheet: 'turn' | 'directions'; column: number };

export class SubPose {
  private column = RIGHT;
  private target: typeof LEFT | typeof RIGHT = RIGHT;
  private dwellMs = 0;
  private direction = 0;

  /** 새 판은 오른쪽을 본다. */
  reset(): void {
    this.column = RIGHT;
    this.target = RIGHT;
    this.dwellMs = 0;
    this.direction = 0;
  }

  /** 실제로 움직인 양을 알린다. 정지(0, 0)면 마지막 자세를 유지한다. */
  move(dx: number, dy: number): void {
    const sx = Math.sign(dx);
    const sy = Math.sign(dy);
    if (sx === 0 && sy === 0) return;
    this.direction = DIRECTION_COLUMN[sy + 1]![sx + 1]!;
    // 위아래 이동은 마지막 좌우 방향을 유지한다.
    if (sx === 0) return;
    const wanted = sx > 0 ? RIGHT : LEFT;
    if (wanted === this.target) return;
    const turning = this.column !== this.target;
    this.target = wanted;
    // 측면에서 시작할 때는 바로 한 열 나아간다. 전환 도중의 재반전은 현재 열부터 이어 간다.
    if (!turning) {
      this.column += wanted === RIGHT ? 1 : -1;
      this.dwellMs = 0;
    }
  }

  /** 전환 시간을 진행한다. 일시정지 중에는 부르지 않는다. */
  advance(ms: number): void {
    while (this.column !== this.target && ms > 0) {
      const sideways = this.column === LEFT || this.column === RIGHT;
      const need = sideways ? 0 : this.column === FRONT ? FRONT_MS : THREE_QUARTER_MS;
      const left = need - this.dwellMs;
      if (ms < left) {
        this.dwellMs += ms;
        return;
      }
      ms -= left;
      this.dwellMs = 0;
      this.column += this.target === RIGHT ? 1 : -1;
    }
  }

  get turning(): boolean {
    return this.column !== this.target;
  }

  frame(): SubFrame {
    return this.turning
      ? { sheet: 'turn', column: this.column }
      : { sheet: 'directions', column: this.direction };
  }
}
