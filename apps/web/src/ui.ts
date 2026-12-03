/**
 * 화면 위에 얹는 DOM UI 도우미. 글자·버튼·입력란은 캔버스가 아니라 DOM으로 그린다
 * (선명한 한글, 닉네임 입력, 스크롤 목록).
 */
import type { ItemKind, ItemState } from '@game/core';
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

/** HUD의 효과 표시 하나: 아이콘과 그 아래의 남은 시간 막대. */
interface EffectChip {
  root: HTMLElement;
  bar: HTMLElement;
}
/** HUD에 보여 줄 시간제 효과 하나의 현재 값. */
export interface HudEffect {
  kind: ItemKind;
  /** 남은 비율 (0~1). 0이면 꺼져 있다. */
  ratio: number;
  /** 곧 끝난다. 깜빡인다. */
  ending: boolean;
}
const SHIELD_PIPS = 3;
let shieldChip: { root: HTMLElement; pips: HTMLElement[] } | null = null;
const effectChips = new Map<ItemKind, EffectChip>();

/**
 * 상태 표시등(hud_effects.png)의 열. 먹는 아이템(items.png)과 다른 그림을 쓴다:
 * HUD가 게임 화면 위에 얹히므로, 같은 그림이면 상태 표시를 먹을 수 있는 아이템으로 착각한다.
 * 소나 펄스와 해일은 먹는 순간 끝나서 표시할 상태가 없다 (지운 총알이 천천히 다시 차오르는 것은 표시하지 않는다).
 */
const STATUS_COLUMNS: Readonly<Partial<Record<ItemKind, number>>> = { 0: 0, 1: 1, 4: 2, 5: 3, 6: 4, 7: 5 };
const statusIcon = (kind: ItemKind): HTMLElement =>
  h('i', { class: 'status-icon', style: `--col: ${STATUS_COLUMNS[kind] ?? 0}` });

export const hud = {
  /**
   * 아이템전의 실드 개수와 발동 중인 효과를 보여 준다. items가 null이면 숨긴다 (클래식).
   * 매 프레임 불러도 되게, 요소는 처음 한 번만 만들고 값만 바꾼다.
   */
  setItems(items: ItemState | null, effects: readonly HudEffect[] = []): void {
    const root = document.getElementById('hud-effects')!;
    root.hidden = items === null;
    if (items === null) return;
    if (shieldChip === null || !root.contains(shieldChip.root)) {
      const pips = Array.from({ length: SHIELD_PIPS }, () => h('b', {}));
      shieldChip = {
        root: h('span', { class: 'fx shield' }, statusIcon(0), h('span', { class: 'pips' }, ...pips)),
        pips,
      };
      effectChips.clear();
      root.replaceChildren(shieldChip.root);
    }
    shieldChip.root.classList.toggle('empty', items.shields <= 0);
    for (const [i, pip] of shieldChip.pips.entries()) pip.classList.toggle('on', i < items.shields);
    for (const effect of effects) {
      let chip = effectChips.get(effect.kind);
      if (chip === undefined) {
        const bar = h('b', {});
        chip = {
          root: h('span', { class: 'fx' }, statusIcon(effect.kind), h('span', { class: 'bar' }, bar)),
          bar,
        };
        effectChips.set(effect.kind, chip);
        root.append(chip.root);
      }
      chip.root.hidden = effect.ratio <= 0;
      chip.root.classList.toggle('ending', effect.ending);
      chip.bar.style.transform = `scaleX(${effect.ratio})`;
    }
  },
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
