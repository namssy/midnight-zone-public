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
import {
  CONFIG,
  type GameMode,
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
} from './config.ts';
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

/** 화면에 놓인 아이템. 플레이어가 닿으면 발동한다. */
export interface Pickup {
  kind: ItemKind;
  x: number;
  y: number;
  /** 사라지기까지 남은 틱. */
  life: number;
}

/** 아이템전에서만 쓰는 상태. 효과 필드는 남은 틱 수이고 0이면 꺼져 있다. */
export interface ItemState {
  shields: number;
  pickup: Pickup | null;
  /** 다음 아이템이 나올 틱. */
  nextPickupTick: number;
  shrink: number;
  slow: number;
  ink: number;
  decoy: number;
  boost: number;
  /** 미끼가 놓인 자리. decoy가 0이면 뜻이 없다. */
  decoyX: number;
  decoyY: number;
  /**
   * 소나와 해일이 지워 목표 총알 수에서 빼 둔 수. 지운 직후 heldFrom이고,
   * refillTicks가 rampTicks 아래로 내려가면 0까지 선형으로 줄어든다.
   */
  held: number;
  heldFrom: number;
  refillTicks: number;
}

export interface GameState {
  mode: GameMode;
  /** 아이템전이 아니면 null. */
  items: ItemState | null;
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
  | { type: 'hit'; x: number; y: number }
  | { type: 'item-spawn'; kind: ItemKind; x: number; y: number }
  | { type: 'item-expire'; kind: ItemKind; x: number; y: number }
  /** 아이템을 먹어 효과가 발동했다. cleared는 이 아이템이 지운 총알 수. */
  | { type: 'item-pickup'; kind: ItemKind; x: number; y: number; cleared: number }
  /** 실드가 피격을 한 번 막았다. shields는 남은 개수. */
  | { type: 'shield-break'; x: number; y: number; shields: number }
  /** 시간제 효과가 끝났다. */
  | { type: 'effect-end'; kind: ItemKind };

export function createGame(seed: number, mode: GameMode = 'classic'): GameState {
  return {
    mode,
    items:
      mode === 'item'
        ? {
            shields: ITEM_CONFIG.shield.initial,
            pickup: null,
            nextPickupTick: ITEM_CONFIG.pickup.firstTick,
            shrink: 0,
            slow: 0,
            ink: 0,
            decoy: 0,
            boost: 0,
            decoyX: 0,
            decoyY: 0,
            held: 0,
            heldFrom: 0,
            refillTicks: 0,
          }
        : null,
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

/** 아이템전의 목표 총알 수: 수월 구간은 천천히, 그 뒤는 빠르게 늘어난다. */
export function itemTargetBulletCount(tick: number): number {
  const { easyTicks } = ITEM_CONFIG;
  const { initialCount, easyTicksPerExtra, hardTicksPerExtra, maxCount } = ITEM_CONFIG.spawn;
  const easy = tick < easyTicks ? tick : easyTicks;
  let count = initialCount + (easy - (easy % easyTicksPerExtra)) / easyTicksPerExtra;
  if (tick > easyTicks) {
    const hard = tick - easyTicks;
    count += (hard - (hard % hardTicksPerExtra)) / hardTicksPerExtra;
  }
  return count < maxCount ? count : maxCount;
}

/** 아이템전의 총알 속도 (빠른탄 배율을 곱하기 전). 구간별 선형이다. */
export function itemBulletSpeed(tick: number): number {
  const { easyTicks } = ITEM_CONFIG;
  const { baseSpeed, easyEndSpeed, maxSpeed, maxSpeedTick } = ITEM_CONFIG.bullet;
  if (tick <= easyTicks) return baseSpeed + (tick * (easyEndSpeed - baseSpeed)) / easyTicks;
  const speed = easyEndSpeed + ((tick - easyTicks) * (maxSpeed - easyEndSpeed)) / (maxSpeedTick - easyTicks);
  return speed < maxSpeed ? speed : maxSpeed;
}

/** 아이템전의 빠른탄 확률 (%). */
export function itemFastPercent(tick: number): number {
  const { easyTicks } = ITEM_CONFIG;
  const { fastFromTick, fastPercent, fastTicksPerExtra, fastMaxPercent } = ITEM_CONFIG.bullet;
  if (tick < fastFromTick) return 0;
  if (tick <= easyTicks) return fastPercent;
  const hard = tick - easyTicks;
  const percent = fastPercent + (hard - (hard % fastTicksPerExtra)) / fastTicksPerExtra;
  return percent < fastMaxPercent ? percent : fastMaxPercent;
}

/** 아이템전에서 아이템이 나오는 간격 (틱). */
export function itemPickupInterval(tick: number): number {
  const { easyTicks } = ITEM_CONFIG;
  const { easyInterval, intervalGrowTicks, maxInterval } = ITEM_CONFIG.pickup;
  if (tick <= easyTicks) return easyInterval;
  const hard = tick - easyTicks;
  const interval = easyInterval + (hard - (hard % intervalGrowTicks)) / intervalGrowTicks;
  return interval < maxInterval ? interval : maxInterval;
}

function movePlayer(state: GameState, input: number, speed: number): void {
  let dx = 0;
  let dy = 0;
  if (input & INPUT_LEFT) dx -= 1;
  if (input & INPUT_RIGHT) dx += 1;
  if (input & INPUT_UP) dy -= 1;
  if (input & INPUT_DOWN) dy += 1;
  if (dx === 0 && dy === 0) return;

  const { hitRadius } = CONFIG.player;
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

/** scale은 이번 틱의 이동 거리 배율이다. 속도 벡터는 바꾸지 않는다. */
function moveBullets(state: GameState, scale: number): void {
  const { despawnMargin } = CONFIG.bullet;
  const minX = -despawnMargin;
  const minY = -despawnMargin;
  const maxX = CONFIG.width + despawnMargin;
  const maxY = CONFIG.height + despawnMargin;
  const bullets = state.bullets;
  let kept = 0;
  for (let i = 0; i < bullets.length; i++) {
    const b = bullets[i]!;
    b.x += b.vx * scale;
    b.y += b.vy * scale;
    if (b.x < minX || b.x > maxX || b.y < minY || b.y > maxY) continue;
    bullets[kept++] = b;
  }
  bullets.length = kept;
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/** 총알 하나를 만들 때 모드와 효과에 따라 달라지는 값. */
interface SpawnParams {
  /** 조준 기준점. 보통은 플레이어 위치다. */
  aimX: number;
  aimY: number;
  aimError: number;
  /** 빠른탄 배율을 곱하기 전의 속도. */
  speed: number;
  fastPercent: number;
}

function spawnBullet(state: GameState, events: GameEvent[], params: SpawnParams): void {
  const { rng } = state;
  const { width, height } = CONFIG;
  const { spawnMargin, fastMultiplier } = CONFIG.bullet;
  const { aimError, fastPercent } = params;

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
  const targetX = clamp(params.aimX + offsetX, 0, width);
  const targetY = clamp(params.aimY + offsetY, 0, height);
  const dx = targetX - x;
  const dy = targetY - y;
  const distance = Math.sqrt(dx * dx + dy * dy);

  let speed = params.speed;
  if (kind === BULLET_FAST) speed *= fastMultiplier;

  state.bullets.push({ x, y, vx: (dx / distance) * speed, vy: (dy / distance) * speed, kind });
  events.push({ type: 'spawn', kind, x, y });
}

function isPlayerHit(state: GameState, playerRadius: number): boolean {
  const { x, y } = state.player;
  const reach = playerRadius + CONFIG.bullet.hitRadius;
  const reachSq = reach * reach;
  for (const b of state.bullets) {
    const dx = b.x - x;
    const dy = b.y - y;
    if (dx * dx + dy * dy <= reachSq) return true;
  }
  return false;
}

/** (x, y)에서 radius 안에 있는 총알을 지우고 지운 수를 돌려준다. 남은 총알의 순서는 유지한다. */
function clearBulletsNear(state: GameState, x: number, y: number, radius: number): number {
  const radiusSq = radius * radius;
  const bullets = state.bullets;
  let kept = 0;
  for (let i = 0; i < bullets.length; i++) {
    const b = bullets[i]!;
    const dx = b.x - x;
    const dy = b.y - y;
    if (dx * dx + dy * dy <= radiusSq) continue;
    bullets[kept++] = b;
  }
  const cleared = bullets.length - kept;
  bullets.length = kept;
  return cleared;
}

/**
 * 지운 총알을 바로 다시 만들지 않도록 목표 수에서 빼 둔다. 아직 덜 돌아온 수에 더하고,
 * 되돌리는 시간은 처음 값으로 갱신한다.
 */
function holdCleared(items: ItemState, cleared: number): number {
  if (cleared === 0) return 0;
  items.held += cleared;
  items.heldFrom = items.held;
  items.refillTicks = ITEM_CONFIG.refill.holdTicks + ITEM_CONFIG.refill.rampTicks;
  return cleared;
}

/** 빼 둔 수를 되돌린다: 버티는 동안은 그대로, 그 뒤 ceil(heldFrom * 남은 틱 / rampTicks). 마지막 틱에 0이 된다. */
function releaseHeld(items: ItemState): void {
  if (items.refillTicks <= 0) return;
  items.refillTicks--;
  const { rampTicks } = ITEM_CONFIG.refill;
  if (items.refillTicks >= rampTicks) return;
  const n = items.heldFrom * items.refillTicks + rampTicks - 1;
  items.held = (n - (n % rampTicks)) / rampTicks;
}

/** 아이템 효과를 발동한다. 지운 총알 수를 돌려준다. */
function applyItem(state: GameState, items: ItemState, kind: ItemKind): number {
  const { x, y } = state.player;
  if (kind === ITEM_SHIELD) {
    if (items.shields < ITEM_CONFIG.shield.max) items.shields++;
  } else if (kind === ITEM_SHRINK) {
    items.shrink = ITEM_CONFIG.shrink.ticks;
  } else if (kind === ITEM_SONAR) {
    return holdCleared(items, clearBulletsNear(state, x, y, ITEM_CONFIG.sonar.clearRadius));
  } else if (kind === ITEM_TSUNAMI) {
    const cleared = state.bullets.length;
    state.bullets.length = 0;
    return holdCleared(items, cleared);
  } else if (kind === ITEM_SLOW) {
    items.slow = ITEM_CONFIG.slow.ticks;
  } else if (kind === ITEM_INK) {
    items.ink = ITEM_CONFIG.ink.ticks;
  } else if (kind === ITEM_DECOY) {
    items.decoy = ITEM_CONFIG.decoy.ticks;
    items.decoyX = x;
    items.decoyY = y;
  } else if (kind === ITEM_BOOST) {
    items.boost = ITEM_CONFIG.boost.ticks;
  }
  return 0;
}

function collectPickup(state: GameState, items: ItemState, events: GameEvent[]): void {
  const pickup = items.pickup;
  if (pickup === null) return;
  const reach = CONFIG.player.hitRadius + ITEM_CONFIG.pickup.radius;
  const dx = pickup.x - state.player.x;
  const dy = pickup.y - state.player.y;
  if (dx * dx + dy * dy > reach * reach) return;
  items.pickup = null;
  const cleared = applyItem(state, items, pickup.kind);
  events.push({ type: 'item-pickup', kind: pickup.kind, x: pickup.x, y: pickup.y, cleared });
}

/** 화면 위 아이템의 수명을 줄이고, 때가 되면 새 아이템을 놓는다. */
function updatePickup(state: GameState, items: ItemState, events: GameEvent[]): void {
  const pickup = items.pickup;
  if (pickup !== null) {
    pickup.life--;
    if (pickup.life <= 0) {
      items.pickup = null;
      events.push({ type: 'item-expire', kind: pickup.kind, x: pickup.x, y: pickup.y });
    }
  }
  if (items.pickup !== null || state.tick < items.nextPickupTick) return;

  // 난수를 뽑는 순서도 규칙의 일부다: 종류, 그다음 위치 (x, y를 정해진 횟수 안에서 다시 뽑는다).
  const { rng, player } = state;
  const { weights, easyShieldMultiplier, margin, minDistance, positionTries, lifeTicks } = ITEM_CONFIG.pickup;
  const shieldWeight =
    state.tick < ITEM_CONFIG.easyTicks ? weights[ITEM_SHIELD]! * easyShieldMultiplier : weights[ITEM_SHIELD]!;
  let total = shieldWeight;
  for (let k = 1; k < ITEM_KIND_COUNT; k++) total += weights[k]!;
  let roll = uniformInt(rng, 0, total - 1);
  let kind = ITEM_SHIELD as ItemKind;
  if (roll >= shieldWeight) {
    roll -= shieldWeight;
    for (let k = 1; k < ITEM_KIND_COUNT; k++) {
      kind = k as ItemKind;
      if (roll < weights[k]!) break;
      roll -= weights[k]!;
    }
  }

  const minDistanceSq = minDistance * minDistance;
  let x = 0;
  let y = 0;
  for (let i = 0; i < positionTries; i++) {
    x = uniformInt(rng, margin, CONFIG.width - margin);
    y = uniformInt(rng, margin, CONFIG.height - margin);
    const dx = x - player.x;
    const dy = y - player.y;
    if (dx * dx + dy * dy >= minDistanceSq) break;
  }
  items.pickup = { kind, x, y, life: lifeTicks };
  items.nextPickupTick = state.tick + itemPickupInterval(state.tick);
  events.push({ type: 'item-spawn', kind, x, y });
}

/** 시간제 효과의 남은 틱을 줄인다. */
function tickEffects(items: ItemState, events: GameEvent[]): void {
  if (items.shrink > 0 && --items.shrink === 0) events.push({ type: 'effect-end', kind: ITEM_SHRINK });
  if (items.slow > 0 && --items.slow === 0) events.push({ type: 'effect-end', kind: ITEM_SLOW });
  if (items.ink > 0 && --items.ink === 0) events.push({ type: 'effect-end', kind: ITEM_INK });
  if (items.decoy > 0 && --items.decoy === 0) events.push({ type: 'effect-end', kind: ITEM_DECOY });
  if (items.boost > 0 && --items.boost === 0) events.push({ type: 'effect-end', kind: ITEM_BOOST });
}

/**
 * 아이템전의 한 틱. 순서도 규칙의 일부다:
 * 플레이어 이동 → 아이템 획득 → 총알 이동·제거 → 총알 생성 → 피격 판정(실드) → 아이템 수명·등장 → 효과 시간 감소 → 빼 둔 총알 수 되돌리기.
 * 효과는 먹은 틱의 남은 단계부터 적용된다 (부스터는 다음 틱의 이동부터).
 */
function stepItemMode(state: GameState, items: ItemState, input: number, events: GameEvent[]): void {
  const playerSpeed =
    items.boost > 0 ? CONFIG.player.speed * ITEM_CONFIG.boost.speedFactor : CONFIG.player.speed;
  movePlayer(state, input, playerSpeed);
  collectPickup(state, items, events);
  moveBullets(state, items.slow > 0 ? ITEM_CONFIG.slow.speedFactor : 1);

  const target = itemTargetBulletCount(state.tick) - items.held;
  const params: SpawnParams = {
    aimX: items.decoy > 0 ? items.decoyX : state.player.x,
    aimY: items.decoy > 0 ? items.decoyY : state.player.y,
    aimError:
      items.ink > 0 ? CONFIG.bullet.aimError * ITEM_CONFIG.ink.aimErrorFactor : CONFIG.bullet.aimError,
    speed: itemBulletSpeed(state.tick),
    fastPercent: itemFastPercent(state.tick),
  };
  for (let i = 0; i < CONFIG.spawn.maxPerTick && state.bullets.length < target; i++) {
    spawnBullet(state, events, params);
  }

  const playerRadius =
    items.shrink > 0 ? CONFIG.player.hitRadius * ITEM_CONFIG.shrink.hitRadiusFactor : CONFIG.player.hitRadius;
  if (isPlayerHit(state, playerRadius)) {
    const { x, y } = state.player;
    if (items.shields > 0) {
      items.shields--;
      clearBulletsNear(state, x, y, ITEM_CONFIG.shield.clearRadius);
      events.push({ type: 'shield-break', x, y, shields: items.shields });
    } else {
      state.dead = true;
      events.push({ type: 'hit', x, y });
    }
  }

  if (!state.dead) {
    updatePickup(state, items, events);
    tickEffects(items, events);
    releaseHeld(items);
  }
}

/**
 * 시뮬레이션을 한 틱 진행한다. state를 직접 고치고, 그 틱의 사건 목록을 돌려준다.
 * 클래식의 순서: 플레이어 이동 → 총알 이동·제거 → 총알 생성 → 피격 판정.
 */
export function step(state: GameState, input: number): GameEvent[] {
  if (state.dead) throw new Error('step() called after the game ended');
  const events: GameEvent[] = [];

  if (state.items !== null) {
    stepItemMode(state, state.items, input, events);
    state.tick++;
    return events;
  }

  movePlayer(state, input, CONFIG.player.speed);
  moveBullets(state, 1);

  const { baseSpeed, speedPerTick, maxSpeed } = CONFIG.bullet;
  let speed = baseSpeed + state.tick * speedPerTick;
  if (speed > maxSpeed) speed = maxSpeed;
  const params: SpawnParams = {
    aimX: state.player.x,
    aimY: state.player.y,
    aimError: CONFIG.bullet.aimError,
    speed,
    fastPercent: CONFIG.bullet.fastPercent,
  };
  const target = targetBulletCount(state.tick);
  for (let i = 0; i < CONFIG.spawn.maxPerTick && state.bullets.length < target; i++) {
    spawnBullet(state, events, params);
  }

  if (isPlayerHit(state, CONFIG.player.hitRadius)) {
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
  // 아이템전의 상태는 아이템전일 때만 섞는다. 클래식의 해시는 그대로다.
  const items = state.items;
  if (items !== null) {
    mixInt(items.shields);
    if (items.pickup === null) {
      mixInt(-1);
    } else {
      mixInt(items.pickup.kind);
      mixInt(items.pickup.x);
      mixInt(items.pickup.y);
      mixInt(items.pickup.life);
    }
    mixInt(items.nextPickupTick);
    mixInt(items.shrink);
    mixInt(items.slow);
    mixInt(items.ink);
    mixInt(items.decoy);
    mixInt(items.boost);
    mixFloat(items.decoyX);
    mixFloat(items.decoyY);
    mixInt(items.held);
    mixInt(items.heldFrom);
    mixInt(items.refillTicks);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
