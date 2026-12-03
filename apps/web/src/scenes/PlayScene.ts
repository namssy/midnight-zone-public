import {
  CONFIG,
  createGame,
  type GameEvent,
  type GameState,
  InputRecorder,
  RULESET_VERSION,
  step,
} from '@game/core';
import type { SessionResponse } from '@game/server/api';
import Phaser from 'phaser';
import { api } from '../api.ts';
import { readInput } from '../controls.ts';
import { TICK_MS, TickClock } from '../logic/clock.ts';
import { formatSeconds } from '../logic/nickname.ts';
import { PauseBudget } from '../logic/pause.ts';
import { music, musicToggleButton } from '../music.ts';
import { GameView } from '../render/GameView.ts';
import { sfx } from '../sfx.ts';
import { loadNickname } from '../storage.ts';
import { Submission } from '../submission.ts';
import { clearPanel, h, hud, listen, panel, showPanel } from '../ui.ts';

/** "준비" 연출 시간. 세션 응답이 늦으면 SESSION_WAIT_MS까지 기다린다 (설계 7.7절). */
const READY_MS = 1200;
const SESSION_WAIT_MS = 2000;
/** 피격 연출 시간과, 그 동안 총알이 흘러가는 속도 배율 (표시용 슬로모션). */
const DYING_MS = 1100;
const DYING_SPEED = 0.15;

type Phase = 'ready' | 'blocked' | 'playing' | 'paused' | 'countdown' | 'dying' | 'over';

export interface GameOverData {
  ticks: number;
  submission: Submission;
}

export class PlayScene extends Phaser.Scene {
  private view!: GameView;
  private state!: GameState;
  private phase: Phase = 'ready';
  private readonly clock = new TickClock();
  private recorder = new InputRecorder();
  private budget = new PauseBudget();
  /** undefined: 응답 대기 중, null: 서버에 연결할 수 없음(오프라인 판). */
  private session: SessionResponse | null | undefined;
  private lastFrameAt = 0;
  private phaseStartedAt = 0;
  private drift = 0;
  private attempt = 0;
  private pauseInfo: { time: HTMLElement; note: HTMLElement } | null = null;
  private countdownText: HTMLElement | null = null;

  constructor() {
    super('play');
  }

  preload(): void {
    GameView.preload(this);
  }

  create(): void {
    // 씬 객체는 재시작해도 재사용된다. 모든 상태를 여기서 다시 만든다.
    const now = performance.now();
    const attempt = ++this.attempt;
    this.view = new GameView(this);
    this.state = createGame(0);
    this.phase = 'ready';
    this.recorder = new InputRecorder();
    this.budget = new PauseBudget();
    this.clock.reset();
    this.session = undefined;
    this.lastFrameAt = now;
    this.phaseStartedAt = now;
    this.drift = 0;
    this.pauseInfo = null;
    this.countdownText = null;

    // 세션은 매 판을 시작할 때 새로 요청한다. 발급 시각이 경과 시간 검사의 기준이다 (설계 8.2절).
    api.createSession(SESSION_WAIT_MS).then(
      (session) => {
        if (attempt === this.attempt) this.session = session;
      },
      () => {
        if (attempt === this.attempt) this.session = null;
      },
    );

    // 잔잔한 곡으로 시작한다. 타이틀에서 넘어왔으면 끊지 않고 이어진다.
    music.play('calm');
    hud.show('', 'pause');
    hud.set(formatSeconds(0), 0);
    hud.onButton(this, () => this.togglePause());
    showPanel(panel('bare', h('div', { class: 'big', role: 'status' }, '준비')));

    listen(this, 'keydown', (event) => {
      if (event.repeat) return;
      if (event.code === 'Escape' || event.code === 'KeyP') this.togglePause();
      else if (this.phase === 'paused' && (event.code === 'Enter' || event.code === 'Space')) this.resume();
    });
    // 탭이 숨겨지거나 포커스를 잃으면 자동 일시정지 (설계 7.6절).
    listen(this, 'blur', () => this.pause());
    listen(this, 'visibilitychange', () => document.hidden && this.pause(), document);

    this.events.once('shutdown', () => {
      this.attempt++;
      hud.hide();
      clearPanel();
    });
  }

  override update(): void {
    const now = performance.now();
    const delta = now - this.lastFrameAt;
    this.lastFrameAt = now;
    // 일시정지와 재개 카운트다운 동안에는 연출 시간도 멈춘다.
    if (this.phase !== 'paused' && this.phase !== 'countdown') this.view.updateEffects(delta);

    switch (this.phase) {
      case 'ready':
        if (this.session !== undefined && now - this.phaseStartedAt >= READY_MS) this.begin();
        break;
      case 'playing':
        this.advance(this.clock.advance(delta), now);
        break;
      case 'paused':
        this.updatePauseInfo(now);
        break;
      case 'countdown': {
        const left = CONFIG.pause.resumeCountdownMs - (now - this.phaseStartedAt);
        if (left <= 0) {
          this.budget.end(now);
          this.clock.reset();
          this.phase = 'playing';
          music.setGamePaused(false);
          clearPanel();
        } else if (this.countdownText) {
          this.countdownText.textContent = String(Math.ceil(left / 1000));
        }
        break;
      }
      case 'dying':
        this.drift += (delta / TICK_MS) * DYING_SPEED;
        if (now - this.phaseStartedAt >= DYING_MS) this.phase = 'over';
        break;
      default:
        break;
    }

    const alive = this.phase !== 'dying' && this.phase !== 'over';
    this.view.draw(this.state, { drift: this.drift, showPlayer: alive });
  }

