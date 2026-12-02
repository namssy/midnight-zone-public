/**
 * 결정론적 게임 시뮬레이션 (설계 6절).
 *
 * 결정론 규칙 (6.4절): 이 파일에서는
 * - Math.random, Date, performance.now를 쓰지 않는다.
 * - 수학 연산은 + - * /, Math.sqrt, 비교만 쓴다 (삼각·초월함수 금지).
 * - 난수는 정수만 뽑는다.
 */
import { uniformInt } from 'pure-rand/distribution/uniformInt';
import { xoroshiro128plus } from 'pure-rand/generator/xoroshiro128plus';
import type { RandomGenerator } from 'pure-rand/types/RandomGenerator';
import { CONFIG } from './config.ts';
import { INPUT_DOWN, INPUT_LEFT, INPUT_RIGHT, INPUT_UP } from './input.ts';

export const BULLET_AIMED = 0;
export const BULLET_FAST = 1;
export type BulletKind = typeof BULLET_AIMED | typeof BULLET_FAST;

export interface Bullet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  kind: BulletKind;
}

export interface GameState {
  /** 지금까지 진행한 틱 수. 피격된 뒤에는 그대로 점수다. */
  tick: number;
  dead: boolean;
  player: { x: number; y: number };
  /** 순서가 결과에 영향을 주므로 생성 순서를 유지한다. */
  bullets: Bullet[];
  rng: RandomGenerator;
}

/** 한 틱에 일어난 사건. web이 효과음과 연출에 쓴다. */
export type GameEvent =
  | { type: 'spawn'; kind: BulletKind; x: number; y: number }
  | { type: 'hit'; x: number; y: number };

export function createGame(seed: number): GameState {
  return {
    tick: 0,
    dead: false,
    player: { x: CONFIG.width / 2, y: CONFIG.height / 2 },
    bullets: [],
    rng: xoroshiro128plus(seed | 0),
  };
}

/** 주어진 틱에서 화면 위 목표 총알 수. */
export function targetBulletCount(tick: number): number {
  const { initialCount, ticksPerExtra, maxCount } = CONFIG.spawn;
  const count = initialCount + (tick - (tick % ticksPerExtra)) / ticksPerExtra;
  return count < maxCount ? count : maxCount;
}

function movePlayer(state: GameState, input: number): void {
  let dx = 0;
  let dy = 0;
  if (input & INPUT_LEFT) dx -= 1;
  if (input & INPUT_RIGHT) dx += 1;
  if (input & INPUT_UP) dy -= 1;
  if (input & INPUT_DOWN) dy += 1;
  if (dx === 0 && dy === 0) return;

  const { speed, hitRadius } = CONFIG.player;
  const step = dx !== 0 && dy !== 0 ? speed * Math.SQRT1_2 : speed;
  const p = state.player;
  p.x += dx * step;
  p.y += dy * step;

  const maxX = CONFIG.width - hitRadius;
  const maxY = CONFIG.height - hitRadius;
  if (p.x < hitRadius) p.x = hitRadius;
  else if (p.x > maxX) p.x = maxX;
  if (p.y < hitRadius) p.y = hitRadius;
  else if (p.y > maxY) p.y = maxY;
}

