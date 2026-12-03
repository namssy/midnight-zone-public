/** ZzFX로 코드 생성하는 효과음 (설계 7.5절, 아이템전은 docs/design-item-mode.md 8절). */
import { type GameEvent, ITEM_SHIELD, ITEM_SONAR, ITEM_TSUNAMI } from '@game/core';
import { ZZFX, zzfx } from 'zzfx';

ZZFX.volume = 0.25;

/** 브라우저는 사용자 입력 전에는 소리를 막는다. 첫 입력 때 풀어 준다. */
export function unlockAudioOnFirstGesture(): void {
  const unlock = (): void => {
    void ZZFX.audioContext.resume();
  };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
}

function play(...parameters: (number | undefined)[]): void {
  if (ZZFX.audioContext.state !== 'running') return;
  zzfx(...parameters);
}

export const sfx = {
  start: (): void => play(1, 0, 440, 0.02, 0.08, 0.2, 0, 1.5, 0, 0, 220, 0.06, 0, 0, 0, 0, 0, 0.7, 0.03),
  fastWarning: (): void => play(0.6, 0, 1250, 0, 0.02, 0.06, 1, 1.8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.6, 0.01),
  hit: (): void => play(1.4, 0, 90, 0.01, 0.12, 0.5, 4, 2.2, 0, 0, 0, 0, 0, 1.2, 0, 0.6, 0.1, 0.5, 0.05),
  /** 아이템이 나타났다: 작은 방울 소리. */
  itemSpawn: (): void =>
    play(0.35, 0, 880, 0.01, 0.02, 0.08, 0, 1.2, 0, 0, 440, 0.03, 0, 0, 0, 0, 0, 0.6, 0.01),
  /** 아이템을 먹었다: 올라가는 두 음. */
  pickup: (): void => play(0.9, 0, 660, 0.01, 0.05, 0.14, 0, 1.6, 0, 0, 330, 0.05, 0, 0, 0, 0, 0, 0.8, 0.02),
  /** 실드를 충전했다: 맑고 긴 음. */
  shieldUp: (): void => play(0.9, 0, 520, 0.02, 0.1, 0.22, 0, 1.3, 0, 0, 260, 0.07, 0, 0, 0, 0, 0, 0.8, 0.03),
  /** 주변 총알을 지웠다 (소나, 해일): 아래로 퍼지는 음. */
  clear: (): void => play(1, 0, 300, 0.01, 0.1, 0.35, 0, 1.8, -4, 0, 0, 0, 0, 0.3, 0, 0, 0.1, 0.7, 0.04),
  /** 실드가 피격을 막았다: 방울이 터지는 소리. 피격음과 달라야 한다 (끝나지 않았다는 뜻). */
  shieldBreak: (): void =>
    play(1.1, 0, 420, 0, 0.03, 0.2, 2, 1.4, -12, 0, 0, 0, 0, 0.8, 0, 0.2, 0, 0.6, 0.03),
  /** 효과가 곧 끝난다: 짧은 경고 두 번은 부르는 쪽이 간격을 둔다. */
  effectEnding: (): void => play(0.5, 0, 700, 0, 0.02, 0.05, 1, 1.4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.6, 0.01),
};

/** 아이템전 사건의 효과음. 본편과 리플레이가 함께 쓴다. */
export function playItemEventSound(event: GameEvent): void {
  if (event.type === 'item-spawn') sfx.itemSpawn();
  else if (event.type === 'shield-break') sfx.shieldBreak();
  else if (event.type === 'item-pickup') {
    if (event.kind === ITEM_SHIELD) sfx.shieldUp();
    else if (event.kind === ITEM_SONAR || event.kind === ITEM_TSUNAMI) sfx.clear();
    else sfx.pickup();
  }
}
