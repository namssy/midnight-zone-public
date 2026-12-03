/**
 * 화면 위에 얹는 DOM UI 도우미. 글자·버튼·입력란은 캔버스가 아니라 DOM으로 그린다
 * (선명한 한글, 닉네임 입력, 스크롤 목록).
 */
import type Phaser from 'phaser';

type Child = Node | string | null | undefined | false;

interface Props {
  class?: string;
  onClick?: (event: MouseEvent) => void;
  [attribute: string]: unknown;
}

/** 요소를 만든다. 문자열 자식은 항상 텍스트로 들어간다 (HTML로 해석하지 않는다). */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === false) continue;
    if (key === 'class') element.className = String(value);
    else if (key === 'onClick') element.addEventListener('click', value as EventListener);
    else if (value === true) element.setAttribute(key, '');
    else element.setAttribute(key, String(value));
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    element.append(child);
  }
  return element;
}

const uiRoot = (): HTMLElement => document.getElementById('ui')!;

/** UI 층의 내용을 주어진 요소로 바꾼다. */
export function showPanel(...children: Child[]): void {
  uiRoot().replaceChildren(...children.filter((c): c is Node | string => Boolean(c)));
}

export function clearPanel(): void {
  uiRoot().replaceChildren();
}

export function panel(variant: '' | 'cover' | 'bare', ...children: Child[]): HTMLDivElement {
  return h('div', { class: `panel ${variant}`.trim() }, ...children);
}

/** 글자를 입력 중이면 true. 단축키를 받지 않아야 하는 상태다. */
export function isTyping(): boolean {
  const active = document.activeElement;
  return active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement;
}

/** 씬이 살아 있는 동안만 window(또는 document) 이벤트를 듣는다. */
export function listen<K extends keyof WindowEventMap>(
  scene: Phaser.Scene,
  type: K,
  handler: (event: WindowEventMap[K]) => void,
): void;
export function listen<K extends keyof DocumentEventMap>(
  scene: Phaser.Scene,
  type: K,
  handler: (event: DocumentEventMap[K]) => void,
  target: Document,
): void;
export function listen(
  scene: Phaser.Scene,
  type: string,
  handler: (event: never) => void,
  target: Window | Document = window,
): void {
  target.addEventListener(type, handler as EventListener);
  scene.events.once('shutdown', () => target.removeEventListener(type, handler as EventListener));
}

/** HUD 오른쪽 버튼의 모양과 화면 낭독기용 이름. */
const HUD_BUTTONS = {
  pause: '일시정지',
  play: '계속하기',
  close: '리플레이 닫기',
} as const;
export type HudButton = keyof typeof HUD_BUTTONS;

export const hud = {
  /** @param button HUD 오른쪽 버튼의 종류. 누르면 onButton으로 등록한 동작을 한다. */
  show(label: string, button: HudButton): void {
    document.getElementById('hud')!.hidden = false;
    document.getElementById('hud-label')!.textContent = label;
    hud.setButton(button);
  },
  setButton(button: HudButton): void {
    const element = document.getElementById('hud-button')!;
    element.dataset.icon = button;
    element.setAttribute('aria-label', HUD_BUTTONS[button]);
  },
  hide(): void {
    document.getElementById('hud')!.hidden = true;
  },
  set(time: string, bullets: number): void {
    document.getElementById('hud-time')!.textContent = time;
    document.getElementById('hud-bullets')!.textContent = String(bullets);
  },
  setLabel(label: string): void {
    document.getElementById('hud-label')!.textContent = label;
  },
  onButton(scene: Phaser.Scene, handler: () => void): void {
    const button = document.getElementById('hud-button')!;
    const onClick = (): void => {
      // 버튼에 포커스가 남으면 Space/Enter가 버튼을 다시 누른다.
      button.blur();
      handler();
    };
    button.addEventListener('click', onClick);
    scene.events.once('shutdown', () => button.removeEventListener('click', onClick));
  },
};
