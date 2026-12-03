import { describe, expect, it } from 'vitest';
import { SubPose } from '../src/logic/subPose.ts';

/** 자세를 "열/기울기"로 적는다. 열: 0 왼쪽 측면, 2 정면, 4 오른쪽 측면. 기울기: 45° 단위, 시계 방향이 양수. */
const show = (pose: SubPose): string => {
  const { column, tilt } = pose.frame();
  return `${column}/${tilt}`;
};

/** stepMs씩 진행하며 거쳐 간 자세를 차례로 모은다 (같은 자세가 이어지면 한 번만). */
const path = (pose: SubPose, stepMs = 5, steps = 60): string[] => {
  const seen: string[] = [];
  for (let i = 0; i < steps; i++) {
    if (seen.at(-1) !== show(pose)) seen.push(show(pose));
    pose.advance(stepMs);
  }
  return seen;
};

const settle = (pose: SubPose): void => pose.advance(1000);

/** 화면 좌표: dy가 양수면 아래. */
const DIRECTIONS = {
  '→': [1, 0, '4/0'],
  '↘': [1, 1, '4/1'],
  '↗': [1, -1, '4/-1'],
  '←': [-1, 0, '0/0'],
  '↖': [-1, -1, '0/1'],
  '↙': [-1, 1, '0/-1'],
} as const;

