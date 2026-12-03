/**
 * 쿠키 없는 서버 집계. 외부 분석 도구 없이 "몇 명이 와서 몇 판을 했는지"를 센다.
 *
 * - 브라우저에 아무것도 심지 않는다. 서버에 온 요청만으로 센다.
 * - IP와 User-Agent는 저장하지 않는다. 그날의 소금과 함께 해시한 값만 남기고, 소금은 날이 지나면 지운다.
 * - 조회는 관리 CLI로만 한다 (`cli stats`). 공개 API는 없다.
 * - 집계가 실패해도 게임 요청은 실패하지 않아야 한다. 부르는 쪽에서 예외를 삼킨다.
 */
import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gte, lt, sql } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import { statsDaily, statsSalts, statsVisitors } from './db/schema.ts';

export type StatsEvent = 'visit' | 'session' | 'run' | 'run_rejected' | 'nickname';
export type Device = 'mobile' | 'desktop' | 'bot';

/** 요청에서 뽑은, 집계에 쓰는 값들. */
export interface RequestInfo {
  ip: string;
  userAgent: string | undefined;
  host: string | undefined;
  referer: string | undefined;
  /** 판 시작과 기록 제출일 때의 게임 모드. */
  mode?: string | undefined;
}

/** 요청이 지어낼 수 있는 값(host, source)이 하루에 만들 수 있는 종류의 상한. 넘으면 'other'로 모은다. */
const MAX_VALUES_PER_DAY = 30;
const SAFE_NAME = /^[a-z0-9.-]{1,60}(?::\d{1,5})?$/;

const BOT =
  /bot|crawl|spider|slurp|scrap|preview|facebookexternalhit|headless|lighthouse|monitor|curl|wget|python|go-http|okhttp|axios|node/i;
const MOBILE = /Mobi|Android|iPhone|iPad|iPod/;

export function deviceOf(userAgent: string | undefined): Device {
  if (userAgent === undefined || userAgent === '' || BOT.test(userAgent)) return 'bot';
  return MOBILE.test(userAgent) ? 'mobile' : 'desktop';
}

