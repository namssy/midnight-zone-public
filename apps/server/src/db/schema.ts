import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/** 시각은 모두 유닉스 밀리초. */
export const sessions = sqliteTable(
  'sessions',
  {
    /** 추측할 수 없는 무작위 값. 그 판을 플레이한 클라이언트라는 증명으로 쓴다. */
    id: text('id').primaryKey(),
    seed: integer('seed').notNull(),
    /** 게임 모드 (classic, item). 세션을 발급할 때 정해지고 바뀌지 않는다. */
    mode: text('mode').notNull().default('classic'),
    /** 그 모드의 규칙 버전. */
    rulesetVersion: integer('ruleset_version').notNull(),
    createdAt: integer('created_at').notNull(),
    usedAt: integer('used_at'),
  },
  (t) => [index('sessions_created_at_idx').on(t.createdAt)],
);

export const runs = sqliteTable(
  'runs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    sessionId: text('session_id')
      .notNull()
      .unique()
      .references(() => sessions.id),
    nickname: text('nickname'),
    ticks: integer('ticks').notNull(),
    /** 세션의 모드를 그대로 옮겨 적는다. 랭킹은 모드별로 나뉜다. */
    mode: text('mode').notNull().default('classic'),
    rulesetVersion: integer('ruleset_version').notNull(),
    /** RLE 입력의 JSON 문자열. */
    inputs: text('inputs').notNull(),
    hidden: integer('hidden', { mode: 'boolean' }).notNull().default(false),
    /** 자동 판별(botcheck.ts)에 걸린 이유. 걸린 기록은 숨긴 채 저장된다. 운영자가 숨김을 풀어도 남겨 둔다. */
    flag: text('flag'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    index('runs_ranking_idx').on(t.mode, t.rulesetVersion, t.ticks, t.createdAt),
    index('runs_nickname_idx').on(t.nickname),
  ],
);

/**
 * 날짜별 집계 (stats.ts). 누가 무엇을 했는지가 아니라 "몇 번"만 남긴다.
 * 예: (2026-12-03, visit, device, mobile) → 12
 */
export const statsDaily = sqliteTable(
  'stats_daily',
  {
    /** 집계 시간대 기준의 날짜 (YYYY-MM-DD). */
    day: text('day').notNull(),
    /** visit, session, run, run_rejected, nickname */
    event: text('event').notNull(),
    /** all, device, source, host, mode */
    dimension: text('dimension').notNull(),
    value: text('value').notNull(),
    count: integer('count').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.day, t.event, t.dimension, t.value] })],
);

/**
 * 그날의 방문자별 횟수. 방문자는 IP와 브라우저 정보를 그날의 소금과 함께 해시한 값으로만 구분한다.
 * 소금은 날이 지나면 지우므로(statsSalts) 해시에서 IP를 되찾을 수 없고, 다른 날의 같은 사람과 이을 수도 없다.
 */
export const statsVisitors = sqliteTable(
  'stats_visitors',
  {
    day: text('day').notNull(),
    visitor: text('visitor').notNull(),
    device: text('device').notNull(),
    visits: integer('visits').notNull().default(0),
    sessions: integer('sessions').notNull().default(0),
    runs: integer('runs').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.day, t.visitor] })],
);

/** 방문자 해시에 섞는 그날의 무작위 값. 지난 날의 것은 지운다. */
export const statsSalts = sqliteTable('stats_salts', {
  day: text('day').primaryKey(),
  salt: text('salt').notNull(),
});
