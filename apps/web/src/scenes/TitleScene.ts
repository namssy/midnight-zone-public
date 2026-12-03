import Phaser from 'phaser';
import { isTouchDevice } from '../controls.ts';
import { NICKNAME_MAX, normalizeNickname } from '../logic/nickname.ts';
import { music, musicToggleButton } from '../music.ts';
import { GameView, setupStage } from '../render/GameView.ts';
import { loadNickname, saveNickname } from '../storage.ts';
import { clearPanel, h, isTyping, listen, panel, showPanel } from '../ui.ts';

export class TitleScene extends Phaser.Scene {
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
      if (isTyping() || event.target instanceof HTMLButtonElement || event.repeat) return;
      if (event.code === 'Enter' || event.code === 'Space') this.scene.start('play');
    });
  }

  private render(editingNickname: boolean): void {
    const nickname = loadNickname();
    showPanel(
      panel(
        '',
        h('h1', {}, 'MIDNIGHT ZONE'),
        h('p', { class: 'accent' }, '심연'),
        h('p', { class: 'dim' }, '사방에서 몰려오는 심해 생물을 피해 오래 버티세요.'),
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