/** 앱 안의 브라우저는 Referer를 보내지 않는 경우가 많아 User-Agent로 알아낸다. */
const IN_APP: [RegExp, string][] = [
  [/Instagram/, 'instagram'],
  [/KAKAOTALK/i, 'kakaotalk'],
  [/FBAN|FBAV/, 'facebook'],
  [/NAVER\(inapp/, 'naver'],
  [/\bLine\//, 'line'],
];
const KNOWN_REFERRERS: [RegExp, string][] = [
  [/(^|\.)instagram\.com$/, 'instagram'],
  [/(^|\.)facebook\.com$/, 'facebook'],
  [/(^|\.)(t\.co|x\.com|twitter\.com)$/, 'x'],
  [/(^|\.)slack\.com$/, 'slack'],
  [/(^|\.)github\.com$/, 'github'],
  [/(^|\.)google\.[a-z.]+$/, 'google'],
  [/(^|\.)naver\.com$/, 'naver'],
  [/(^|\.)kakao\.com$/, 'kakaotalk'],
];
/** 안드로이드 앱은 Referer를 `android-app://<패키지 이름>/` 꼴로 보낸다. 패키지 이름이 호스트 자리에 온다. */
const ANDROID_APPS: Record<string, string> = {
  'com.slack': 'slack',
  'com.instagram.android': 'instagram',
  'com.kakao.talk': 'kakaotalk',
  'com.facebook.katana': 'facebook',
  'com.twitter.android': 'x',
  'com.nhn.android.search': 'naver',
  'jp.naver.line.android': 'line',
  'com.google.android.googlequicksearchbox': 'google',
  'com.google.android.gm': 'gmail',
  'org.telegram.messenger': 'telegram',
};

/** 유입 경로 이름을 하나로 모은다. 예전에 패키지 이름 그대로 쌓인 값도 조회할 때 같은 이름으로 합친다. */
export function normalizeSource(value: string): string {
  return ANDROID_APPS[value] ?? value;
}

/** 접속 주소에서 기본 포트를 뗀다. `example.com:443`과 `example.com`은 같은 주소다. */
export function normalizeHost(value: string): string {
  return value.replace(/:(443|80)$/, '');
}

/** 어디서 들어왔는지. 앱 이름이나 Referer의 호스트, 알 수 없으면 'direct'. */
export function sourceOf(info: RequestInfo): string {
  for (const [pattern, name] of IN_APP) if (pattern.test(info.userAgent ?? '')) return name;
  if (info.referer === undefined || !URL.canParse(info.referer)) return 'direct';
  const referrer = new URL(info.referer).hostname.toLowerCase();
  // 사이트 안에서의 이동이나 새로고침은 유입이 아니다.
  if (referrer === info.host?.toLowerCase().replace(/:\d+$/, '')) return 'direct';
  if (ANDROID_APPS[referrer] !== undefined) return ANDROID_APPS[referrer];
  for (const [pattern, name] of KNOWN_REFERRERS) if (pattern.test(referrer)) return name;
  return SAFE_NAME.test(referrer) ? normalizeSource(referrer) : 'other';
}

export interface DayReport {
  day: string;
  /** 사람이 연 페이지 수 (봇 제외). */
  visits: number;
  /** 서로 다른 방문자 수. */
  visitors: number;
  /** 한 판이라도 시작한 방문자 수. */
  players: number;
  /** 시작한 판 수. */
  sessions: number;
  /** 끝까지 해서 기록이 제출된 판 수. */
  runs: number;
  /** 그중 아이템전으로 시작한 판과 끝낸 판 (나머지는 클래식). */
  itemSessions: number;
  itemRuns: number;
  runsRejected: number;
  nicknames: number;
  /** 한 사람이 가장 많이 시작한 판 수. */
  maxSessionsPerPlayer: number;
  mobileVisitors: number;
  desktopVisitors: number;
  botVisits: number;
}

export interface StatsReport {
  days: DayReport[];
  /** 기간 전체의 유입 경로별 방문 수 (봇 제외). 많은 순, 같으면 이름 순. */
  sources: { value: string; count: number }[];
  /** 기간 전체의 접속 주소별 방문 수 (봇 제외), 많은 순. */
  hosts: { value: string; count: number }[];
}

export class Stats {
  private readonly dayFormat: Intl.DateTimeFormat;

  constructor(
    private readonly db: Db,
    private readonly now: () => number = Date.now,
    /** 하루의 경계를 정하는 시간대. */
    timeZone = 'Asia/Seoul',
  ) {
    // en-CA는 날짜를 YYYY-MM-DD로 적는다.
    this.dayFormat = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  }

  private dayOf(time: number): string {
    return this.dayFormat.format(time);
  }

  record(event: StatsEvent, info: RequestInfo): void {
    const day = this.dayOf(this.now());
    const device = deviceOf(info.userAgent);
    this.db.transaction((tx) => {
      const bump = (dimension: string, value: string): void => {
        tx.insert(statsDaily)
          .values({ day, event, dimension, value, count: 1 })
          .onConflictDoUpdate({
            target: [statsDaily.day, statsDaily.event, statsDaily.dimension, statsDaily.value],
            set: { count: sql`${statsDaily.count} + 1` },
          })
          .run();
      };
      /** 요청이 지어낼 수 있는 값은 하루에 만들 수 있는 종류를 제한한다. */
      const capped = (dimension: string, value: string): string => {
        const known = tx
          .select({ value: statsDaily.value })
          .from(statsDaily)
          .where(and(eq(statsDaily.day, day), eq(statsDaily.dimension, dimension)))
          .groupBy(statsDaily.value)
          .all();
        if (known.some((row) => row.value === value)) return value;
        return known.length < MAX_VALUES_PER_DAY ? value : 'other';
      };

      bump('all', '');
      bump('device', device);
      // 봇은 방문 수만 따로 세고, 유입 경로와 방문자 집계에는 넣지 않는다.
      if (device === 'bot') return;

      const host = normalizeHost(info.host?.toLowerCase() ?? '');
      bump('host', capped('host', SAFE_NAME.test(host) ? host : 'other'));
      if (event === 'visit') bump('source', capped('source', sourceOf(info)));
      // 모드는 서버가 확인한 값만 들어온다 (요청이 지어낼 수 없다).
      if (info.mode !== undefined && (event === 'session' || event === 'run')) bump('mode', info.mode);

      const visitor = this.visitorHash(tx, day, info);
      const column =
        event === 'visit' ? 'visits' : event === 'session' ? 'sessions' : event === 'run' ? 'runs' : null;
      tx.insert(statsVisitors)
        .values({ day, visitor, device, visits: 0, sessions: 0, runs: 0, ...(column ? { [column]: 1 } : {}) })
        .onConflictDoUpdate({
          target: [statsVisitors.day, statsVisitors.visitor],
          set: column ? { [column]: sql`${statsVisitors[column]} + 1` } : { device },
        })
        .run();
    });
  }

  private visitorHash(tx: Pick<Db, 'insert' | 'select'>, day: string, info: RequestInfo): string {
    tx.insert(statsSalts)
      .values({ day, salt: randomBytes(16).toString('hex') })
      .onConflictDoNothing()
      .run();
    const salt = tx.select().from(statsSalts).where(eq(statsSalts.day, day)).get()?.salt ?? '';
    return createHash('sha256')
      .update(`${salt}\n${info.ip}\n${info.userAgent ?? ''}`)
      .digest('hex')
      .slice(0, 32);
  }

  /** 지난 날의 소금을 지운다. 이 뒤로는 그날의 방문자 해시에서 IP를 확인할 방법이 없다. */
  cleanup(): void {
    this.db
      .delete(statsSalts)
      .where(lt(statsSalts.day, this.dayOf(this.now())))
      .run();
  }

  /** 오늘을 포함한 최근 days일. 기록이 없는 날은 빠진다. */
  report(days: number): StatsReport {
    const since = this.dayOf(this.now() - (days - 1) * 24 * 60 * 60 * 1000);
    const daily = this.db.select().from(statsDaily).where(gte(statsDaily.day, since)).all();
    const visitors = this.db.all<{
      day: string;
      visitors: number;
      players: number;
      max_sessions: number;
      mobile: number;
      desktop: number;
    }>(sql`
      SELECT day,
             COUNT(*) AS visitors,
             SUM(sessions > 0) AS players,
             MAX(sessions) AS max_sessions,
             SUM(device = 'mobile') AS mobile,
             SUM(device = 'desktop') AS desktop
      FROM stats_visitors WHERE day >= ${since} GROUP BY day
    `);

    const count = (day: string, event: string, dimension: string, value: string): number =>
      daily.find((r) => r.day === day && r.event === event && r.dimension === dimension && r.value === value)
        ?.count ?? 0;
    const humans = (day: string, event: string): number =>
      count(day, event, 'all', '') - count(day, event, 'device', 'bot');
    const totals = (dimension: string): { value: string; count: number }[] => {
      const sum = new Map<string, number>();
      for (const row of daily) {
        if (row.event !== 'visit' || row.dimension !== dimension) continue;
        // 예전 방식으로 쌓인 값(패키지 이름, 기본 포트가 붙은 주소)도 같은 이름으로 합친다.
        const value = dimension === 'host' ? normalizeHost(row.value) : normalizeSource(row.value);
        sum.set(value, (sum.get(value) ?? 0) + row.count);
      }
      return [...sum]
        .map(([value, n]) => ({ value, count: n }))
        .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
    };

    const dayList = [...new Set(daily.map((r) => r.day))].sort();
    return {
      days: dayList.map((day) => {
        const v = visitors.find((row) => row.day === day);
        return {
          day,
          visits: humans(day, 'visit'),
          visitors: v?.visitors ?? 0,
          players: v?.players ?? 0,
          sessions: humans(day, 'session'),
          runs: humans(day, 'run'),
          itemSessions: count(day, 'session', 'mode', 'item'),
          itemRuns: count(day, 'run', 'mode', 'item'),
          runsRejected: humans(day, 'run_rejected'),
          nicknames: humans(day, 'nickname'),
          maxSessionsPerPlayer: v?.max_sessions ?? 0,
          mobileVisitors: v?.mobile ?? 0,
          desktopVisitors: v?.desktop ?? 0,
          botVisits: count(day, 'visit', 'device', 'bot'),
        };
      }),
      sources: totals('source'),
      hosts: totals('host'),
    };
  }
}
