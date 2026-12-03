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

/** 보류 경고의 확인 버튼을 켜기까지 기다리는 초. */
const HELD_CONFIRM_DELAY_S = 3;

/** 플레이 씬 위에 겹쳐 띄운다. 멈춘 마지막 화면이 뒤에 보인다. */
export class GameOverScene extends Phaser.Scene {
  private result!: GameOverData;
  /** 보류 경고 팝업: 아직 안 띄웠음, 떠 있음, 닫았음. 한 판에 한 번만 띄운다. */
  private heldNotice: 'pending' | 'open' | 'closed' = 'pending';
  /** 보류 경고의 확인 버튼이 켜지기까지 남은 초. */
  private heldLeft = 0;
  private heldConfirm: HTMLButtonElement | null = null;
  private heldLayer: HTMLElement | null = null;

  constructor() {
    super('gameover');
  }

  create(data: GameOverData): void {
    this.result = data;
    this.heldNotice = 'pending';
    this.heldLeft = 0;
    this.heldConfirm = null;
    this.heldLayer = null;
    data.submission.onChange(() => this.render());
    this.events.once('shutdown', () => {
      data.submission.onChange(null);
      clearPanel();
    });
    this.render();

    // 키 하나로 즉시 재시작. 닉네임 입력란에 포커스가 있는 동안은 받지 않는다 (설계 7.1절).
    listen(this, 'keydown', (event) => {
      if (isTyping() || event.repeat) return;
      // 팝업이 떠 있으면 키는 팝업을 닫는 데만 쓴다. 경고를 못 읽고 다음 판으로 넘어가지 않게.
      if (this.heldNotice === 'open') {
        if (event.code === 'Space' || event.code === 'Enter' || event.code === 'Escape') {
          event.preventDefault();
          this.closeHeldNotice();
        }
        return;
      }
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
    const state = this.result.submission.state;
    if (this.heldNotice === 'pending' && state.status === 'done' && state.run.held) this.openHeldNotice();

    const main = panel(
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
    );
    // 팝업이 떠 있는 동안 뒤의 게임오버 화면은 누를 수도, 포커스를 옮길 수도 없게 한다.
    main.inert = this.heldNotice === 'open';
    showPanel(main);
  }

  /**
   * 자동 입력 경고 팝업을 띄운다. 한 판에 한 번만 부른다.
   * 게임 영역(4:3)은 휴대폰 세로 화면에서 너무 낮아 경고가 다 들어가지 않는다. 화면 전체를 덮는 층으로 body에 붙인다.
   */
  private openHeldNotice(): void {
    this.heldNotice = 'open';
    const confirm = h('button', { class: 'danger', type: 'button', onClick: () => this.closeHeldNotice() });
    const dialog = h(
      'div',
      {
        class: 'panel alarm',
        role: 'alertdialog',
        'aria-modal': 'true',
        'aria-labelledby': 'held-title',
        'aria-describedby': 'held-body',
      },
      h('i', { class: 'skull', 'aria-hidden': 'true' }),
      h('h2', { id: 'held-title' }, '경고 · 자동 입력 감지'),
      h(
        'p',
        { id: 'held-body' },
        '이 판에서 자동 입력 프로그램(봇, 매크로)의 패턴이 감지되었습니다. 기록은 랭킹에서 제외되었고 운영자가 리플레이를 검토합니다.',
      ),
      h(
        'p',
        { class: 'verdict' },
        '부정 플레이로 확인되면 기록은 삭제되고, 그 닉네임의 모든 기록이 랭킹에서 제외됩니다.',
      ),
      h('p', { class: 'dim' }, '직접 플레이했다면 검토가 끝난 뒤 랭킹에 올라갑니다.'),
      h('div', { class: 'row' }, confirm),
    );
    const layer = h('div', { class: 'modal' }, dialog);
    document.body.append(layer);
    this.heldLayer = layer;
    this.heldConfirm = confirm;
    this.events.once('shutdown', () => this.removeHeldLayer());

    // 경고를 읽기 전에 넘기지 못하게, 확인 버튼은 몇 초 뒤에 켠다.
    // 꺼져 있는 동안에는 팝업 자체에 포커스를 둔다 (화면 낭독기가 경고부터 읽게).
    this.heldLeft = HELD_CONFIRM_DELAY_S;
    this.updateConfirm();
    dialog.setAttribute('tabindex', '-1');
    dialog.focus();
    this.time.addEvent({
      delay: 1000,
      repeat: HELD_CONFIRM_DELAY_S - 1,
      callback: () => {
        this.heldLeft--;
        this.updateConfirm();
        if (this.heldLeft === 0) this.heldConfirm?.focus();
      },
    });
  }

  private updateConfirm(): void {
    const confirm = this.heldConfirm;
    if (confirm === null) return;
    const label = '확인했습니다';
    confirm.disabled = this.heldLeft > 0;
    confirm.textContent = this.heldLeft > 0 ? `${label} (${this.heldLeft})` : label;
  }

  private closeHeldNotice(): void {
    if (this.heldNotice !== 'open' || this.heldLeft > 0) return;
    this.heldNotice = 'closed';
    this.removeHeldLayer();
    this.render();
  }

  private removeHeldLayer(): void {
    this.heldLayer?.remove();
    this.heldLayer = null;
    this.heldConfirm = null;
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
        if (state.run.held) {
          return h(
            'div',
            {},
            h(
              'p',
              { class: 'warn', role: 'status' },
              '보류된 기록입니다. 운영자가 확인할 때까지 랭킹에 나오지 않습니다.',
            ),
            state.nickname === null
              ? this.nicknameForm(
                  '닉네임을 등록해 두면 확인이 끝난 뒤 랭킹에 올라갑니다.',
                  state.nicknameRejected === true,
                )
              : h('p', {}, h('span', { class: 'accent' }, state.nickname), ' · 확인 대기 중'),
          );
        }
        if (state.nickname !== null) {
          return h(
            'p',
            { role: 'status' },
            h('span', { class: 'accent' }, state.nickname),
            ` · 현재 ${state.run.rank}위`,
          );
        }
        return this.nicknameForm(
          `현재 ${state.run.rank}위 기록입니다. 닉네임을 등록하면 랭킹에 올라갑니다.`,
          state.nicknameRejected === true,
        );
    }
  }

  /** @param rejected 저장해 둔 닉네임이 금칙어에 걸려, 닉네임 없이 저장된 기록이다. */
  private nicknameForm(message: string, rejected = false): HTMLElement {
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
      h('p', {}, message),
      form,
      error,
    );
  }
}
