import { isNicknameBanned } from '@game/core';

/** 서버(apps/server/src/app.ts)의 닉네임 규칙과 같아야 한다. */
const NICKNAME_PATTERN = /^[\p{L}\p{N}_\- ]+$/u;
export const NICKNAME_MIN = 2;
export const NICKNAME_MAX = 12;

/** 정리한 닉네임을 돌려주고, 규칙에 맞지 않으면 null. */
export function normalizeNickname(raw: string): string | null {
  const value = raw.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (value.length < NICKNAME_MIN || value.length > NICKNAME_MAX) return null;
  return NICKNAME_PATTERN.test(value) ? value : null;
}

export const NICKNAME_FORMAT_MESSAGE = '닉네임은 2~12자의 글자, 숫자, 공백, _, - 만 쓸 수 있습니다.';
export const NICKNAME_BANNED_MESSAGE = '쓸 수 없는 말이 들어 있습니다. 다른 닉네임을 정해 주세요.';

/**
 * 입력한 닉네임을 검사한다. 금칙어는 서버가 최종으로 거르지만, 입력하는 자리에서 바로 알려 준다.
 * @returns 쓸 수 있으면 정리한 닉네임, 아니면 보여 줄 안내문.
 */
export function checkNickname(raw: string): { nickname: string } | { error: string } {
  const nickname = normalizeNickname(raw);
  if (nickname === null) return { error: NICKNAME_FORMAT_MESSAGE };
  if (isNicknameBanned(nickname)) return { error: NICKNAME_BANNED_MESSAGE };
  return { nickname };
}

export function formatSeconds(ticks: number): string {
  return (ticks / 60).toFixed(2);
}
