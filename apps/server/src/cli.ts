/**
 * 관리 CLI (설계 8.6절). 관리용 HTTP API 대신 컨테이너 안에서 실행한다.
 *
 *   list [--limit N] [--nickname NAME] [--mode MODE] [--hidden] [--flagged]
 *                                                   기록 목록 (MODE: classic, item, --flagged: 봇 판별에 걸린 것)
 *   hide <runId...>                                 기록 숨김
 *   unhide <runId...>                               숨김 해제
 *   hide-nickname <nickname>                        닉네임 단위 일괄 숨김
 *   unhide-nickname <nickname>                      닉네임 단위 일괄 해제
 *   banned-nicknames                                금칙어에 걸리는 닉네임과 기록 수 (숨기지는 않는다)
 *   stats [--days N]                                최근 N일의 방문과 플레이 집계 (기본 14일)
 */
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { isNicknameBanned, TICK_RATE } from '@game/core';
import { and, count, desc, eq, inArray, isNotNull, type SQL } from 'drizzle-orm';
import { openDb } from './db/index.ts';
import { runs } from './db/schema.ts';
import { Stats } from './stats.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    limit: { type: 'string', default: '50' },
    nickname: { type: 'string' },
    mode: { type: 'string' },
    hidden: { type: 'boolean', default: false },
    flagged: { type: 'boolean', default: false },
    days: { type: 'string', default: '14' },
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
    if (values.mode !== undefined) filters.push(eq(runs.mode, values.mode));
    if (values.hidden) filters.push(eq(runs.hidden, true));
    if (values.flagged) filters.push(isNotNull(runs.flag));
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
        mode: row.mode,
        seconds: (row.ticks / TICK_RATE).toFixed(2),
        version: row.rulesetVersion,
        hidden: row.hidden,
        flag: row.flag ?? '',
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
  case 'banned-nicknames': {
    // 금칙어 목록을 넣기 전이나 고치기 전에 올라온 닉네임을 찾는다. 숨길지는 사람이 보고 정한다.
    const rows = db
      .select({ nickname: runs.nickname, runs: count(), hidden: runs.hidden })
      .from(runs)
      .where(isNotNull(runs.nickname))
      .groupBy(runs.nickname, runs.hidden)
      .all()
      .filter((row) => row.nickname !== null && isNicknameBanned(row.nickname));
    if (rows.length === 0) console.log('금칙어에 걸리는 닉네임이 없습니다.');
    else console.table(rows);
    break;
  }
  case 'stats': {
    const days = Number(values.days);
    if (!Number.isInteger(days) || days <= 0) throw new Error('--days는 양의 정수로 주세요.');
    const report = new Stats(db, Date.now, process.env.STATS_TIMEZONE || undefined).report(days);
    if (report.days.length === 0) {
      console.log('아직 집계된 기록이 없습니다.');
      break;
    }
    const percent = (part: number, whole: number): string =>
      whole === 0 ? '-' : `${Math.round((part / whole) * 100)}%`;
    console.table(
      report.days.map((d) => ({
        날짜: d.day,
        방문: d.visits,
        방문자: d.visitors,
        플레이한_사람: d.players,
        시작한_판: d.sessions,
        끝낸_판: d.runs,
        아이템전_시작: d.itemSessions,
        아이템전_끝: d.itemRuns,
        완주율: percent(d.runs, d.sessions),
        '1인당_판': d.players === 0 ? '-' : (d.sessions / d.players).toFixed(1),
        '1인_최다': d.maxSessionsPerPlayer,
        닉네임_등록: d.nicknames,
        모바일: percent(d.mobileVisitors, d.mobileVisitors + d.desktopVisitors),
        거부된_기록: d.runsRejected,
        봇: d.botVisits,
      })),
    );
    console.log('유입 경로 (방문 수)');
    console.table(Object.fromEntries(report.sources.map((s) => [s.value, s.count])));
    console.log('접속 주소 (방문 수)');
    console.table(Object.fromEntries(report.hosts.map((h) => [h.value, h.count])));
    break;
  }
  default:
    console.log('사용법: cli <list|hide|unhide|hide-nickname|unhide-nickname|banned-nicknames|stats> [...]');
    process.exitCode = command === undefined ? 0 : 1;
}
