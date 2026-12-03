/**
 * core 상태를 그리기만 하는 층. 판정에는 관여하지 않는다.
 */
import {
  BULLET_FAST,
  CONFIG,
  type GameEvent,
  type GameState,
  ITEM_BOOST,
  ITEM_CONFIG,
  ITEM_DECOY,
  ITEM_INK,
  ITEM_KIND_COUNT,
  ITEM_SHIELD,
  ITEM_SHRINK,
  ITEM_SLOW,
  ITEM_SONAR,
  ITEM_TSUNAMI,
  type ItemKind,
  type ItemState,
  TICK_RATE,
} from '@game/core';
import type Phaser from 'phaser';
import backgroundUrl from '../../../../assets/sprites/bg.png';
import bubbleUrl from '../../../../assets/sprites/bubble.png';
import burstUrl from '../../../../assets/sprites/burst.png';
import decoyUrl from '../../../../assets/sprites/decoy.png';
import itemPickupUrl from '../../../../assets/sprites/item_pickup.png';
import itemsUrl from '../../../../assets/sprites/items.png';
import planktonUrl from '../../../../assets/sprites/plankton.png';
import shieldAuraUrl from '../../../../assets/sprites/shield_aura.png';
import posesUrl from '../../../../assets/sprites/sub_poses.png';
import urchinUrl from '../../../../assets/sprites/urchin.png';
import { SubPose } from '../logic/subPose.ts';

/** 캔버스 해상도 배율. 논리 좌표(640×480)는 그대로 두고 카메라 줌으로 맞춘다. */
export const RENDER_SCALE = 2;

// 잠수정 자세 시트 (설계 7.3절, tools/gen_sub_poses.py). 프레임은 25×25, 흰 조종석 점이 가운데 픽셀 (12, 12)에 있어
// 원점 (0.5, 0.5)가 그대로 피격 중심이다. 열은 몸을 돌린 정도 5단계, 행은 기울기 5단계 × 프로펠러 2프레임이다.
const SUB_POSES = 'deep-sea-submarine-poses';
const SUB_FRAME = 25;
const POSE_COLUMNS = 5;
const POSE_TILT_OFFSET = 2;
const PROPELLER_FRAMES = 2;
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

// 아이템전 (docs/design-item-mode.md 8절).
// 아이템: 16×16, 8열(종류) × 2행(프레임). 보호막: 32×32, 2열(프레임) × 3행(실드 개수). 미끼 표식: 16×16, 2프레임.
const ITEMS = 'deep-sea-items';
const SHIELD_AURA = 'deep-sea-shield-aura';
const DECOY = 'deep-sea-decoy';
// 획득 연출: 32×32, 6프레임을 먹은 자리에서 한 번 재생한다.
const ITEM_PICKUP = 'deep-sea-item-pickup';
const ITEM_PICKUP_FRAMES = 6;
const ITEM_PICKUP_FRAME_MS = 60;
/** 아이템과 효과가 끝나기 전에 깜빡이는 시간 (틱). */
export const ENDING_TICKS = TICK_RATE;
const BLINK_TICKS = 6;
/** 한류 중에 화면 전체에 얇게 덮는 색과 그 농도. 곱하는 색조로는 초록 탄이 푸르게 보이지 않아 화면을 물들인다. */
const SLOW_TINT = 0x8fc8ff;
const SLOW_ALPHA = 0.13;
/** 소형화 중 잠수정의 크기. 피격 판정이 절반이 된 것을 보여 준다. */
const SHRINK_SCALE = 0.6;
/** 아이템의 주색. 순서는 ItemKind와 같다. 잠수정 아래의 남은 시간 막대와 획득 연출에 쓴다. */
export const ITEM_COLORS: readonly number[] = [
  0x5fe3f0, 0xc9d6dc, 0x4d9bee, 0xffc94d, 0xb4caff, 0xa573e2, 0xffa3d4, 0xf69d46,
];
/** 시간제 효과: 종류, 남은 틱을 읽는 법, 전체 틱. 막대는 이 순서로 쌓인다. */
export const TIMED_EFFECTS: readonly {
  kind: ItemKind;
  left: (items: ItemState) => number;
  total: number;
}[] = [
  { kind: ITEM_SHRINK, left: (items) => items.shrink, total: ITEM_CONFIG.shrink.ticks },
  { kind: ITEM_SLOW, left: (items) => items.slow, total: ITEM_CONFIG.slow.ticks },
  { kind: ITEM_INK, left: (items) => items.ink, total: ITEM_CONFIG.ink.ticks },
  { kind: ITEM_DECOY, left: (items) => items.decoy, total: ITEM_CONFIG.decoy.ticks },
  { kind: ITEM_BOOST, left: (items) => items.boost, total: ITEM_CONFIG.boost.ticks },
];
/** HUD와 경고음에 쓰는, 시간제 효과들의 현재 값. 아이템전이 아니면 빈 목록이다. */
export function hudEffectsOf(
  items: ItemState | null,
): { kind: ItemKind; left: number; ratio: number; ending: boolean }[] {
  if (items === null) return [];
  return TIMED_EFFECTS.map((effect) => {
    const left = effect.left(items);
    return { kind: effect.kind, left, ratio: left / effect.total, ending: left > 0 && left <= ENDING_TICKS };
  });
}

