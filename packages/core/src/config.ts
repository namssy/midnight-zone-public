/**
 * 게임의 모든 수치를 모은 설정 객체 (설계 6.3절).
 * 여기 값이나 sim.ts의 로직을 바꾸면 이전 리플레이가 재현되지 않으므로
 * RULESET_VERSION을 올리고 골든 리플레이를 다시 만들어야 한다 (설계 6.6절).
 */
export const RULESET_VERSION = 1;

/** 게임 모드. 클래식은 처음부터 있던 규칙, 아이템전은 아이템이 나오는 별도 규칙이다 (docs/design-item-mode.md). */
export type GameMode = 'classic' | 'item';
export const GAME_MODES: readonly GameMode[] = ['classic', 'item'];

/**
 * 모드별 규칙 버전. 한 모드의 수치나 로직을 바꾸면 그 모드의 버전만 올린다.
 * 그래야 아이템전 밸런스를 고쳐도 클래식 랭킹이 초기화되지 않는다.
 */
export const RULESET_VERSIONS: Readonly<Record<GameMode, number>> = {
  classic: RULESET_VERSION,
  item: 3,
};

export function isGameMode(value: unknown): value is GameMode {
  return value === 'classic' || value === 'item';
}

export const TICK_RATE = 60;

export const CONFIG = {
  /** 논리 해상도. core 좌표계의 기준이다. */
  width: 640,
  height: 480,

  player: {
    /** 피격 판정 반지름. 보이는 스프라이트보다 작다. */
    hitRadius: 2.5,
    /** 틱당 이동 거리 (px). */
    speed: 2.4,
  },

  bullet: {
    hitRadius: 2.5,
    /** 화면 변에서 이만큼 바깥에서 생성된다. */
    spawnMargin: 16,
    /** 화면 변에서 이만큼 벗어나면 제거된다. spawnMargin보다 커야 한다. */
    despawnMargin: 32,
    /** 조준 목표점이 플레이어 위치에서 어긋나는 최대 거리 (축별, px, 정수). */
    aimError: 48,
    /** 틱당 이동 거리 (px): min(maxSpeed, baseSpeed + tick * speedPerTick). */
    baseSpeed: 1.5,
    speedPerTick: 1.2 / (120 * TICK_RATE),
    maxSpeed: 2.7,
    /** 빠른탄의 속도 배율과 생성 확률 (%). */
    fastMultiplier: 1.8,
    fastPercent: 12,
  },

  spawn: {
    /** 화면 위 목표 총알 수: min(maxCount, initialCount + floor(tick / ticksPerExtra)). */
    initialCount: 24,
    ticksPerExtra: 75,
    maxCount: 140,
    /** 한 틱에 생성하는 총알 수 상한. */
    maxPerTick: 2,
  },

  /** 리플레이 최대 길이 (틱). 30분 분량. */
  maxTicks: 30 * 60 * TICK_RATE,

  pause: {
    /** 한 판의 일시정지 시간 합계 상한 (재개 카운트다운 포함). */
    allowanceMs: 3 * 60 * 1000,
    /** 한 판의 일시정지 횟수 상한 (자동 일시정지 포함). */
    maxCount: 5,
    resumeCountdownMs: 3000,
  },
} as const;

/** 아이템 종류. 값은 스프라이트 시트(items.png)의 열 번호이기도 하다. */
export const ITEM_SHIELD = 0;
export const ITEM_SHRINK = 1;
export const ITEM_SONAR = 2;
export const ITEM_TSUNAMI = 3;
export const ITEM_SLOW = 4;
export const ITEM_INK = 5;
export const ITEM_DECOY = 6;
export const ITEM_BOOST = 7;
export const ITEM_KIND_COUNT = 8;
export type ItemKind = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

/**
 * 아이템전의 수치 (docs/design-item-mode.md 4~5절).
 * 플레이어와 총알의 크기, 화면 크기, 생성 위치 같은 기본 수치는 CONFIG를 함께 쓴다.
 * 여기 값이나 아이템전 로직을 바꾸면 RULESET_VERSIONS.item을 올리고 골든 리플레이를 다시 만든다.
 */
