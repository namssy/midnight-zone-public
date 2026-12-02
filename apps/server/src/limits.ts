/** 서버 쪽 검증 수치 (설계 8.2절의 [빌더] 항목). */
export const LIMITS = {
  /** 세션 만료 시간. 최대 판 길이(30분) + 일시정지 허용량보다 길어야 한다. */
  sessionTtlMs: 60 * 60 * 1000,
  /** "너무 빠른 제출" 검사의 허용 오차: 고정값 + 시뮬레이션 시간의 비율. */
  minElapsedToleranceMs: 1000,
  minElapsedToleranceRatio: 0.005,
  /** "너무 느린 제출" 검사의 여유. "준비" 연출과 네트워크 지연을 덮는다. */
  maxElapsedSlackMs: 30 * 1000,
  /** 닉네임이 붙지 않은 기록을 지우기까지의 시간. */
  anonymousRunTtlMs: 24 * 60 * 60 * 1000,
  rankingSize: 100,
  cleanupIntervalMs: 60 * 60 * 1000,
} as const;
