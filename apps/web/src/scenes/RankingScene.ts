import { GAME_MODES, type GameMode } from '@game/core';
import type { RankingEntry } from '@game/server/api';
import Phaser from 'phaser';
import { api } from '../api.ts';
import { formatSeconds } from '../logic/nickname.ts';
import { music } from '../music.ts';
import { GameView, setupStage } from '../render/GameView.ts';
import { loadMode, loadNickname, MODE_NAMES, saveMode } from '../storage.ts';
import { clearPanel, h, listen, panel, showPanel } from '../ui.ts';

export class RankingScene extends Phaser.Scene {
  private visit = 0;
  /** 보고 있는 탭. 마지막에 고른(방금 플레이한) 모드로 연다. */
  private mode: GameMode = 'classic';

  constructor() {
    super('ranking');
  }

  preload(): void {
    GameView.preload(this);
  }

  create(): void {
    setupStage(this, { bubbles: true });
    this.events.once('shutdown', () => {
      this.visit++;
      clearPanel();
    });
    listen(this, 'keydown', (event) => {
      if (event.code === 'Escape') this.scene.start('title');
      else if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') {
        const index = GAME_MODES.indexOf(this.mode) + (event.code === 'ArrowRight' ? 1 : -1);
        this.selectMode(GAME_MODES[(index + GAME_MODES.length) % GAME_MODES.length]!);
      }
    });
    music.play('calm');
    this.mode = loadMode();
    this.fetchRankings();
  }

  /** 탭을 바꾼다. 고른 모드는 기억해서, 여기서 타이틀로 돌아가 시작하면 그 모드로 플레이한다. */
  private selectMode(mode: GameMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    saveMode(mode);
    this.fetchRankings();
  }

  private fetchRankings(): void {
    const visit = ++this.visit;
    this.render(h('p', { class: 'dim', role: 'status' }, '불러오는 중…'));
    api.rankings(this.mode).then(
      ({ entries }) => {
        if (visit === this.visit) this.render(this.list(entries));
      },
      () => {
        if (visit !== this.visit) return;
        this.render(
          h(
            'p',
            { class: 'warn', role: 'alert' },
            '랭킹을 불러오지 못했습니다. ',
            h('button', { class: 'link', type: 'button', onClick: () => this.fetchRankings() }, '재시도'),
          ),
        );
      },
    );
  }

  private render(body: HTMLElement): void {
    showPanel(
      panel(
        '',
        h('h2', {}, '랭킹'),
        h(
          'div',
          { class: 'modes', role: 'tablist', 'aria-label': '게임 모드' },
          ...GAME_MODES.map((mode) =>
            h(
              'button',
              {
                type: 'button',
                role: 'tab',
                'aria-selected': String(mode === this.mode),
                onClick: () => this.selectMode(mode),
              },
              MODE_NAMES[mode],
            ),
          ),
        ),
        body,
        h('button', { type: 'button', onClick: () => this.scene.start('title') }, '돌아가기'),
      ),
    );
  }

  private list(entries: RankingEntry[]): HTMLElement {
    if (entries.length === 0) return h('p', { class: 'dim' }, '아직 기록이 없습니다.');
    const mine = loadNickname();
    return h(
      'ol',
      { class: 'ranking' },
      ...entries.map((entry) =>
        h(
          'li',
          {},
          h(
            'button',
            {
              type: 'button',
              'aria-label': `${entry.rank}위 ${entry.nickname} ${formatSeconds(entry.ticks)}초, 리플레이 보기`,
              onClick: () => this.scene.start('replay', { runId: entry.runId }),
            },
            h('span', { class: 'rank' }, String(entry.rank)),
            h('span', { class: entry.nickname === mine ? 'name mine' : 'name' }, entry.nickname),
            h('span', {}, `${formatSeconds(entry.ticks)}초`),
          ),
        ),
      ),
    );
  }
}
