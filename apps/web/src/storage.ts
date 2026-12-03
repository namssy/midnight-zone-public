import { type GameMode, isGameMode } from '@game/core';

const NICKNAME_KEY = 'nickname';
const MODE_KEY = 'mode';

/** localStorage는 사생활 보호 모드 등에서 막힐 수 있다. 막히면 저장 없이 동작한다. */
export function loadNickname(): string | null {
  try {
    return localStorage.getItem(NICKNAME_KEY);
  } catch {
    return null;
  }
}

export function clearNickname(): void {
  try {
    localStorage.removeItem(NICKNAME_KEY);
  } catch {
    // 지우지 못해도 다음 제출에서 서버가 다시 거른다.
  }
}

export function saveNickname(nickname: string): void {
  try {
    localStorage.setItem(NICKNAME_KEY, nickname);
  } catch {
    // 저장하지 못해도 이번 판의 닉네임 등록은 이미 끝났다.
  }
}

/** 지금 고른 게임 모드. 저장이 막혀 있어도 이 탭 안에서는 유지된다. */
let currentMode: GameMode | null = null;

/** 마지막에 고른 모드. 처음이면 클래식이다. */
export function loadMode(): GameMode {
  if (currentMode === null) {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(MODE_KEY);
    } catch {
      // 읽지 못하면 클래식으로 시작한다.
    }
    currentMode = isGameMode(stored) ? stored : 'classic';
  }
  return currentMode;
}

export function saveMode(mode: GameMode): void {
  currentMode = mode;
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    // 저장하지 못해도 이 탭에서는 고른 모드로 플레이한다.
  }
}

export const MODE_NAMES: Readonly<Record<GameMode, string>> = { classic: '클래식', item: '아이템전' };
