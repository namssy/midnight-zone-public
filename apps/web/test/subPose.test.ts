import { describe, expect, it } from 'vitest';
import { SubPose } from '../src/logic/subPose.ts';

const turnColumns = (pose: SubPose, stepMs: number, steps: number): number[] => {
  const seen: number[] = [];
  for (let i = 0; i < steps; i++) {
    const frame = pose.frame();
    const value = frame.sheet === 'turn' ? frame.column : -1;
    if (seen.at(-1) !== value) seen.push(value);
    pose.advance(stepMs);
  }
  return seen;
};

describe('SubPose', () => {
  it('starts facing right and shows the movement direction when not turning', () => {
    const pose = new SubPose();
    expect(pose.frame()).toEqual({ sheet: 'directions', column: 0 });
    // → ↘ ↓ ↙ ← ↖ ↑ ↗ 중 좌우가 바뀌지 않는 방향들
    pose.move(1, 1);
    expect(pose.frame()).toEqual({ sheet: 'directions', column: 1 });
    pose.move(0, 1);
    expect(pose.frame()).toEqual({ sheet: 'directions', column: 2 });
    pose.move(0, -1);
    expect(pose.frame()).toEqual({ sheet: 'directions', column: 6 });
    pose.move(1, -1);
    expect(pose.frame()).toEqual({ sheet: 'directions', column: 7 });
  });

  it('turns right→left through ¾, front, ¾ in 150 ms, then shows the new direction', () => {
    const pose = new SubPose();
    pose.move(-1, 0);
    // 시작하자마자 한 열 나아간다: 오른쪽 ¾(3)
    expect(pose.frame()).toEqual({ sheet: 'turn', column: 3 });
    pose.advance(44);
    expect(pose.frame().column).toBe(3);
    pose.advance(1);
    expect(pose.frame()).toEqual({ sheet: 'turn', column: 2 });
    pose.advance(60);
    expect(pose.frame()).toEqual({ sheet: 'turn', column: 1 });
    pose.advance(44);
    expect(pose.turning).toBe(true);
    pose.advance(1);
    expect(pose.turning).toBe(false);
    expect(pose.frame()).toEqual({ sheet: 'directions', column: 4 });
  });

  it('turns left→right in the reverse order', () => {
    const pose = new SubPose();
    pose.move(-1, 0);
    pose.advance(1000);
    pose.move(1, 1);
    expect(turnColumns(pose, 5, 40)).toEqual([1, 2, 3, -1]);
    expect(pose.frame()).toEqual({ sheet: 'directions', column: 1 });
  });

  it('continues from the current column when reversed mid-turn', () => {
    const pose = new SubPose();
    pose.move(-1, 0);
    pose.advance(50); // 정면(2)에 들어선 직후
    expect(pose.frame().column).toBe(2);
    pose.move(1, 0);
    // 측면부터 다시 시작하지 않고 정면에서 오른쪽으로 되돌아간다.
    expect(turnColumns(pose, 5, 40)).toEqual([2, 3, -1]);
    expect(pose.frame()).toEqual({ sheet: 'directions', column: 0 });
  });

  it('keeps facing on vertical moves and finishes a turn even after stopping', () => {
    const pose = new SubPose();
    pose.move(0, 1);
    expect(pose.turning).toBe(false);
    pose.move(-1, -1); // 대각선도 수평 성분으로 판단한다
    expect(pose.turning).toBe(true);
    pose.move(0, 0);
    pose.advance(150);
    expect(pose.turning).toBe(false);
    expect(pose.frame()).toEqual({ sheet: 'directions', column: 5 });
    // 정지하면 마지막 자세를 유지한다.
    pose.move(0, 0);
    pose.advance(500);
    expect(pose.frame()).toEqual({ sheet: 'directions', column: 5 });
  });

  it('does not advance while time is not advanced (pause)', () => {
    const pose = new SubPose();
    pose.move(-1, 0);
    pose.advance(0);
    expect(pose.frame()).toEqual({ sheet: 'turn', column: 3 });
  });

  it('reset() faces right again', () => {
    const pose = new SubPose();
    pose.move(-1, 0);
    pose.reset();
    expect(pose.frame()).toEqual({ sheet: 'directions', column: 0 });
  });
});
