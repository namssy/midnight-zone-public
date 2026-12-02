import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/** 시각은 모두 유닉스 밀리초. */
export const sessions = sqliteTable(
  'sessions',
  {
    /** 추측할 수 없는 무작위 값. 그 판을 플레이한 클라이언트라는 증명으로 쓴다. */
    id: text('id').primaryKey(),
    seed: integer('seed').notNull(),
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
    rulesetVersion: integer('ruleset_version').notNull(),
    /** RLE 입력의 JSON 문자열. */
    inputs: text('inputs').notNull(),
    hidden: integer('hidden', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    index('runs_ranking_idx').on(t.rulesetVersion, t.ticks, t.createdAt),
    index('runs_nickname_idx').on(t.nickname),
  ],
);
