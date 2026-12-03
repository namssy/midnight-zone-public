/**
 * 잠수정의 표시 자세 (설계 7.3절 "잠수정 방향 전환 연출").
 * 표시만 정한다. 이동, 충돌, 리플레이와는 무관하다.
 *
 * 자세는 두 값으로 이루어진다.
 * - 몸을 돌린 정도(column): 왼쪽을 보는 측면(0), ¾(1), 정면(2), ¾(3), 오른쪽을 보는 측면(4)
 * - 기울기(tilt): -2..2, 한 단계가 45°. 화면에서 시계 방향이 양수다
 *
 * 오른쪽 측면을 tilt만큼 기울이면 ↑ ↗ → ↘ ↓, 왼쪽 측면을 기울이면 ↓ ↙ ← ↖ ↑ 가 된다.
 * 기울기를 그대로 두고 몸만 반대쪽으로 돌리면 정확히 반대 방향을 보게 되므로,
 * 어느 축에서든 방향을 뒤집을 때 "측면 → ¾ → 정면 → ¾ → 반대쪽 측면"으로 이어진다.
 * 뒤집는 게 아닌 방향 전환은 기울기만 45°씩 옮긴다.
 *
 * 두 값은 따로 목표를 향해 움직이므로, 전환 도중에 방향이 또 바뀌면 지금 자세에서 새 목표로 이어 간다.
 */

/** 몸을 돌린 정도. 자세 시트의 열이다. */
const LEFT = 0;
const FRONT = 2;
const RIGHT = 4;
type Side = typeof LEFT | typeof RIGHT;

const THREE_QUARTER_MS = 45;
const FRONT_MS = 60;
/** 기울기 한 단계(45°)를 머무는 시간. */
const TILT_STEP_MS = 30;
const MAX_TILT = 2;

/** column: 자세 시트의 열 (0~4). tilt: -2..2 (45° 단위, 화면 시계 방향이 양수). */
export type SubFrame = { column: number; tilt: number };

interface Pose {
  side: Side;
  tilt: number;
}

/**
 * 이동 방향(부호)을 나타낼 수 있는 자세들. 위아래는 어느 쪽 측면으로도 나타낼 수 있다.
 * 화면 좌표라 dy가 양수면 아래쪽이다.
 */
function posesFor(sx: number, sy: number): Pose[] {
  if (sx > 0) return [{ side: RIGHT, tilt: sy }];
  if (sx < 0) return [{ side: LEFT, tilt: -sy }];
  return [
    { side: RIGHT, tilt: sy * MAX_TILT },
    { side: LEFT, tilt: -sy * MAX_TILT },
  ];
}

export class SubPose {
  private column: number = RIGHT;
  private side: Side = RIGHT;
  private columnDwellMs = 0;
  private tilt = 0;
  private targetTilt = 0;
  private tiltDwellMs = 0;

  /** 새 판은 오른쪽을 본다. */
  reset(): void {
    this.column = RIGHT;
    this.side = RIGHT;
    this.columnDwellMs = 0;
    this.tilt = 0;
    this.targetTilt = 0;
    this.tiltDwellMs = 0;
  }

  /** 실제로 움직인 양을 알린다. 정지(0, 0)면 진행 중인 전환만 마무리하고 마지막 자세를 유지한다. */
  move(dx: number, dy: number): void {
    const sx = Math.sign(dx);
    const sy = Math.sign(dy);
    if (sx === 0 && sy === 0) return;
    const wanted = this.choose(posesFor(sx, sy));

    if (wanted.side !== this.side) {
      const resting = this.column === this.side;
      this.side = wanted.side;
      // 측면에서 시작할 때는 바로 한 열 나아간다. 전환 도중의 재반전은 현재 열부터 이어 간다.
      if (resting) {
        this.column += wanted.side === RIGHT ? 1 : -1;
        this.columnDwellMs = 0;
      }
    }
    if (wanted.tilt !== this.targetTilt) {
      const resting = this.tilt === this.targetTilt;
      this.targetTilt = wanted.tilt;
      // 기울기도 멈춰 있었다면 바로 한 단계 옮겨 입력에 즉시 반응한다.
      if (resting) {
        this.tilt += Math.sign(wanted.tilt - this.tilt);
        this.tiltDwellMs = 0;
      }
    }
  }

  /**
   * 지금 자세에서 가장 덜 기울여도 되는 쪽을 고른다. 그래서 ↑에서 ↓처럼 정반대로 갈 때는
   * 기울기를 180° 돌리는 대신 몸을 돌리는 전환(정면을 거침)을 쓰게 된다.
   * 기울일 양이 같으면 지금 몸이 더 가까운 쪽 측면을 고른다.
   */
  private choose(candidates: Pose[]): Pose {
    let best = candidates[0]!;
    for (const candidate of candidates.slice(1)) {
      const better = Math.abs(candidate.tilt - this.tilt) - Math.abs(best.tilt - this.tilt);
      if (better < 0 || (better === 0 && this.turnDistance(candidate.side) < this.turnDistance(best.side))) {
        best = candidate;
      }
    }
    return best;
  }

  /** 그 측면까지 몸을 얼마나 돌려야 하는지. 정확히 정면이면 가던 쪽을 더 가깝게 본다. */
  private turnDistance(side: Side): number {
    return Math.abs(side - this.column) - (side === this.side ? 0.5 : 0);
  }

  /** 전환 시간을 진행한다. 일시정지 중에는 부르지 않는다. */
  advance(ms: number): void {
    let left = ms;
    while (this.column !== this.side && left > 0) {
      const sideways = this.column === LEFT || this.column === RIGHT;
      const need = sideways ? 0 : this.column === FRONT ? FRONT_MS : THREE_QUARTER_MS;
      const remaining = need - this.columnDwellMs;
      if (left < remaining) {
        this.columnDwellMs += left;
        break;
      }
      left -= remaining;
      this.columnDwellMs = 0;
      this.column += this.side === RIGHT ? 1 : -1;
    }

    left = ms;
    while (this.tilt !== this.targetTilt && left > 0) {
      const remaining = TILT_STEP_MS - this.tiltDwellMs;
      if (left < remaining) {
        this.tiltDwellMs += left;
        break;
      }
      left -= remaining;
      this.tiltDwellMs = 0;
      this.tilt += Math.sign(this.targetTilt - this.tilt);
    }
  }

  /** 몸을 돌리거나 기울이는 중이면 true. */
  get turning(): boolean {
    return this.column !== this.side || this.tilt !== this.targetTilt;
  }

  frame(): SubFrame {
    return { column: this.column, tilt: this.tilt };
  }
}
