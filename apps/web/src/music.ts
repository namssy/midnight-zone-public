/**
 * 배경음악 (설계 7.5절). 곡 파일과 라이선스는 assets/music/README.md 참조.
 *
 * - 잔잔한 곡(calm)으로 시작해서, 판이 어려워지면 빠른 곡(intense)으로 넘어간다.
 * - 브라우저는 사용자 입력 전에 소리를 막는다. 막히면 첫 터치나 키 입력 때 다시 시도한다.
 * - 곡이 반복용으로 만들어진 파일이 아니라서, 끝에서 줄였다가 처음에서 다시 키워 이음매를 가린다.
 * - 음소거 설정은 브라우저에 저장한다. 효과음에는 영향을 주지 않는다.
 */
import { TICK_RATE } from '@game/core';
import calmUrl from '../../../assets/music/deep_dive_quest.m4a';
import intenseUrl from '../../../assets/music/pixel_survival.m4a';

/** calm: 타이틀, 랭킹, 판의 앞부분. intense: 판이 어려워진 뒤. */
export type Track = 'calm' | 'intense';

/**
 * 이 틱부터 빠른 곡으로 넘어간다 (60초: 화면 위 목표 탄 수가 24 → 72로 늘어난 시점).
 * 표시용 수치라 core 규칙과 무관하다. 바꿔도 리플레이와 규칙 버전에 영향이 없다.
 */
export const INTENSE_FROM_TICK = 60 * TICK_RATE;
const CROSSFADE_MS = 1500;

const URLS: Record<Track, string> = { calm: calmUrl, intense: intenseUrl };
const VOLUME = 0.45;
/** 반복 이음매에서 줄이고 키우는 시간 (초). */
const LOOP_FADE_S = 1.5;
const MUTED_KEY = 'musicMuted';

const elements: Partial<Record<Track, HTMLAudioElement>> = {};
let wanted: Track | null = null;
let muted = loadMuted();
let gamePaused = false;
/** 줄이며 멈추는 중인 곡과 그 타이머. */
const fading = new Map<HTMLAudioElement, number>();
const listeners = new Set<() => void>();

function loadMuted(): boolean {
  try {
    return localStorage.getItem(MUTED_KEY) === '1';
  } catch {
    return false;
  }
}

function element(track: Track): HTMLAudioElement {
  let audio = elements[track];
  if (!audio) {
    // 곡은 처음 필요할 때 받기 시작한다 (두 곡 합쳐 약 4MB).
    audio = new Audio(URLS[track]);
    audio.preload = 'auto';
    audio.volume = VOLUME;
    const created = audio;
    created.addEventListener('timeupdate', () => {
      const left = created.duration - created.currentTime;
      if (Number.isFinite(left) && left < LOOP_FADE_S)
        created.volume = VOLUME * Math.max(0, left / LOOP_FADE_S);
      else if (created.currentTime < LOOP_FADE_S && !fading.has(created)) {
        created.volume = VOLUME * Math.min(1, 0.2 + created.currentTime / LOOP_FADE_S);
      }
    });
    created.addEventListener('ended', () => {
      created.currentTime = 0;
      if (wanted === track) sync();
    });
    elements[track] = audio;
  }
  return audio;
}

function audible(): boolean {
  return wanted !== null && !muted && !gamePaused && !document.hidden;
}

/** 지금 상태에 맞게 실제 재생을 맞춘다. */
function sync(): void {
  const on = audible();
  for (const [track, audio] of Object.entries(elements) as [Track, HTMLAudioElement][]) {
    // 줄이며 멈추는 중인 곡은 그 타이머가 끝에서 멈춘다. 다만 소리를 내면 안 되는 상태면 바로 끊는다.
    if (fading.has(audio)) {
      if (!on) finishFade(audio);
    } else if (track !== wanted || !on) {
      audio.pause();
    }
  }
  if (!on || wanted === null) return;
  const audio = element(wanted);
  if (audio.paused) {
    // 사용자 입력 전이면 거부된다. 첫 입력 때 다시 맞춘다 (init의 리스너).
    audio.play().catch(() => undefined);
  }
}

