/** ZzFX로 코드 생성하는 효과음 3종 (설계 7.5절). 배경음은 없다. */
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
};
