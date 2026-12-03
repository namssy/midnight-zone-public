/**
 * core 상태를 그리기만 하는 층. 판정에는 관여하지 않는다.
 */
import { BULLET_FAST, CONFIG, type GameState } from '@game/core';
import type Phaser from 'phaser';
import backgroundUrl from '../../../../assets/sprites/bg.png';
import bubbleUrl from '../../../../assets/sprites/bubble.png';
import burstUrl from '../../../../assets/sprites/burst.png';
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
// 피격 연출: 32×32, 6프레임을 한 번 재생한다.
const BURST = 'deep-sea-burst';
const BURST_FRAMES = 6;
const BURST_FRAME_MS = 70;
// 공기 방울 장식: 8×8, 크기가 다른 3종.
const BUBBLE = 'deep-sea-bubble';
const BUBBLE_KINDS = 3;

// 스프라이트를 못 불러왔을 때 도형으로 대신 그리는 색과 불티 색. README의 "색" 표를 따른다.
const COLORS = {
  star: 0x7fa3b8,
  player: 0xdff6ff,
  playerCore: 0xffffff,
  bullet: 0xb6ff5c,
  fastBullet: 0xff5a4d,
  spark: 0xffe27a,
};

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
}

/** 피격 지점에서 떠오르는 공기 방울. */
interface Bubble {
  x: number;
  y: number;
  /** 떠오르는 속도 (논리 픽셀/ms). */
  rise: number;
  /** 좌우 흔들림의 위상. */
  phase: number;
  kind: number;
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
  private readonly burst?: Phaser.GameObjects.Sprite;
  private burstAge = 0;
  private readonly bubbleLayer?: Phaser.GameObjects.Blitter;
  private bubbles: Bubble[] = [];

  static preload(scene: Phaser.Scene): void {
    if (scene.textures.exists(SUB_TURN)) return;
    scene.load.image(BACKGROUND, backgroundUrl);
    scene.load.spritesheet(SUB_TURN, turnUrl, { frameWidth: SUB_FRAME, frameHeight: SUB_FRAME });
    scene.load.spritesheet(SUB_DIRECTIONS, directionsUrl, { frameWidth: SUB_FRAME, frameHeight: SUB_FRAME });
    scene.load.spritesheet(PLANKTON, planktonUrl, { frameWidth: 8, frameHeight: 8 });
    scene.load.spritesheet(URCHIN, urchinUrl, { frameWidth: 12, frameHeight: 12 });
    scene.load.spritesheet(BURST, burstUrl, { frameWidth: 32, frameHeight: 32 });
    scene.load.spritesheet(BUBBLE, bubbleUrl, { frameWidth: 8, frameHeight: 8 });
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
    if (scene.textures.exists(BUBBLE)) this.bubbleLayer = scene.add.blitter(0, 0, BUBBLE).setDepth(2);
    if (scene.textures.exists(BURST)) {
      this.burst = scene.add.sprite(0, 0, BURST, 0).setOrigin(0.5).setDepth(3).setVisible(false);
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

    this.bubbleLayer?.clear();
    for (const b of this.bubbles) {
      const sway = Math.sin(b.phase + b.life / 260) * 3;
      this.bubbleLayer?.create(b.x + sway - 4, b.y - 4, b.kind).setAlpha(Math.min(1, b.life / 500) * 0.8);
    }
    if (this.burst?.visible) {
      const frame = Math.floor(this.burstAge / BURST_FRAME_MS);
      if (frame >= BURST_FRAMES) this.burst.setVisible(false);
      else this.burst.setFrame(frame);
    }
  }

  /** 피격 연출. 표시용이라 Math.random을 써도 판정이나 리플레이에는 영향이 없다. */
  explode(x: number, y: number): void {
    this.burstAge = 0;
    this.burst?.setPosition(x, y).setFrame(0).setVisible(true);
    for (let i = 0; i < 9; i++) {
      this.bubbles.push({
        x: x + (Math.random() - 0.5) * 20,
        y: y + (Math.random() - 0.5) * 12,
        rise: 0.015 + Math.random() * 0.03,
        phase: Math.random() * Math.PI * 2,
        kind: Math.floor(Math.random() * BUBBLE_KINDS),
        // 불티보다 조금 늦게 나타나 오래 남는다.
        life: 900 + Math.random() * 900,
      });
    }
    for (let i = 0; i < 24; i++) {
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
    this.burstAge += deltaMs;
    for (const b of this.bubbles) {
      b.y -= b.rise * deltaMs;
      b.life -= deltaMs;
    }
    this.bubbles = this.bubbles.filter((b) => b.life > 0);
  }
}

/**
 * 카메라를 논리 좌표계에 맞추고 배경을 그린다.
 * @param options.bubbles 떠오르는 공기 방울 장식. 게임 화면이 없는 씬(타이틀, 랭킹)에서만 켠다.
 *   플레이 중에는 작은 탄과 헷갈리지 않게 그리지 않는다.
 */
export function setupStage(scene: Phaser.Scene, options: { bubbles?: boolean } = {}): void {
  scene.cameras.main.setZoom(RENDER_SCALE).centerOn(CONFIG.width / 2, CONFIG.height / 2);
  if (scene.textures.exists(BACKGROUND)) scene.add.image(0, 0, BACKGROUND).setOrigin(0);
  else drawStarfield(scene);
  if (options.bubbles && scene.textures.exists(BUBBLE)) addAmbientBubbles(scene);
}

function addAmbientBubbles(scene: Phaser.Scene): void {
  const bubbles = Array.from({ length: 14 }, () => ({
    sprite: scene.add
      .image(
        Math.random() * CONFIG.width,
        Math.random() * CONFIG.height,
        BUBBLE,
        Math.floor(Math.random() * BUBBLE_KINDS),
      )
      .setAlpha(0.2 + Math.random() * 0.25),
    rise: 0.008 + Math.random() * 0.018,
    phase: Math.random() * Math.PI * 2,
  }));
  // 움직임을 줄이도록 설정한 사용자에게는 멈춘 그림으로 둔다.
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const update = (time: number, delta: number): void => {
    for (const b of bubbles) {
      b.sprite.y -= b.rise * delta;
      b.sprite.x += Math.sin(b.phase + time / 900) * 0.01 * delta;
      if (b.sprite.y < -8) b.sprite.setPosition(Math.random() * CONFIG.width, CONFIG.height + 8);
    }
  };
  scene.events.on('update', update);
  scene.events.once('shutdown', () => scene.events.off('update', update));
}

export function drawStarfield(scene: Phaser.Scene): void {
  const g = scene.add.graphics();
  for (let i = 0; i < 90; i++) {
    g.fillStyle(COLORS.star, 0.15 + Math.random() * 0.5);
    g.fillCircle(Math.random() * CONFIG.width, Math.random() * CONFIG.height, 0.4 + Math.random() * 0.8);
  }
}