describe('SubPose', () => {
  it('새 판은 오른쪽을 본다', () => {
    expect(show(new SubPose())).toBe('4/0');
  });

  it('여덟 방향 모두 전환이 끝나면 그 방향의 측면 자세가 된다', () => {
    for (const [name, [dx, dy, expected]] of Object.entries(DIRECTIONS)) {
      const pose = new SubPose();
      pose.move(dx, dy);
      settle(pose);
      expect(show(pose), name).toBe(expected);
      expect(pose.turning, name).toBe(false);
    }
    // 위아래는 보고 있던 쪽 측면을 그대로 기울인다.
    const up = new SubPose();
    up.move(0, -1);
    settle(up);
    expect(show(up)).toBe('4/-2');
    const downFromLeft = new SubPose();
    downFromLeft.move(-1, 0);
    settle(downFromLeft);
    downFromLeft.move(0, 1);
    settle(downFromLeft);
    expect(show(downFromLeft)).toBe('0/-2');
  });

  describe('방향을 뒤집을 때는 정면을 거쳐 몸을 돌린다', () => {
    it('좌우: 오른쪽 → 왼쪽은 ¾ 45ms, 정면 60ms, ¾ 45ms로 150ms가 걸린다', () => {
      const pose = new SubPose();
      pose.move(-1, 0);
      // 시작하자마자 한 열 나아간다.
      expect(show(pose)).toBe('3/0');
      pose.advance(44);
      expect(show(pose)).toBe('3/0');
      pose.advance(1);
      expect(show(pose)).toBe('2/0');
      pose.advance(60);
      expect(show(pose)).toBe('1/0');
      pose.advance(44);
      expect(pose.turning).toBe(true);
      pose.advance(1);
      expect(pose.turning).toBe(false);
      expect(show(pose)).toBe('0/0');
    });

    it('좌우: 왼쪽 → 오른쪽은 역순이다', () => {
      const pose = new SubPose();
      pose.move(-1, 0);
      settle(pose);
      pose.move(1, 0);
      expect(path(pose)).toEqual(['1/0', '2/0', '3/0', '4/0']);
    });

    it('상하: 위 → 아래는 세로로 선 채 몸을 돌린다 (기울기는 그대로)', () => {
      const pose = new SubPose();
      pose.move(0, -1);
      settle(pose);
      pose.move(0, 1);
      expect(path(pose)).toEqual(['3/-2', '2/-2', '1/-2', '0/-2']);
      // 다시 위로: 같은 길을 되돌아간다.
      pose.move(0, -1);
      expect(path(pose)).toEqual(['1/-2', '2/-2', '3/-2', '4/-2']);
    });

    it('대각선: ↗ → ↙, ↘ → ↖ 도 기울기를 유지한 채 몸을 돌린다', () => {
      const rising = new SubPose();
      rising.move(1, -1);
      settle(rising);
      rising.move(-1, 1);
      expect(path(rising)).toEqual(['3/-1', '2/-1', '1/-1', '0/-1']);

      const diving = new SubPose();
      diving.move(1, 1);
      settle(diving);
      diving.move(-1, -1);
      expect(path(diving)).toEqual(['3/1', '2/1', '1/1', '0/1']);
    });

    it('어느 축이든 뒤집는 데 걸리는 시간은 150ms로 같다', () => {
      for (const [dx, dy] of [
        [1, 0],
        [0, 1],
        [1, 1],
        [1, -1],
      ] as const) {
        const pose = new SubPose();
        pose.move(dx, dy);
        settle(pose);
        pose.move(-dx, -dy);
        pose.advance(149);
        expect(pose.turning, `${dx},${dy}`).toBe(true);
        pose.advance(1);
        expect(pose.turning, `${dx},${dy}`).toBe(false);
      }
    });
  });

  describe('뒤집는 게 아닌 방향 전환은 기울기만 45°씩 옮긴다', () => {
    it('→ 에서 ↑ 로: 바로 한 단계 기울고 30ms 뒤에 끝난다', () => {
      const pose = new SubPose();
      pose.move(0, -1);
      expect(show(pose)).toBe('4/-1');
      pose.advance(29);
      expect(show(pose)).toBe('4/-1');
      pose.advance(1);
      expect(show(pose)).toBe('4/-2');
      expect(pose.turning).toBe(false);
    });

    it('↗ 에서 ↘ 로: 수평을 거쳐 간다', () => {
      const pose = new SubPose();
      pose.move(1, -1);
      settle(pose);
      pose.move(1, 1);
      expect(path(pose)).toEqual(['4/0', '4/1']);
    });

    it('↗ 에서 ↖ 로: 몸을 돌리면서 기울기도 함께 옮긴다', () => {
      const pose = new SubPose();
      pose.move(1, -1);
      settle(pose);
      pose.move(-1, -1);
      expect(path(pose)).toEqual(['3/0', '3/1', '2/1', '1/1', '0/1']);
    });

    it('덜 기울여도 되는 쪽을 고른다: ↗ 에서 ↓ 는 몸을 돌려서 간다', () => {
      const pose = new SubPose();
      pose.move(1, -1);
      settle(pose);
      pose.move(0, 1);
      settle(pose);
      // 오른쪽 측면을 135° 기울이는 대신, 왼쪽 측면으로 돌아 45°만 기울인다.
      expect(show(pose)).toBe('0/-2');
    });
  });

  describe('전환 도중에 방향이 바뀌면 지금 자세에서 이어 간다', () => {
    it('좌우로 돌다가 되돌아가면 현재 열부터 돌아간다', () => {
      const pose = new SubPose();
      pose.move(-1, 0);
      pose.advance(50); // 정면에 들어선 직후
      expect(show(pose)).toBe('2/0');
      pose.move(1, 0);
      // 측면부터 다시 시작하지 않는다.
      expect(path(pose)).toEqual(['2/0', '3/0', '4/0']);
    });

    it('상하로 돌다가 되돌아가도 같다', () => {
      const pose = new SubPose();
      pose.move(0, -1);
      settle(pose);
      pose.move(0, 1);
      pose.advance(50);
      expect(show(pose)).toBe('2/-2');
      pose.move(0, -1);
      expect(path(pose)).toEqual(['2/-2', '3/-2', '4/-2']);
    });

    it('좌우로 돌다가 다른 방향으로 가면 돌던 몸을 마저 돌리며 그 방향으로 기운다', () => {
      const pose = new SubPose();
      pose.move(-1, 0);
      pose.advance(50); // 정면, 왼쪽으로 도는 중
      pose.move(-1, -1); // ↖
      expect(path(pose)).toEqual(['2/1', '1/1', '0/1']);
    });

    it('돌다가 위나 아래로 가면 몸이 더 가까운 쪽 측면으로 마무리한다', () => {
      const early = new SubPose();
      early.move(-1, 0); // 오른쪽 ¾, 아직 오른쪽이 가깝다
      early.move(0, -1);
      settle(early);
      expect(show(early)).toBe('4/-2');

      const late = new SubPose();
      late.move(-1, 0);
      late.advance(110); // 왼쪽 ¾
      expect(show(late)).toBe('1/0');
      late.move(0, -1);
      settle(late);
      expect(show(late)).toBe('0/2');

      const front = new SubPose();
      front.move(-1, 0);
      front.advance(50); // 정확히 정면이면 가던 쪽(왼쪽)으로
      front.move(0, 1);
      settle(front);
      expect(show(front)).toBe('0/-2');
    });

    it('기울다가 방향이 바뀌어도 지금 기울기에서 이어 간다', () => {
      const pose = new SubPose();
      pose.move(0, -1); // ↑ 로 가는 중, 지금은 -1
      pose.move(1, 1); // ↘
      expect(path(pose)).toEqual(['4/-1', '4/0', '4/1']);
    });
  });

  it('정지하면 진행 중인 전환만 마무리하고 마지막 자세를 유지한다', () => {
    const pose = new SubPose();
    pose.move(-1, -1);
    expect(pose.turning).toBe(true);
    pose.move(0, 0);
    pose.advance(150);
    expect(pose.turning).toBe(false);
    expect(show(pose)).toBe('0/1');
    pose.move(0, 0);
    pose.advance(500);
    expect(show(pose)).toBe('0/1');
  });

  it('시간이 흐르지 않으면 진행하지 않는다 (일시정지)', () => {
    const pose = new SubPose();
    pose.move(-1, 0);
    pose.advance(0);
    expect(show(pose)).toBe('3/0');
  });

  it('reset()은 다시 오른쪽을 보게 한다', () => {
    const pose = new SubPose();
    pose.move(-1, 1);
    pose.advance(70);
    pose.reset();
    expect(show(pose)).toBe('4/0');
    expect(pose.turning).toBe(false);
  });
});
