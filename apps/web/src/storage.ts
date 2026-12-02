const NICKNAME_KEY = 'nickname';

/** localStorage는 사생활 보호 모드 등에서 막힐 수 있다. 막히면 저장 없이 동작한다. */
export function loadNickname(): string | null {
  try {
    return localStorage.getItem(NICKNAME_KEY);
  } catch {
    return null;
  }
}

export function saveNickname(nickname: string): void {
  try {
    localStorage.setItem(NICKNAME_KEY, nickname);
  } catch {
    // 저장하지 못해도 이번 판의 닉네임 등록은 이미 끝났다.
  }
}