function finishFade(audio: HTMLAudioElement): void {
  window.clearInterval(fading.get(audio));
  fading.delete(audio);
  audio.pause();
  audio.volume = VOLUME;
}

/** 서서히 줄이고 멈춘다. iOS는 volume을 바꿀 수 없어 줄어들지 않고 ms 뒤에 바로 멈춘다. */
function fadeOut(audio: HTMLAudioElement, ms: number): void {
  if (fading.has(audio) || audio.paused) return;
  const from = audio.volume;
  const startedAt = performance.now();
  fading.set(
    audio,
    window.setInterval(() => {
      const t = (performance.now() - startedAt) / ms;
      if (t >= 1) finishFade(audio);
      else audio.volume = from * (1 - t);
    }, 40),
  );
}

export const music = {
  /** 앱을 시작할 때 한 번 부른다. */
  init(): void {
    const retry = (): void => sync();
    window.addEventListener('pointerdown', retry);
    window.addEventListener('keydown', retry);
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('keydown', (event) => {
      if (event.code !== 'KeyM' || event.repeat || event.target instanceof HTMLInputElement) return;
      music.setMuted(!muted);
    });
  },

  /**
   * 이 곡을 튼다. 이미 같은 곡이 나오고 있으면 그대로 둔다.
   * 다른 곡이 나오고 있었으면 그 곡은 줄이며 멈추고, 새 곡은 처음부터 키우며 시작한다.
   */
  play(track: Track): void {
    gamePaused = false;
    const previous = wanted;
    wanted = track;
    const audio = element(track);
    if (fading.has(audio)) {
      // 줄이던 곡을 다시 틀라는 요청이면 줄이기를 취소하고 이어서 튼다.
      window.clearInterval(fading.get(audio));
      fading.delete(audio);
      audio.volume = VOLUME;
    } else if (previous !== track) {
      audio.currentTime = 0;
      if (previous !== null) fadeOut(element(previous), CROSSFADE_MS);
    }
    sync();
  },

  /** 판의 진행(틱)에 맞는 곡을 튼다. 본편과 리플레이가 틱마다 불러도 된다. */
  playForTick(tick: number, intenseFromTick: number = INTENSE_FROM_TICK): void {
    const track: Track = tick >= intenseFromTick ? 'intense' : 'calm';
    if (wanted !== track) music.play(track);
  },

  /** 서서히 줄이고 멈춘다 (피격 연출 등). */
  stop(fadeMs = 600): void {
    const track = wanted;
    wanted = null;
    if (track !== null) fadeOut(element(track), fadeMs);
  },

  /** 게임 일시정지 동안 음악도 멈춘다. */
  setGamePaused(paused: boolean): void {
    gamePaused = paused;
    sync();
  },

  get muted(): boolean {
    return muted;
  },

  setMuted(value: boolean): void {
    muted = value;
    try {
      localStorage.setItem(MUTED_KEY, value ? '1' : '0');
    } catch {
      // 저장하지 못해도 이번 접속 동안은 적용된다.
    }
    sync();
    for (const listener of listeners) listener();
  },

  /** 음소거 상태가 바뀔 때 부른다. 해제 함수를 돌려준다. */
  onMutedChange(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

/** 음악 켬/끔 버튼. 상태가 바뀌면 글자가 따라 바뀐다. */
export function musicToggleButton(scene: {
  events: { once(event: string, fn: () => void): unknown };
}): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  const label = (): void => {
    button.textContent = music.muted ? '음악 꺼짐' : '음악 켜짐';
    button.setAttribute('aria-pressed', String(!music.muted));
  };
  label();
  button.addEventListener('click', () => {
    music.setMuted(!music.muted);
    // 버튼에 포커스가 남으면 Space/Enter가 버튼을 다시 누른다.
    button.blur();
  });
  scene.events.once('shutdown', music.onMutedChange(label));
  return button;
}