  private begin(): void {
    const session = this.session;
    if (session && session.rulesetVersion !== RULESET_VERSION) {
      // 배포 직후 캐시된 옛 클라이언트다. 그대로 플레이하면 정상 기록이 검증에서 탈락한다 (설계 6.6절).
      this.phase = 'blocked';
      showPanel(
        panel(
          '',
          h('h2', {}, '새 버전이 있습니다'),
          h('p', {}, '게임이 업데이트되었습니다. 새로고침한 뒤 플레이해 주세요.'),
          h('button', { class: 'primary', type: 'button', onClick: () => location.reload() }, '새로고침'),
        ),
      );
      return;
    }
    // 서버에 연결할 수 없으면 시드를 로컬에서 만들어 플레이는 가능하게 한다 (설계 7.7절).
    const seed = session ? session.seed : crypto.getRandomValues(new Int32Array(1))[0]!;
    this.state = createGame(seed);
    this.clock.reset();
    this.phase = 'playing';
    if (!session) hud.setLabel('오프라인 · 기록 제출 불가');
    clearPanel();
    sfx.start();
  }

  private advance(ticks: number, now: number): void {
    for (let i = 0; i < ticks; i++) {
      const input = readInput();
      this.recorder.push(input);
      const events = step(this.state, input);
      this.handleEvents(events, now);
      if (this.state.dead) break;
    }
    hud.set(formatSeconds(this.state.tick), this.state.bullets.length);
    // 판이 어려워지면 빠른 곡으로 넘어간다.
    if (!this.state.dead) music.playForTick(this.state.tick);
  }

  /** core가 돌려준 사건 목록으로 효과음과 연출을 낸다 (상태를 비교해 추측하지 않는다). */
  private handleEvents(events: GameEvent[], now: number): void {
    let fastSpawned = false;
    for (const event of events) {
      if (event.type === 'spawn') {
        if (event.kind === 1) fastSpawned = true;
      } else {
        this.onHit(event.x, event.y, now);
      }
    }
    if (fastSpawned) sfx.fastWarning();
  }

  private onHit(x: number, y: number, now: number): void {
    this.phase = 'dying';
    this.phaseStartedAt = now;
    sfx.hit();
    music.stop();
    this.view.explode(x, y);

    // 피격 즉시 제출한다. 닉네임 입력이나 연출이 끝나기를 기다리지 않는다 (설계 8.2절).
    const session = this.session;
    const nickname = loadNickname();
    const submission = new Submission(
      !session
        ? 'offline'
        : this.budget.exceeded(now)
          ? 'pause-exceeded'
          : {
              sessionId: session.sessionId,
              inputs: this.recorder.runs,
              claimedTicks: this.state.tick,
              ...(nickname === null ? {} : { nickname }),
            },
    );
    const data: GameOverData = { ticks: this.state.tick, submission };
    this.time.delayedCall(DYING_MS, () => this.scene.launch('gameover', data));
  }

  private togglePause(): void {
    if (this.phase === 'paused') this.resume();
    else this.pause();
  }

  private pause(): void {
    if (this.phase !== 'playing' && this.phase !== 'countdown') return;
    const now = performance.now();
    this.budget.begin(now);
    this.phase = 'paused';
    music.setGamePaused(true);
    this.countdownText = null;
    hud.setButton('play');

    const time = h('p', { class: 'big' });
    const note = h('p', {});
    this.pauseInfo = { time, note };
    this.updatePauseInfo(now);
    // 'cover': 멈춘 화면을 보며 피할 길을 계획하지 못하게 게임 화면을 가린다.
    showPanel(
      panel(
        'cover',
        h('h2', {}, '일시정지'),
        h('p', { class: 'dim' }, '남은 일시정지 시간'),
        time,
        note,
        h(
          'div',
          { class: 'row' },
          h(
            'button',
            { class: 'primary with-play', type: 'button', onClick: () => this.resume() },
            '계속하기',
          ),
          h('button', { type: 'button', onClick: () => this.scene.start('title') }, '그만두기'),
          musicToggleButton(this),
        ),
      ),
    );
  }

  private updatePauseInfo(now: number): void {
    if (!this.pauseInfo) return;
    const { time, note } = this.pauseInfo;
    const seconds = Math.ceil(this.budget.remainingMs(now) / 1000);
    time.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    if (!this.session) {
      note.className = 'dim';
      note.textContent = '오프라인 판이라 기록은 제출되지 않습니다.';
    } else if (this.budget.exceeded(now)) {
      note.className = 'warn';
      note.textContent = '일시정지 허용량을 넘었습니다. 계속할 수 있지만 이 판은 기록되지 않습니다.';
    } else {
      note.className = 'dim';
      note.textContent = `남은 횟수 ${this.budget.remainingCount()}회 · 시간이나 횟수를 넘기면 이 판은 기록되지 않습니다.`;
    }
  }

  /** 재개: 카운트다운(화면은 보임) 뒤에 진행한다. 카운트다운 시간도 일시정지 시간에 들어간다. */
  private resume(): void {
    if (this.phase !== 'paused') return;
    this.phase = 'countdown';
    this.phaseStartedAt = performance.now();
    this.pauseInfo = null;
    hud.setButton('pause');
    this.countdownText = h(
      'div',
      { class: 'huge', 'aria-hidden': 'true' },
      String(Math.ceil(CONFIG.pause.resumeCountdownMs / 1000)),
    );
    showPanel(panel('bare', this.countdownText));
  }
}
