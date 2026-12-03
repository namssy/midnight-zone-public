import {
  createGame,
  type GameState,
  type InputRle,
  ITEM_CONFIG,
  isGameMode,
  RULESET_VERSIONS,
  step,
} from '@game/core';
import type { ReplayResponse } from '@game/server/api';
import Phaser from 'phaser';
import { api } from '../api.ts';
import { TICK_MS, TickClock } from '../logic/clock.ts';
import { formatSeconds } from '../logic/nickname.ts';
import { music } from '../music.ts';
import { GameView, hudEffectsOf } from '../render/GameView.ts';
import { playItemEventSound, sfx } from '../sfx.ts';
import { MODE_NAMES } from '../storage.ts';
import { clearPanel, h, hud, listen, panel, showPanel } from '../ui.ts';

const END_DELAY_MS = 1100;
const DYING_SPEED = 0.15;

/** 랭킹 기록을 core로 다시 돌려 보여 준다. 배속·되감기는 없다 (설계 7.1절). */
export class ReplayScene extends Phaser.Scene {
  private view!: GameView;
  private state!: GameState;
  private inputs: InputRle = [];
  private runIndex = 0;
  private runOffset = 0;
  private playing = false;
  private drift = 0;
  private lastFrameAt = 0;
  private visit = 0;
  private readonly clock = new TickClock();

  constructor() {
    super('replay');
  }

  preload(): void {
    GameView.preload(this);
  }

  create(data: { runId: number }): void {
    const visit = ++this.visit;
    this.view = new GameView(this);
    this.state = createGame(0);
    this.playing = false;
    this.lastFrameAt = performance.now();

    hud.show('리플레이', 'close');
    hud.set(formatSeconds(0), 0);
    hud.setItems(null);
    hud.onButton(this, () => this.scene.start('ranking'));
    listen(this, 'keydown', (event) => {
      if (event.code === 'Escape') this.scene.start('ranking');
    });
    this.events.once('shutdown', () => {
      this.visit++;
      hud.hide();
      clearPanel();
    });

    showPanel(panel('bare', h('p', { class: 'dim', role: 'status' }, '불러오는 중…')));
    api.replay(data.runId).then(
      (replay) => {
        if (visit === this.visit) this.loaded(replay);
      },
      () => {
        if (visit === this.visit) this.message('리플레이를 불러오지 못했습니다.');
      },
    );
  }

  private loaded(replay: ReplayResponse): void {
    if (!isGameMode(replay.mode) || replay.rulesetVersion !== RULESET_VERSIONS[replay.mode]) {
      this.message('이전 버전의 기록이라 재생할 수 없습니다.');
      return;
    }
    const mode = replay.mode === 'classic' ? '' : ` · ${MODE_NAMES[replay.mode]}`;
    hud.setLabel(`리플레이${mode} · ${replay.nickname ?? '이름 없음'}`);
    this.start(replay);
  }

  private start(replay: ReplayResponse): void {
    this.state = createGame(replay.seed, replay.mode);
    this.inputs = replay.inputs;
    this.runIndex = 0;
    this.runOffset = 0;
    this.drift = 0;
    this.clock.reset();
    this.playing = true;
    music.play('calm');
    clearPanel();
    this.replay = replay;
  }

  private replay: ReplayResponse | null = null;

  private message(text: string): void {
    showPanel(
      panel(
        '',
        h('p', {}, text),
        h('button', { type: 'button', onClick: () => this.scene.start('ranking') }, '랭킹으로'),
      ),
    );
  }

  override update(): void {
    const now = performance.now();
    const delta = now - this.lastFrameAt;
    this.lastFrameAt = now;
    this.view.updateEffects(delta);

    if (this.playing) {
      const ticks = this.clock.advance(delta);
      for (let i = 0; i < ticks && this.playing; i++) this.stepOnce();
      hud.set(formatSeconds(this.state.tick), this.state.bullets.length);
      hud.setItems(this.state.items, hudEffectsOf(this.state.items));
      if (this.playing) {
        if (this.state.mode === 'item') music.playForTick(this.state.tick, ITEM_CONFIG.easyTicks);
        else music.playForTick(this.state.tick);
      }
    } else if (this.state.dead) {
      this.drift += (delta / TICK_MS) * DYING_SPEED;
    }
    this.view.draw(this.state, { drift: this.drift, showPlayer: !this.state.dead });
  }

  private stepOnce(): void {
    const run = this.inputs[this.runIndex];
    if (run === undefined) {
      // 검증된 리플레이는 마지막 입력 틱에서 피격되므로 여기 올 일은 없다.
      this.finish();
      return;
    }
    const events = step(this.state, run[0]);
    if (++this.runOffset >= run[1]) {
      this.runIndex++;
      this.runOffset = 0;
    }
    for (const event of events) {
      if (event.type === 'hit') {
        sfx.hit();
        music.stop();
        this.view.explode(event.x, event.y);
        this.finish();
      } else if (event.type !== 'spawn') {
        playItemEventSound(event);
        this.view.itemEvent(event, this.state);
      }
    }
  }

  private finish(): void {
    this.playing = false;
    const replay = this.replay;
    this.time.delayedCall(END_DELAY_MS, () =>
      showPanel(
        panel(
          '',
          h('h2', {}, '리플레이 끝'),
          h('p', { class: 'big' }, `${formatSeconds(this.state.tick)}초`),
          h(
            'div',
            { class: 'row' },
            replay &&
              h(
                'button',
                { class: 'with-play', type: 'button', onClick: () => this.start(replay) },
                '다시 보기',
              ),
            h(
              'button',
              { class: 'primary', type: 'button', onClick: () => this.scene.start('ranking') },
              '랭킹으로',
            ),
          ),
        ),
      ),
    );
  }
}
