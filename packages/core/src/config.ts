/**
 * 게임의 모든 수치를 모은 설정 객체 (설계 6.3절).
 * 여기 값이나 sim.ts의 로직을 바꾸면 이전 리플레이가 재현되지 않으므로
 * RULESET_VERSION을 올리고 골든 리플레이를 다시 만들어야 한다 (설계 6.6절).
 */
export const RULESET_VERSION = 1;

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
