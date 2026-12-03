import Phaser from 'phaser';
import { ApiRequestError } from '../api.ts';
import { checkNickname, formatSeconds, NICKNAME_BANNED_MESSAGE, NICKNAME_MAX } from '../logic/nickname.ts';
import { MODE_NAMES } from '../storage.ts';
import { clearPanel, h, isTyping, listen, panel, showPanel } from '../ui.ts';
import type { GameOverData } from './PlayScene.ts';

const REJECT_MESSAGES: Record<string, string> = {
  'too-slow': '플레이 시간이 허용 범위를 넘어 기록되지 않았습니다.',
  'too-fast': '플레이 시간이 맞지 않아 기록되지 않았습니다.',
  'session-expired': '세션이 만료되어 기록되지 않았습니다.',
  'version-mismatch': '게임이 업데이트되었습니다. 새로고침해 주세요.',
};

/** 플레이 씬 위에 겹쳐 띄운다. 멈춘 마지막 화면이 뒤에 보인다. */
export class GameOverScene extends Phaser.Scene {
  private result!: GameOverData;

  constructor() {
    super('gameover');
  }

  create(data: GameOverData): void {
    this.result = data;
    data.submission.onChange(() => this.render());
    this.events.once('shutdown', () => {
      data.submission.onChange(null);
      clearPanel();
    });
    this.render();

    // 키 하나로 즉시 재시작. 닉네임 입력란에 포커스가 있는 동안은 받지 않는다 (설계 7.1절).
    listen(this, 'keydown', (event) => {
      if (isTyping() || event.repeat) return;
      if (event.code === 'Space' || event.code === 'Enter' || event.code === 'KeyR') this.restart();
    });
  }

  private restart(): void {
    this.scene.start('play');
  }

  private leaveTo(key: 'title' | 'ranking'): void {
    this.scene.stop('play');
    this.scene.start(key);
  }

  private render(): void {
    showPanel(
      panel(
        '',
        h('h2', {}, '게임 오버'),
        this.result.mode !== 'classic' && h('p', { class: 'accent' }, MODE_NAMES[this.result.mode]),
        h('p', { class: 'big' }, `${formatSeconds(this.result.ticks)}초`),
        this.status(),
        h(
          'div',
          { class: 'row' },
          h('button', { class: 'primary', type: 'button', onClick: () => this.restart() }, '다시 하기'),
          h('button', { type: 'button', onClick: () => this.leaveTo('ranking') }, '랭킹'),
          h('button', { type: 'button', onClick: () => this.leaveTo('title') }, '타이틀'),
        ),
        h('p', { class: 'dim keys' }, 'Space / Enter: 다시 하기'),
      ),
    );
  }

  private status(): HTMLElement {
    const { submission } = this.result;
    const state = submission.state;
    switch (state.status) {
      case 'unsubmittable':
        return h(
          'p',
          { class: 'dim' },
          state.reason === 'offline'
            ? '서버에 연결할 수 없어 이 판은 기록되지 않았습니다.'
            : '일시정지 허용량을 넘어 이 판은 기록되지 않았습니다.',
        );
      case 'pending':
        return h('p', { class: 'dim', role: 'status' }, '기록 제출 중…');
      case 'failed':
        if (state.retryable) {
          return h(
            'p',
            { class: 'warn', role: 'alert' },
            '기록을 제출하지 못했습니다. ',
            h('button', { class: 'link', type: 'button', onClick: () => submission.retry() }, '재시도'),
          );
        }
        return h(
          'p',
          { class: 'warn', role: 'alert' },
          REJECT_MESSAGES[state.code] ?? `기록이 거부되었습니다 (${state.code}).`,
        );
      case 'done':
        if (state.nickname !== null) {
          return h(
            'p',
            { role: 'status' },
            h('span', { class: 'accent' }, state.nickname),
            ` · 현재 ${state.run.rank}위`,
          );
        }
        return this.nicknameForm(state.run.rank, state.nicknameRejected === true);
    }
  }

  /** @param rejected 저장해 둔 닉네임이 금칙어에 걸려, 닉네임 없이 저장된 기록이다. */
  private nicknameForm(rank: number, rejected: boolean): HTMLElement {
    const { submission } = this.result;
    const input = h('input', {
      type: 'text',
      maxlength: NICKNAME_MAX,
      placeholder: '닉네임 (2~12자)',
      'aria-label': '닉네임',
      autocomplete: 'nickname',
    });
    const button = h('button', { class: 'primary', type: 'submit' }, '등록');
    const error = h('p', { class: 'warn', role: 'alert' });
    const form = h('form', { class: 'row' }, input, button);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const checked = checkNickname(input.value);
      if ('error' in checked) {
        error.textContent = checked.error;
        return;
      }
      const { nickname } = checked;
      button.disabled = true;
      error.textContent = '';
      // 성공하면 submission 상태가 바뀌어 화면이 다시 그려진다.
      submission.attachNickname(nickname).catch((reason: unknown) => {
        button.disabled = false;
        const code = reason instanceof ApiRequestError ? reason.code : 'network';
        error.textContent =
          code === 'network' || code === 'rate-limited'
            ? '닉네임을 등록하지 못했습니다. 잠시 뒤 다시 시도해 주세요.'
            : code === 'nickname-rejected'
              ? NICKNAME_BANNED_MESSAGE
              : `닉네임을 등록할 수 없습니다 (${code}).`;
      });
    });
    return h(
      'div',
      {},
      rejected && h('p', { class: 'warn' }, '쓰던 닉네임은 더 이상 쓸 수 없습니다. 새 닉네임을 정해 주세요.'),
      h('p', {}, `현재 ${rank}위 기록입니다. 닉네임을 등록하면 랭킹에 올라갑니다.`),
      form,
      error,
    );
  }
}