// 잠수정 아래의 남은 시간 막대.
const BAR_WIDTH = 16;
const BAR_HEIGHT = 2;
const BAR_GAP = 2;
const BAR_OFFSET_Y = 19;

/** 끝나기 직전이면 깜빡임의 꺼진 박자에 true. */
function blinkOff(left: number): boolean {
  return left <= ENDING_TICKS && Math.floor(left / BLINK_TICKS) % 2 === 0;
}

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

/** 퍼져 나가는 고리. 아이템 획득, 총알 제거, 실드 소모를 알린다. */
interface Ring {
  x: number;
  y: number;
  from: number;
  to: number;
  color: number;
  life: number;
  total: number;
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
  private rings: Ring[] = [];
  private readonly pickup?: Phaser.GameObjects.Sprite;
  private readonly decoy?: Phaser.GameObjects.Sprite;
  private readonly shieldAura?: Phaser.GameObjects.Sprite;
  private readonly pickupFx?: Phaser.GameObjects.Sprite;
  private pickupFxAge = 0;

  static preload(scene: Phaser.Scene): void {
    if (scene.textures.exists(SUB_POSES)) return;
    scene.load.image(BACKGROUND, backgroundUrl);
    scene.load.spritesheet(SUB_POSES, posesUrl, { frameWidth: SUB_FRAME, frameHeight: SUB_FRAME });
    scene.load.spritesheet(PLANKTON, planktonUrl, { frameWidth: 8, frameHeight: 8 });
    scene.load.spritesheet(URCHIN, urchinUrl, { frameWidth: 12, frameHeight: 12 });
    scene.load.spritesheet(BURST, burstUrl, { frameWidth: 32, frameHeight: 32 });
    scene.load.spritesheet(BUBBLE, bubbleUrl, { frameWidth: 8, frameHeight: 8 });
    scene.load.spritesheet(ITEMS, itemsUrl, { frameWidth: 16, frameHeight: 16 });
    scene.load.spritesheet(SHIELD_AURA, shieldAuraUrl, { frameWidth: 32, frameHeight: 32 });
    scene.load.spritesheet(DECOY, decoyUrl, { frameWidth: 16, frameHeight: 16 });
    scene.load.spritesheet(ITEM_PICKUP, itemPickupUrl, { frameWidth: 32, frameHeight: 32 });
  }