function moveBullets(state: GameState): void {
  const { despawnMargin } = CONFIG.bullet;
  const minX = -despawnMargin;
  const minY = -despawnMargin;
  const maxX = CONFIG.width + despawnMargin;
  const maxY = CONFIG.height + despawnMargin;
  const bullets = state.bullets;
  let kept = 0;
  for (let i = 0; i < bullets.length; i++) {
    const b = bullets[i]!;
    b.x += b.vx;
    b.y += b.vy;
    if (b.x < minX || b.x > maxX || b.y < minY || b.y > maxY) continue;
    bullets[kept++] = b;
  }
  bullets.length = kept;
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function spawnBullet(state: GameState, events: GameEvent[]): void {
  const { rng, player } = state;
  const { width, height } = CONFIG;
  const { spawnMargin, aimError, baseSpeed, speedPerTick, maxSpeed, fastMultiplier, fastPercent } =
    CONFIG.bullet;

  // 난수를 뽑는 순서도 규칙의 일부다. 바꾸면 RULESET_VERSION을 올린다.
  const side = uniformInt(rng, 0, 3);
  let x: number;
  let y: number;
  if (side === 0) {
    x = uniformInt(rng, 0, width);
    y = -spawnMargin;
  } else if (side === 1) {
    x = uniformInt(rng, 0, width);
    y = height + spawnMargin;
  } else if (side === 2) {
    x = -spawnMargin;
    y = uniformInt(rng, 0, height);
  } else {
    x = width + spawnMargin;
    y = uniformInt(rng, 0, height);
  }
  const offsetX = uniformInt(rng, -aimError, aimError);
  const offsetY = uniformInt(rng, -aimError, aimError);
  const kind: BulletKind = uniformInt(rng, 0, 99) < fastPercent ? BULLET_FAST : BULLET_AIMED;

  // 목표점을 화면 안으로 제한한다. 생성 위치는 화면 밖이라 거리가 0이 될 수 없다.
  const targetX = clamp(player.x + offsetX, 0, width);
  const targetY = clamp(player.y + offsetY, 0, height);
  const dx = targetX - x;
  const dy = targetY - y;
  const distance = Math.sqrt(dx * dx + dy * dy);

  let speed = baseSpeed + state.tick * speedPerTick;
  if (speed > maxSpeed) speed = maxSpeed;
  if (kind === BULLET_FAST) speed *= fastMultiplier;

  state.bullets.push({ x, y, vx: (dx / distance) * speed, vy: (dy / distance) * speed, kind });
  events.push({ type: 'spawn', kind, x, y });
}

function isPlayerHit(state: GameState): boolean {
  const { x, y } = state.player;
  const reach = CONFIG.player.hitRadius + CONFIG.bullet.hitRadius;
  const reachSq = reach * reach;
  for (const b of state.bullets) {
    const dx = b.x - x;
    const dy = b.y - y;
    if (dx * dx + dy * dy <= reachSq) return true;
  }
  return false;
}

/**
 * 시뮬레이션을 한 틱 진행한다. state를 직접 고치고, 그 틱의 사건 목록을 돌려준다.
 * 순서: 플레이어 이동 → 총알 이동·제거 → 총알 생성 → 피격 판정.
 */
export function step(state: GameState, input: number): GameEvent[] {
  if (state.dead) throw new Error('step() called after the game ended');
  const events: GameEvent[] = [];

  movePlayer(state, input);
  moveBullets(state);

  const target = targetBulletCount(state.tick);
  for (let i = 0; i < CONFIG.spawn.maxPerTick && state.bullets.length < target; i++) {
    spawnBullet(state, events);
  }

  if (isPlayerHit(state)) {
    state.dead = true;
    events.push({ type: 'hit', x: state.player.x, y: state.player.y });
  }
  state.tick++;
  return events;
}

/** 최종 상태 비교용 32비트 해시 (FNV-1a). 결정론 테스트와 브라우저 간 확인에 쓴다. */
export function hashState(state: GameState): string {
  const view = new DataView(new ArrayBuffer(8));
  let hash = 0x811c9dc5;
  const mixInt = (value: number): void => {
    for (let shift = 0; shift < 32; shift += 8) {
      hash ^= (value >>> shift) & 0xff;
      hash = Math.imul(hash, 0x01000193);
    }
  };
  const mixFloat = (value: number): void => {
    view.setFloat64(0, value, true);
    mixInt(view.getUint32(0, true));
    mixInt(view.getUint32(4, true));
  };

  mixInt(state.tick);
  mixInt(state.dead ? 1 : 0);
  mixFloat(state.player.x);
  mixFloat(state.player.y);
  mixInt(state.bullets.length);
  for (const b of state.bullets) {
    mixFloat(b.x);
    mixFloat(b.y);
    mixFloat(b.vx);
    mixFloat(b.vy);
    mixInt(b.kind);
  }
  for (const word of state.rng.getState()) mixInt(word);
  return (hash >>> 0).toString(16).padStart(8, '0');
}
