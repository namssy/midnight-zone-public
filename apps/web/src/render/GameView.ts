/**
 * core 상태를 그리기만 하는 층. 판정에는 관여하지 않는다.
 */
import { BULLET_FAST, CONFIG, type GameState } from '@game/core';
import type Phaser from 'phaser';
import backgroundUrl from '../../../../assets/sprites/bg.png';
import planktonUrl from '../../../../assets/sprites/plankton.png';
import directionsUrl from '../../../../assets/sprites/sub_directions.png';
import turnUrl from '../../../../assets/sprites/sub_turn.png';
import urchinUrl from '../../../../assets/sprites/urchin.png';
import { SubPose } from '../logic/subPose.ts';

/** 캔버스 해상도 배율. 논리 좌표(640×480)는 그대로 두고 카메라 줌으로 맞춘다. */
export const RENDER_SCALE = 2;

// 잠수정 시트 두 장 (설계 7.3절). 프레임은 25×25, 흰 조종석 점이 가운데 픽셀 (12, 12)에 있어
// 원점 (0.5, 0.5)가 그대로 피격 중심이다.
const SUB_TURN = 'deep-sea-submarine-turn';
const SUB_DIRECTIONS = 'deep-sea-submarine-directions';
const SUB_FRAME = 25;
const TURN_COLUMNS = 5;
const DIRECTION_COLUMNS = 8;
const BACKGROUND = 'deep-sea-background';
const PLANKTON = 'deep-sea-plankton';
const URCHIN = 'deep-sea-urchin';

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
  private readonly pose = new SubPose();
  private sparks: Spark[] = [];

  static preload(scene: Phaser.Scene): void {
    if (scene.textures.exists(SUB_TURN)) return;
    scene.load.image(BACKGROUND, backgroundUrl);
    scene.load.spritesheet(SUB_TURN, turnUrl, { frameWidth: SUB_FRAME, frameHeight: SUB_FRAME });
    scene.load.spritesheet(SUB_DIRECTIONS, directionsUrl, { frameWidth: SUB_FRAME, frameHeight: SUB_FRAME });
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
    if (scene.textures.exists(SUB_TURN) && scene.textures.exists(SUB_DIRECTIONS)) {
      this.submarine = scene.add.sprite(0, 0, SUB_DIRECTIONS, 0).setOrigin(0.5);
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
        // 새 판은 오른쪽을 본다.
        this.pose.reset();
        this.lastDrawnState = state;
      } else {
        // 입력이 아니라 실제로 움직인 양으로 판단한다 (벽에 막히면 돌지 않는다).
        this.pose.move(x - this.submarine.x, y - this.submarine.y);
      }
      const { sheet, column } = this.pose.frame();
      // 프로펠러 프레임(행)은 회전과 독립적으로 틱에 맞춰 돈다.
      const row = Math.floor(state.tick / 6) % 2;
      const columns = sheet === 'turn' ? TURN_COLUMNS : DIRECTION_COLUMNS;
      this.submarine
        .setVisible(showPlayer)
        .setPosition(x, y)
        .setTexture(sheet === 'turn' ? SUB_TURN : SUB_DIRECTIONS, row * columns + column);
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

  /** 연출 시간을 진행한다. 일시정지 중에는 부르지 않는다 (회전 연출도 함께 멈춘다). */
  updateEffects(deltaMs: number): void {
    this.pose.advance(deltaMs);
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
