import { GAME_MODES, type GameMode } from '@game/core';
import Phaser from 'phaser';
import { isTouchDevice } from '../controls.ts';
import { ITEM_INFO } from '../logic/items.ts';
import { NICKNAME_MAX, normalizeNickname } from '../logic/nickname.ts';
import { music, musicToggleButton } from '../music.ts';
import { GameView, setupStage } from '../render/GameView.ts';
import { loadMode, loadNickname, MODE_NAMES, saveMode, saveNickname } from '../storage.ts';
import { clearPanel, h, isTyping, listen, panel, showPanel } from '../ui.ts';

const MODE_HINTS: Readonly<Record<GameMode, string>> = {
  classic: '사방에서 몰려오는 심해 생물을 피해 오래 버티세요.',
  item: '아이템은 닿으면 바로 발동합니다. 랭킹은 따로 겨룹니다.',
};
export class TitleScene extends Phaser.Scene {
  private editingNickname = false;

  constructor() {
    super('title');
  }

  preload(): void {
    GameView.preload(this);
  }

  create(): void {
    setupStage(this, { bubbles: true });
    this.events.once('shutdown', clearPanel);
    music.play('calm');
    this.render(false);

    listen(this, 'keydown', (event) => {
      if (isTyping() || event.repeat) return;
      // 좌우 방향키로 모드를 바꾼다. 버튼에 포커스가 있어도 받는다.
      if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') {
        const index = GAME_MODES.indexOf(loadMode()) + (event.code === 'ArrowRight' ? 1 : -1);
        this.selectMode(GAME_MODES[(index + GAME_MODES.length) % GAME_MODES.length]!);
        return;
      }
      if (event.target instanceof HTMLButtonElement) return;
      if (event.code === 'Enter' || event.code === 'Space') this.scene.start('play');
    });
  }

  private selectMode(mode: GameMode): void {
    if (mode === loadMode()) return;
    saveMode(mode);
    this.render(this.editingNickname);
  }

  private render(editingNickname: boolean): void {
    this.editingNickname = editingNickname;
    const nickname = loadNickname();
    const mode = loadMode();
    showPanel(
      panel(
        '',
        h('h1', {}, 'MIDNIGHT ZONE'),
        h('p', { class: 'accent wide-only' }, '심연'),
        h(
          'div',
          { class: 'modes', role: 'group', 'aria-label': '게임 모드' },
          ...GAME_MODES.map((m) =>
            h(
              'button',
              { type: 'button', 'aria-pressed': String(m === mode), onClick: () => this.selectMode(m) },
              MODE_NAMES[m],
            ),
          ),
        ),
        h('p', { class: 'dim wide-only' }, MODE_HINTS[mode]),
        mode === 'item' &&
          h(
            'ul',
            { class: 'item-guide' },
            ...ITEM_INFO.map(({ name, effect }, kind) =>
              h('li', {}, h('i', { class: 'item-icon', style: `--item: ${kind}` }), h('b', {}, name), effect),
            ),
          ),
        h(
          'div',
          { class: 'row' },
          h('button', { class: 'primary', type: 'button', onClick: () => this.scene.start('play') }, '시작'),
          h('button', { type: 'button', onClick: () => this.scene.start('ranking') }, '랭킹'),
          musicToggleButton(this),
        ),
        editingNickname ? this.nicknameEditor(nickname) : this.nicknameLine(nickname),
        h(
          'p',
          { class: 'dim' },
          isTouchDevice()
            ? '조이스틱으로 이동 · 오른쪽 위 버튼으로 일시정지'
            : '이동: 방향키 / WASD · 일시정지: Esc · 시작: Enter · 음악: M',
        ),
      ),
    );
  }

  private nicknameLine(nickname: string | null): HTMLElement {
    if (nickname === null) return h('p', { class: 'dim' }, '닉네임은 첫 기록을 올릴 때 정합니다.');
    return h(
      'p',
      {},
      '닉네임: ',
      h('span', { class: 'accent' }, nickname),
      ' ',
      h('button', { class: 'link', type: 'button', onClick: () => this.render(true) }, '변경'),
    );
  }

  private nicknameEditor(current: string | null): HTMLElement {
    const input = h('input', {
      type: 'text',
      maxlength: NICKNAME_MAX,
      value: current ?? '',
      'aria-label': '닉네임',
      autocomplete: 'nickname',
    });
    const error = h('p', { class: 'warn', role: 'alert' });
    const form = h(
      'form',
      { class: 'row' },
      input,
      h('button', { class: 'primary', type: 'submit' }, '저장'),
      h('button', { type: 'button', onClick: () => this.render(false) }, '취소'),
    );
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const nickname = normalizeNickname(input.value);
      if (nickname === null) {
        error.textContent = '닉네임은 2~12자의 글자, 숫자, 공백, _, - 만 쓸 수 있습니다.';
        return;
      }
      // 이미 올린 기록의 닉네임은 바뀌지 않는다. 다음 판부터 새 닉네임으로 올라간다.
      saveNickname(nickname);
      this.render(false);
    });
    queueMicrotask(() => input.focus());
    return h('div', {}, form, error);
  }
}