export const ITEM_CONFIG = {
  /** 이 틱까지가 수월 구간, 그 뒤가 압박 구간이다 (35초). */
  easyTicks: 35 * TICK_RATE,

  spawn: {
    /** 수월 구간: initialCount + floor(tick / easyTicksPerExtra). */
    initialCount: 16,
    easyTicksPerExtra: 100,
    /** 압박 구간: 수월 구간의 마지막 값 + floor((tick - easyTicks) / hardTicksPerExtra). */
    hardTicksPerExtra: 36,
    maxCount: 200,
  },

  bullet: {
    /** 틱당 이동 거리 (px). 수월 구간은 baseSpeed에서 easyEndSpeed까지, 그 뒤는 maxSpeed까지 선형으로 오른다. */
    baseSpeed: 1.3,
    easyEndSpeed: 1.5,
    maxSpeed: 3.0,
    /** maxSpeed에 닿는 틱 (300초). 수월 구간과 기울기가 거의 같아 속도는 꺾이지 않는다. */
    maxSpeedTick: 300 * TICK_RATE,
    /** 빠른탄 확률 (%). 처음에는 없고, fastFromTick부터 fastPercent, 압박 구간에서는 fastTicksPerExtra마다 1씩 올라 fastMaxPercent까지. */
    fastFromTick: 20 * TICK_RATE,
    fastPercent: 12,
    fastTicksPerExtra: 3 * TICK_RATE,
    fastMaxPercent: 25,
  },

  pickup: {
    /** 플레이어 피격 반지름과 더해 획득 판정에 쓴다. */
    radius: 9,
    /** 화면 변에서 이만큼 안쪽에만 나온다. */
    margin: 24,
    /** 플레이어에게서 이만큼은 떨어진 곳에 나온다 (정해진 횟수만큼 다시 뽑는다). */
    minDistance: 120,
    positionTries: 8,
    /** 먹지 않으면 사라지는 시간. 등장 간격보다 길면 안 된다. */
    lifeTicks: 5 * TICK_RATE,
    /** 등장 간격: 수월 구간은 easyInterval, 그 뒤는 intervalGrowTicks마다 1틱씩 늘어 maxInterval까지. */
    easyInterval: 5 * TICK_RATE,
    intervalGrowTicks: 10,
    maxInterval: 9 * TICK_RATE,
    /** 첫 아이템이 나오는 틱. */
    firstTick: 3 * TICK_RATE,
    /** 종류별 등장 비중. 순서는 ItemKind와 같다. */
    weights: [25, 10, 20, 4, 15, 8, 8, 10],
    /** 수월 구간에서 실드 비중에 곱하는 값. */
    easyShieldMultiplier: 2,
  },

  shield: {
    initial: 1,
    max: 3,
    /** 실드가 피격을 막을 때 이 반경 안의 총알을 지운다. */
    clearRadius: 24,
  },

  sonar: { clearRadius: 90 },
  /**
   * 소나와 해일이 지운 총알은 곧바로 다시 생기지 않는다. 지운 수만큼 목표 총알 수를 낮춰
   * holdTicks 동안 그대로 두고, 그 뒤 rampTicks 동안 선형으로 되돌린다.
   * 한꺼번에 다시 생겨 동시에 몰려오는 것을 막고, 지운 뒤 숨 돌릴 틈을 준다.
   */
  refill: { holdTicks: 1 * TICK_RATE, rampTicks: 3 * TICK_RATE },
  shrink: { ticks: 6 * TICK_RATE, hitRadiusFactor: 0.5 },
  slow: { ticks: 4 * TICK_RATE, speedFactor: 0.5 },
  ink: { ticks: 5 * TICK_RATE, aimErrorFactor: 4 },
  decoy: { ticks: 5 * TICK_RATE },
  boost: { ticks: 5 * TICK_RATE, speedFactor: 1.4 },
};
