/**
 * core 상태를 그리기만 하는 층. 판정에는 관여하지 않는다.
 * 지금 모양은 임시이며, 시각 디자인이 정해지면 이 파일만 바꾸면 된다.
 */
import { BULLET_FAST, CONFIG, type GameState } from '@game/core';
import type Phaser from 'phaser';

/** 캔버스 해상도 배율. 논리 좌표(640×480)는 그대로 두고 카메라 줌으로 맞춘다. */
export const RENDER_SCALE = 2;

const COLORS = {
  star: 0x8d95b8,
  player: 0x6fe3ff,
  playerCore: 0xffffff,
  bullet: 0xfff1c9,
  fastBullet: 0xff7a59,
  spark: 0xffd27a,
};

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
}

export class GameView {
  private readonly graphics: Phaser.GameObjects.Graphics;
  private sparks: Spark[] = [];

  constructor(scene: Phaser.Scene) {
    scene.cameras.main.setZoom(RENDER_SCALE).centerOn(CONFIG.width / 2, CONFIG.height / 2);
    drawStarfield(scene);
    this.graphics = scene.add.graphics();
  }

  /**
   * @param drift 피격 연출용. 총알을 이 틱 수만큼 더 나아간 위치에 그린다 (표시만, core 상태는 그대로).
   */
  draw(state: GameState, options: { drift?: number; showPlayer?: boolean } = {}): void {
    const { drift = 0, showPlayer = true } = options;
    const g = this.graphics;
    g.clear();

    for (const b of state.bullets) {
      const fast = b.kind === BULLET_FAST;
      const color = fast ? COLORS.fastBullet : COLORS.bullet;
      const x = b.x + b.vx * drift;
      const y = b.y + b.vy * drift;
      g.fillStyle(color, 0.25);
      g.fillCircle(x, y, fast ? 5.5 : 4.5);
      g.fillStyle(color, 1);
      g.fillCircle(x, y, fast ? 3 : 2.5);
    }

    if (showPlayer) {
      const { x, y } = state.player;
      g.fillStyle(COLORS.player, 0.35);
      g.fillCircle(x, y, 8);
      g.fillStyle(COLORS.player, 1);
      g.fillTriangle(x, y - 8, x - 6, y + 6, x + 6, y + 6);
      // 실제 피격 판정 크기.
      g.fillStyle(COLORS.playerCore, 1);
      g.fillCircle(x, y, CONFIG.player.hitRadius);
    }

    for (const s of this.sparks) {
      g.fillStyle(COLORS.spark, Math.min(1, s.life / 400));
      g.fillCircle(s.x, s.y, 1.5 + s.life / 300);
    }
  }

  explode(x: number, y: number): void {
    for (let i = 0; i < 36; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.02 + Math.random() * 0.16;
      this.sparks.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 400 + Math.random() * 500,
      });
    }
  }

  updateEffects(deltaMs: number): void {
    for (const s of this.sparks) {
      s.x += s.vx * deltaMs;
      s.y += s.vy * deltaMs;
      s.life -= deltaMs;
    }
    this.sparks = this.sparks.filter((s) => s.life > 0);
  }
}

export function drawStarfield(scene: Phaser.Scene): void {
  const g = scene.add.graphics();
  for (let i = 0; i < 90; i++) {
    g.fillStyle(COLORS.star, 0.15 + Math.random() * 0.5);
    g.fillCircle(Math.random() * CONFIG.width, Math.random() * CONFIG.height, 0.4 + Math.random() * 0.8);
  }
}
