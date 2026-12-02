/**
 * core 상태를 그리기만 하는 층. 판정에는 관여하지 않는다.
 */
import { BULLET_FAST, CONFIG, type GameState } from '@game/core';
import type Phaser from 'phaser';
import backgroundUrl from '../../../../assets/sprites/bg.png';
import submarineUrl from '../../../../assets/sprites/sub.png';
import planktonUrl from '../../../../assets/sprites/plankton.png';
import urchinUrl from '../../../../assets/sprites/urchin.png';

/** 캔버스 해상도 배율. 논리 좌표(640×480)는 그대로 두고 카메라 줌으로 맞춘다. */
export const RENDER_SCALE = 2;

const SUBMARINE = 'deep-sea-submarine';
const BACKGROUND = 'deep-sea-background';
const PLANKTON = 'deep-sea-plankton';
const URCHIN = 'deep-sea-urchin';
const SUB_SIZE = 16;
// 두 프레임의 흰 조종석 픽셀 (11, 7)의 중심.
const COCKPIT_X = 11.5;
const COCKPIT_Y = 7.5;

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
  private readonly submarine?: Phaser.GameObjects.Sprite;
  private readonly plankton?: Phaser.GameObjects.Blitter;
  private readonly urchins?: Phaser.GameObjects.Blitter;
  private lastDrawnState?: GameState;
  private sparks: Spark[] = [];

  static preload(scene: Phaser.Scene): void {
    if (scene.textures.exists(SUBMARINE)) return;
    scene.load.image(BACKGROUND, backgroundUrl);
    scene.load.spritesheet(SUBMARINE, submarineUrl, { frameWidth: SUB_SIZE, frameHeight: SUB_SIZE });
    scene.load.spritesheet(PLANKTON, planktonUrl, { frameWidth: 8, frameHeight: 8 });
    scene.load.spritesheet(URCHIN, urchinUrl, { frameWidth: 12, frameHeight: 12 });
  }

  constructor(scene: Phaser.Scene) {
    setupStage(scene);
    this.graphics = scene.add.graphics().setDepth(1);
    if (scene.textures.exists(PLANKTON) && scene.textures.exists(URCHIN)) {
      this.plankton = scene.add.blitter(0, 0, PLANKTON);
      this.urchins = scene.add.blitter(0, 0, URCHIN);
    }
    if (scene.textures.exists(SUBMARINE)) {
      this.submarine = scene.add.sprite(0, 0, SUBMARINE, 0)
        .setOrigin(COCKPIT_X / SUB_SIZE, COCKPIT_Y / SUB_SIZE);
    }
  }

  /**
   * @param drift 피격 연출용. 총알을 이 틱 수만큼 더 나아간 위치에 그린다 (표시만, core 상태는 그대로).
   */
  draw(state: GameState, options: { drift?: number; showPlayer?: boolean } = {}): void {
    const { drift = 0, showPlayer = true } = options;
    const g = this.graphics;
    g.clear();
    this.plankton?.clear();
    this.urchins?.clear();

    for (const b of state.bullets) {
      const fast = b.kind === BULLET_FAST;
      const color = fast ? COLORS.fastBullet : COLORS.bullet;
      const x = b.x + b.vx * drift;
      const y = b.y + b.vy * drift;
      const blitter = fast ? this.urchins : this.plankton;
      if (blitter) {
        const halfSize = fast ? 6 : 4;
        blitter.create(x - halfSize, y - halfSize, Math.floor(state.tick / 10) % 2);
        continue;
      }
      g.fillStyle(color, 0.25);
      g.fillCircle(x, y, fast ? 5.5 : 4.5);
      g.fillStyle(color, 1);
      g.fillCircle(x, y, fast ? 3 : 2.5);
    }

    if (this.submarine) {
      const { x, y } = state.player;
      if (state !== this.lastDrawnState) {
        this.submarine.setRotation(0);
        this.lastDrawnState = state;
      } else {
        const dx = x - this.submarine.x;
        const dy = y - this.submarine.y;
        // 원본 스프라이트의 선수는 오른쪽을 향한다. 정지 중에는 각도를 유지한다.
        if (dx !== 0 || dy !== 0) this.submarine.setRotation(Math.atan2(dy, dx));
      }
      // 이동과 회전의 기준점은 모두 조종석이다.
      this.submarine.setVisible(showPlayer)
        .setPosition(x, y)
        .setFrame(Math.floor(state.tick / 6) % 2);
    } else if (showPlayer) {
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

/** 게임 화면이 없는 씬(타이틀, 랭킹)용: 카메라를 논리 좌표계에 맞추고 배경만 그린다. */
export function setupStage(scene: Phaser.Scene): void {
  scene.cameras.main.setZoom(RENDER_SCALE).centerOn(CONFIG.width / 2, CONFIG.height / 2);
  if (scene.textures.exists(BACKGROUND)) {
    scene.add.image(0, 0, BACKGROUND).setOrigin(0);
    return;
  }
  if (scene.textures.exists(BACKGROUND)) {
    scene.add.image(0, 0, BACKGROUND).setOrigin(0);
  } else {
    drawStarfield(scene);
  }
}

export function drawStarfield(scene: Phaser.Scene): void {
  const g = scene.add.graphics();
  for (let i = 0; i < 90; i++) {
    g.fillStyle(COLORS.star, 0.15 + Math.random() * 0.5);
    g.fillCircle(Math.random() * CONFIG.width, Math.random() * CONFIG.height, 0.4 + Math.random() * 0.8);
  }
}
