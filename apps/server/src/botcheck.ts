/**
 * 자동 입력(봇)으로 보이는 기록을 가려낸다. 리플레이 검증을 통과한 기록에만 쓴다.
 *
 * 잡는 모양: 입력이 일정한 주기(k틱)마다만 바뀌고, 그 주기로 쉴 새 없이 바뀐다.
 * 예) 3틱(20Hz)마다 방향을 정하는 루프는 입력 구간 길이가 모두 3의 배수가 되고, 초당 10번 넘게 방향을 바꾼다.
 *
 * 주기성만으로는 판단하지 않는다. 화면이 30fps나 20fps로 도는 기기(저전력 모드 등)에서는
 * 한 프레임에 2~3틱씩 진행되어 사람의 입력도 모두 2나 3의 배수가 된다. 그래서 방향 전환 빈도를 함께 본다.
 *
 * 규칙 안에서 잘하는 봇을 모두 막을 수는 없다. 타이밍에 무작위를 섞으면 빠져나간다.
 * 걸린 기록은 거부하지 않고 숨긴 채 저장해 운영자가 확인한다 (오탐이어도 기록을 잃지 않게).
 */
import { type InputRle, TICK_RATE } from '@game/core';

export const BOT_CHECK = {
  /** 이보다 구간이 적으면 판단하지 않는다 (처음과 마지막 구간은 세지 않는다). */
  minSegments: 60,
  /** 살펴볼 주기의 범위 (틱). 1은 주기가 없는 것과 같다. */
  minPeriod: 2,
  maxPeriod: 10,
  /** 구간 길이 중 이 비율 이상이 한 주기의 배수면 주기적이다. 사람 기록은 우연히 맞아도 0.6 안팎이다. */
  periodicRatio: 0.95,
  /** 초당 입력 변경 횟수가 이 이상이면 빠르다. 사람 기록의 최고는 8회 정도였다. */
  minChangesPerSecond: 9,
} as const;

export type BotFlag = `periodic-${number}`;

/** 봇으로 보이면 이유를, 아니면 null을 돌려준다. */
export function detectBot(inputs: InputRle): BotFlag | null {
  // 첫 구간(출발 전 대기)과 마지막 구간(피격으로 끊김)은 주기와 무관하게 길이가 정해진다.
  const lengths = inputs.slice(1, -1).map((run) => run[1]);
  if (lengths.length < BOT_CHECK.minSegments) return null;

  const ticks = lengths.reduce((sum, length) => sum + length, 0);
  const changesPerSecond = lengths.length / (ticks / TICK_RATE);
  if (changesPerSecond < BOT_CHECK.minChangesPerSecond) return null;

  for (let period = BOT_CHECK.maxPeriod; period >= BOT_CHECK.minPeriod; period--) {
    const multiples = lengths.filter((length) => length % period === 0).length;
    if (multiples / lengths.length >= BOT_CHECK.periodicRatio) return `periodic-${period}`;
  }
  return null;
}
