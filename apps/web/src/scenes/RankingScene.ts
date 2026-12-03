import type { RankingEntry } from '@game/server/api';
import Phaser from 'phaser';
import { api } from '../api.ts';
import { formatSeconds } from '../logic/nickname.ts';
import { music } from '../music.ts';
import { GameView, setupStage } from '../render/GameView.ts';
import { loadNickname } from '../storage.ts';
import { clearPanel, h, listen, panel, showPanel } from '../ui.ts';

export class RankingScene extends Phaser.Scene {
  private visit = 0;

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
    });
    music.play('calm');
    this.fetchRankings();
  }

  private fetchRankings(): void {
    const visit = ++this.visit;
    this.render(h('p', { class: 'dim', role: 'status' }, '불러오는 중…'));
    api.rankings().then(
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
