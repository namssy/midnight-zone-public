/**
 * 관리 CLI (설계 8.6절). 관리용 HTTP API 대신 컨테이너 안에서 실행한다.
 *
 *   list [--limit N] [--nickname NAME] [--hidden]   기록 목록
 *   hide <runId...>                                 기록 숨김
 *   unhide <runId...>                               숨김 해제
 *   hide-nickname <nickname>                        닉네임 단위 일괄 숨김
 *   unhide-nickname <nickname>                      닉네임 단위 일괄 해제
 */
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { TICK_RATE } from '@game/core';
import { and, desc, eq, inArray, type SQL } from 'drizzle-orm';
import { openDb } from './db/index.ts';
import { runs } from './db/schema.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    limit: { type: 'string', default: '50' },
    nickname: { type: 'string' },
    hidden: { type: 'boolean', default: false },
  },
});
const [command, ...args] = positionals;
const db = openDb(resolve(process.env.DB_PATH ?? './data/game.db'));

function parseIds(list: string[]): number[] {
  const ids = list.map(Number);
  if (ids.length === 0 || ids.some((id) => !Number.isInteger(id) || id <= 0)) {
    throw new Error('runId를 하나 이상 양의 정수로 주세요.');
  }
  return ids;
}

function requireNickname(list: string[]): string {
  const nickname = list.join(' ');
  if (nickname === '') throw new Error('닉네임을 주세요.');
  return nickname;
}

switch (command) {
  case 'list': {
    const filters: SQL[] = [];
    if (values.nickname !== undefined) filters.push(eq(runs.nickname, values.nickname));
    if (values.hidden) filters.push(eq(runs.hidden, true));
    const rows = db
      .select()
      .from(runs)
      .where(and(...filters))
      .orderBy(desc(runs.ticks), runs.createdAt)
      .limit(Number(values.limit))
      .all();
    console.table(
      rows.map((row) => ({
        id: row.id,
        nickname: row.nickname ?? '(없음)',
        seconds: (row.ticks / TICK_RATE).toFixed(2),
        version: row.rulesetVersion,
        hidden: row.hidden,
        createdAt: new Date(row.createdAt).toISOString(),
      })),
    );
    break;
  }
  case 'hide':
  case 'unhide': {
    const result = db
      .update(runs)
      .set({ hidden: command === 'hide' })
      .where(inArray(runs.id, parseIds(args)))
      .run();
    console.log(`${result.changes}건 변경`);
    break;
  }
  case 'hide-nickname':
  case 'unhide-nickname': {
    const result = db
      .update(runs)
      .set({ hidden: command === 'hide-nickname' })
      .where(eq(runs.nickname, requireNickname(args)))
      .run();
    console.log(`${result.changes}건 변경`);
    break;
  }
  default:
    console.log('사용법: cli <list|hide|unhide|hide-nickname|unhide-nickname> [...]');
    process.exitCode = command === undefined ? 0 : 1;
}
