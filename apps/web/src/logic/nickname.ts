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

export function formatSeconds(ticks: number): string {
  return (ticks / 60).toFixed(2);
}