  constructor(scene: Phaser.Scene) {
    setupStage(scene);
    this.graphics = scene.add.graphics().setDepth(1);
    // 아이템과 미끼 표식은 총알 아래에 그린다. 총알이 가려지면 안 된다.
    if (scene.textures.exists(DECOY)) {
      this.decoy = scene.add.sprite(0, 0, DECOY, 0).setOrigin(0.5).setVisible(false);
    }
    if (scene.textures.exists(ITEMS)) {
      this.pickup = scene.add.sprite(0, 0, ITEMS, 0).setOrigin(0.5).setVisible(false);
    }
    if (scene.textures.exists(PLANKTON) && scene.textures.exists(URCHIN)) {
      this.plankton = scene.add.blitter(0, 0, PLANKTON);
      this.urchins = scene.add.blitter(0, 0, URCHIN);
    }
    if (scene.textures.exists(SUB_POSES)) {
      this.submarine = scene.add.sprite(0, 0, SUB_POSES, 0).setOrigin(0.5);
    }
    if (scene.textures.exists(SHIELD_AURA)) {
      this.shieldAura = scene.add.sprite(0, 0, SHIELD_AURA, 0).setOrigin(0.5).setVisible(false);
    }
    if (scene.textures.exists(ITEM_PICKUP)) {
      this.pickupFx = scene.add.sprite(0, 0, ITEM_PICKUP, 0).setOrigin(0.5).setDepth(2).setVisible(false);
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
    const items = state.items;
    // 한류: 화면이 차가운 색으로 물든다. 끝나기 직전에는 깜빡인다.
    if (items !== null && items.slow > 0 && !blinkOff(items.slow)) {
      g.fillStyle(SLOW_TINT, SLOW_ALPHA);
      g.fillRect(0, 0, CONFIG.width, CONFIG.height);
    }
    this.drawPickups(state, items);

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
      const { column, tilt } = this.pose.frame();
      // 프로펠러 프레임은 자세와 독립적으로 틱에 맞춰 돈다.
      const propeller = Math.floor(state.tick / 6) % PROPELLER_FRAMES;
      const row = (tilt + POSE_TILT_OFFSET) * PROPELLER_FRAMES + propeller;
      this.submarine
        .setVisible(showPlayer)
        .setPosition(x, y)
        .setFrame(row * POSE_COLUMNS + column)
        // 소형화: 작게 그리고, 끝나기 직전에는 원래 크기와 번갈아 그려 곧 커진다는 것을 알린다.
        .setScale(items !== null && items.shrink > 0 && !blinkOff(items.shrink) ? SHRINK_SCALE : 1);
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

    this.drawItemStatus(state, items, showPlayer);

    for (const s of this.sparks) {
      g.fillStyle(COLORS.spark, Math.min(1, s.life / 400));
      g.fillCircle(s.x, s.y, 1.5 + s.life / 300);
    }

    this.bubbleLayer?.clear();
    for (const b of this.bubbles) {
      const sway = Math.sin(b.phase + b.life / 260) * 3;
      this.bubbleLayer?.create(b.x + sway - 4, b.y - 4, b.kind).setAlpha(Math.min(1, b.life / 500) * 0.8);
    }
    if (this.pickupFx?.visible) {
      const frame = Math.floor(this.pickupFxAge / ITEM_PICKUP_FRAME_MS);
      if (frame >= ITEM_PICKUP_FRAMES) this.pickupFx.setVisible(false);
      else this.pickupFx.setFrame(frame);
    }
    if (this.burst?.visible) {
      const frame = Math.floor(this.burstAge / BURST_FRAME_MS);
      if (frame >= BURST_FRAMES) this.burst.setVisible(false);
      else this.burst.setFrame(frame);
    }
  }

  /** 화면에 놓인 아이템과 미끼 표식. */
  private drawPickups(state: GameState, items: ItemState | null): void {
    const g = this.graphics;
    const pickup = items?.pickup ?? null;
    if (pickup === null) {
      this.pickup?.setVisible(false);
    } else {
      const alpha = blinkOff(pickup.life) ? 0.3 : 1;
      if (this.pickup) {
        const frame = pickup.kind + ITEM_KIND_COUNT * (Math.floor(state.tick / 15) % 2);
        this.pickup.setVisible(true).setPosition(pickup.x, pickup.y).setFrame(frame).setAlpha(alpha);
      } else {
        g.lineStyle(1.5, ITEM_COLORS[pickup.kind]!, alpha);
        g.strokeCircle(pickup.x, pickup.y, 7);
      }
    }

    if (items === null || items.decoy <= 0) {
      this.decoy?.setVisible(false);
    } else {
      const alpha = blinkOff(items.decoy) ? 0.3 : 1;
      if (this.decoy) {
        this.decoy
          .setVisible(true)
          .setPosition(items.decoyX, items.decoyY)
          .setFrame(Math.floor(state.tick / 12) % 2)
          .setAlpha(alpha);
      } else {
        g.lineStyle(1, ITEM_COLORS[ITEM_DECOY]!, alpha);
        g.strokeCircle(items.decoyX, items.decoyY, 6);
      }
    }
  }

  /**
   * 잠수정 둘레의 보호막, 잠수정 아래의 남은 시간 막대, 퍼지는 고리.
   * 플레이 중에는 눈이 잠수정을 떠날 수 없으므로 상태를 잠수정 곁에 그린다.
   */
  private drawItemStatus(state: GameState, items: ItemState | null, showPlayer: boolean): void {
    const g = this.graphics;
    const { x, y } = state.player;
    const shields = items !== null && showPlayer ? items.shields : 0;
    if (shields <= 0) {
      this.shieldAura?.setVisible(false);
    } else if (this.shieldAura) {
      const level = (shields > 3 ? 3 : shields) - 1;
      this.shieldAura
        .setVisible(true)
        .setPosition(x, y)
        .setFrame(level * 2 + (Math.floor(state.tick / 20) % 2));
    } else {
      g.lineStyle(1, ITEM_COLORS[ITEM_SHIELD]!, 0.9);
      for (let i = 0; i < shields && i < 3; i++) g.strokeCircle(x, y, 13 + i * 2);
    }

    if (items !== null && showPlayer) {
      let row = 0;
      for (const effect of TIMED_EFFECTS) {
        const left = effect.left(items);
        if (left <= 0) continue;
        const top = y + BAR_OFFSET_Y + row * (BAR_HEIGHT + BAR_GAP);
        row++;
        g.fillStyle(0x050b14, 0.6);
        g.fillRect(x - BAR_WIDTH / 2 - 1, top - 1, BAR_WIDTH + 2, BAR_HEIGHT + 2);
        if (blinkOff(left)) continue;
        g.fillStyle(ITEM_COLORS[effect.kind]!, 1);
        g.fillRect(x - BAR_WIDTH / 2, top, Math.max(1, (BAR_WIDTH * left) / effect.total), BAR_HEIGHT);
      }
    }

    for (const ring of this.rings) {
      const progress = 1 - ring.life / ring.total;
      g.lineStyle(2, ring.color, (1 - progress) * 0.9);
      g.strokeCircle(ring.x, ring.y, ring.from + (ring.to - ring.from) * progress);
    }
  }

  /** 아이템전의 사건을 연출로 보여 준다. 본편과 리플레이가 함께 쓴다. */
  itemEvent(event: GameEvent, state: GameState): void {
    const ring = (x: number, y: number, from: number, to: number, color: number, total: number): void => {
      this.rings.push({ x, y, from, to, color, life: total, total });
    };
    if (event.type === 'item-spawn') {
      // 안쪽으로 모이는 고리로 새 아이템의 자리를 알린다.
      ring(event.x, event.y, 26, 9, ITEM_COLORS[event.kind]!, 450);
    } else if (event.type === 'item-pickup') {
      this.pickupFxAge = 0;
      this.pickupFx?.setPosition(event.x, event.y).setFrame(0).setVisible(true);
      const { x, y } = state.player;
      const color = ITEM_COLORS[event.kind]!;
      if (event.kind === ITEM_SONAR) {
        ring(x, y, 8, ITEM_CONFIG.sonar.clearRadius, color, 350);
        ring(x, y, 4, ITEM_CONFIG.sonar.clearRadius * 0.7, color, 450);
      } else if (event.kind === ITEM_TSUNAMI) {
        for (let i = 0; i < 3; i++) ring(x, y, 10, CONFIG.width, color, 500 + i * 180);
      } else {
        ring(x, y, 6, 22, color, 300);
      }
    } else if (event.type === 'shield-break') {
      ring(event.x, event.y, 10, ITEM_CONFIG.shield.clearRadius, ITEM_COLORS[ITEM_SHIELD]!, 300);
      ring(event.x, event.y, 6, ITEM_CONFIG.shield.clearRadius + 10, 0xffffff, 380);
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
    this.pickupFxAge += deltaMs;
    for (const b of this.bubbles) {
      b.y -= b.rise * deltaMs;
      b.life -= deltaMs;
    }
    this.bubbles = this.bubbles.filter((b) => b.life > 0);
    for (const ring of this.rings) ring.life -= deltaMs;
    this.rings = this.rings.filter((ring) => ring.life > 0);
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
