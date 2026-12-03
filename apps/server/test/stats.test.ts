import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGame, encodeRle, step, TICK_RATE } from '@game/core';
import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SessionResponse } from '../src/api-types.ts';
import { buildApp } from '../src/app.ts';
import { type Db, openDb } from '../src/db/index.ts';
import { deviceOf, sourceOf } from '../src/stats.ts';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const INSTAGRAM = `${IPHONE} Instagram 350.0.0.0`;
const MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
const CRAWLER = 'facebookexternalhit/1.1';

// 2026-12-03 12:00 KST
const NOON_KST = Date.UTC(2026, 11, 3, 3, 0, 0);
const HOUR = 60 * 60 * 1000;

let db: Db;
let app: FastifyInstance;
let webDist: string;
let now: number;

beforeEach(async () => {
  db = openDb(':memory:');
  now = NOON_KST;
  webDist = mkdtempSync(join(tmpdir(), 'web-dist-'));
  writeFileSync(join(webDist, 'index.html'), '<!doctype html>');
  app = await buildApp({ db, now: () => now, webDist, rateLimit: false });
});

afterEach(async () => {
  await app.close();
  rmSync(webDist, { recursive: true });
});

interface Client {
  ip: string;
  userAgent: string;
  host?: string;
  referer?: string;
}

const headers = (client: Client): Record<string, string> => ({
  'user-agent': client.userAgent,
  host: client.host ?? 'game.example.com',
  ...(client.referer === undefined ? {} : { referer: client.referer }),
});

const visit = (client: Client) =>
  app.inject({ method: 'GET', url: '/', remoteAddress: client.ip, headers: headers(client) });

/** 판을 시작하고, 가만히 있다가 맞을 때까지 플레이한 뒤 제출한다. */
async function play(
  client: Client,
  options: { finish?: boolean; tamper?: boolean; mode?: 'classic' | 'item' } = {},
): Promise<void> {
  const session: SessionResponse = (
    await app.inject({
      method: 'POST',
      url: '/api/sessions',
      remoteAddress: client.ip,
      headers: headers(client),
      ...(options.mode === undefined ? {} : { payload: { mode: options.mode } }),
    })
  ).json();
  if (options.finish === false) return;
  const state = createGame(session.seed, session.mode);
  const inputs: number[] = [];
  while (!state.dead) {
    inputs.push(0);
    step(state, 0);
  }
  now += (inputs.length * 1000) / TICK_RATE + 1000;
  await app.inject({
    method: 'POST',
    url: '/api/runs',
    remoteAddress: client.ip,
    headers: headers(client),
    payload: {
      sessionId: session.sessionId,
      inputs: encodeRle(inputs),
      claimedTicks: inputs.length + (options.tamper ? 1 : 0),
    },
  });
}

const today = () => {
  const report = app.stats.report(1);
  expect(report.days).toHaveLength(1);
  return report.days[0]!;
};

describe('집계', () => {
  it('방문, 시작한 판, 끝낸 판을 세고 방문자별로 묶는다', async () => {
    const phone = { ip: '203.0.113.7', userAgent: IPHONE };
    const laptop = { ip: '198.51.100.9', userAgent: MAC };
    await visit(phone);
    await visit(phone);
    await play(phone);
    await play(phone);
    await play(phone, { finish: false }); // 하다가 나감
    await visit(laptop); // 구경만 함

    expect(today()).toMatchObject({
      visits: 3,
      visitors: 2,
      players: 1,
      sessions: 3,
      runs: 2,
      runsRejected: 0,
      maxSessionsPerPlayer: 3,
      mobileVisitors: 1,
      desktopVisitors: 1,
      botVisits: 0,
    });
  });

  it('아이템전으로 시작한 판과 끝낸 판을 따로 센다', async () => {
    const phone = { ip: '203.0.113.7', userAgent: IPHONE };
    await play(phone);
    await play(phone, { mode: 'item' });
    await play(phone, { mode: 'item', finish: false });
    await play(phone, { mode: 'item', tamper: true });
    await play({ ip: '192.0.2.1', userAgent: CRAWLER }, { mode: 'item' }); // 봇은 세지 않는다

    expect(today()).toMatchObject({ sessions: 4, runs: 2, itemSessions: 3, itemRuns: 1, runsRejected: 1 });
  });

  it('같은 IP라도 브라우저가 다르면 다른 방문자로 본다', async () => {
    await visit({ ip: '203.0.113.7', userAgent: IPHONE });
    await visit({ ip: '203.0.113.7', userAgent: MAC });
    expect(today().visitors).toBe(2);
  });

  it('검증에서 거부된 기록은 끝낸 판이 아니라 거부로 센다', async () => {
    await play({ ip: '203.0.113.7', userAgent: MAC }, { tamper: true });
    expect(today()).toMatchObject({ sessions: 1, runs: 0, runsRejected: 1 });
  });

  it('봇은 방문 수만 따로 세고 방문자와 유입 경로에는 넣지 않는다', async () => {
    await visit({ ip: '192.0.2.1', userAgent: CRAWLER });
    await visit({ ip: '192.0.2.2', userAgent: '' });
    expect(today()).toMatchObject({ visits: 0, visitors: 0, botVisits: 2 });
    expect(app.stats.report(1).sources).toEqual([]);
  });

  it('랭킹 조회나 정적 파일 요청은 세지 않는다', async () => {
    const client = { ip: '203.0.113.7', userAgent: MAC };
    await app.inject({
      method: 'GET',
      url: '/api/rankings',
      remoteAddress: client.ip,
      headers: headers(client),
    });
    await app.inject({ method: 'GET', url: '/nope', remoteAddress: client.ip, headers: headers(client) });
    expect(app.stats.report(1).days).toEqual([]);
  });

  it('유입 경로와 접속 주소별 방문 수를 낸다', async () => {
    await visit({ ip: '203.0.113.1', userAgent: INSTAGRAM, host: 'b.example.com' });
    await visit({ ip: '203.0.113.2', userAgent: INSTAGRAM, host: 'b.example.com' });
    await visit({
      ip: '203.0.113.3',
      userAgent: MAC,
      host: 'a.example.com',
      referer: 'https://github.com/x/y',
    });
    await visit({ ip: '203.0.113.4', userAgent: MAC, host: 'a.example.com' });
    const report = app.stats.report(1);
    expect(report.sources).toEqual([
      { value: 'instagram', count: 2 },
      { value: 'direct', count: 1 },
      { value: 'github', count: 1 },
    ]);
    expect(report.hosts).toEqual([
      { value: 'a.example.com', count: 2 },
      { value: 'b.example.com', count: 2 },
    ]);
  });

  it('지어낸 값으로 종류를 끝없이 늘릴 수 없다', async () => {
    for (let i = 0; i < 40; i++) {
      await visit({ ip: '203.0.113.1', userAgent: MAC, referer: `https://spam${i}.example.net/` });
    }
    const { sources } = app.stats.report(1);
    expect(sources).toHaveLength(31);
    expect(sources.find((s) => s.value === 'other')?.count).toBe(10);
  });

  it('하루의 경계는 한국 시간이다', async () => {
    const client = { ip: '203.0.113.7', userAgent: MAC };
    now = Date.UTC(2026, 11, 3, 14, 59, 0); // 12-03 23:59 KST
    await visit(client);
    now = Date.UTC(2026, 11, 3, 15, 1, 0); // 12-04 00:01 KST
    await visit(client);
    expect(app.stats.report(2).days.map((d) => [d.day, d.visits])).toEqual([
      ['2026-12-03', 1],
      ['2026-12-04', 1],
    ]);
  });
});

describe('집계가 남기는 것', () => {
  const dump = (): string =>
    JSON.stringify([
      db.all(sql`SELECT * FROM stats_daily`),
      db.all(sql`SELECT * FROM stats_visitors`),
      db.all(sql`SELECT * FROM stats_salts`),
    ]);

  it('IP와 User-Agent를 저장하지 않는다', async () => {
    await visit({ ip: '203.0.113.77', userAgent: IPHONE });
    await play({ ip: '203.0.113.77', userAgent: IPHONE });
    expect(dump()).not.toContain('203.0.113.77');
    expect(dump()).not.toContain('iPhone');
  });

  it('날이 지나면 소금을 지워 방문자 해시에서 IP를 확인할 수 없게 한다', async () => {
    await visit({ ip: '203.0.113.7', userAgent: MAC });
    const salts = () => db.all<{ day: string }>(sql`SELECT day FROM stats_salts`).map((row) => row.day);
    app.stats.cleanup();
    expect(salts()).toEqual(['2026-12-03']); // 오늘 것은 남는다

    now += 24 * HOUR;
    await visit({ ip: '203.0.113.7', userAgent: MAC });
    app.stats.cleanup();
    expect(salts()).toEqual(['2026-12-04']);
    // 소금이 달라져 같은 사람도 다른 날에는 다른 해시가 된다.
    const hashes = db
      .all<{ visitor: string }>(sql`SELECT visitor FROM stats_visitors`)
      .map((row) => row.visitor);
    expect(new Set(hashes).size).toBe(2);
  });
});

describe('이름 합치기', () => {
  it('기본 포트가 붙은 주소는 같은 주소로 센다', async () => {
    await visit({ ip: '203.0.113.1', userAgent: MAC, host: 'game.example.com' });
    await visit({ ip: '203.0.113.2', userAgent: MAC, host: 'game.example.com:443' });
    await visit({ ip: '203.0.113.3', userAgent: MAC, host: 'game.example.com:8080' });
    expect(app.stats.report(1).hosts).toEqual([
      { value: 'game.example.com', count: 2 },
      { value: 'game.example.com:8080', count: 1 },
    ]);
  });

  it('고치기 전에 쌓인 값도 조회할 때 합친다', async () => {
    await visit({ ip: '203.0.113.1', userAgent: MAC, referer: 'https://app.slack.com/' });
    db.run(sql`
      INSERT INTO stats_daily (day, event, dimension, value, count) VALUES
        ('2026-12-03', 'visit', 'source', 'com.slack', 3),
        ('2026-12-03', 'visit', 'host', 'game.example.com:443', 1)
    `);
    const report = app.stats.report(1);
    expect(report.sources).toEqual([{ value: 'slack', count: 4 }]);
    expect(report.hosts).toEqual([{ value: 'game.example.com', count: 2 }]);
  });
});

describe('분류', () => {
  it('기기', () => {
    expect(deviceOf(IPHONE)).toBe('mobile');
    expect(deviceOf('Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/140.0 Mobile Safari/537.36')).toBe(
      'mobile',
    );
    expect(deviceOf(MAC)).toBe('desktop');
    expect(deviceOf(CRAWLER)).toBe('bot');
    expect(deviceOf('Slackbot-LinkExpanding 1.0')).toBe('bot');
    expect(deviceOf(undefined)).toBe('bot');
  });

  it('유입 경로', () => {
    const from = (userAgent: string, referer?: string) =>
      sourceOf({ ip: '', userAgent, host: 'game.example.com', referer });
    expect(from(INSTAGRAM)).toBe('instagram');
    expect(from(`${IPHONE} KAKAOTALK 25.1.0`)).toBe('kakaotalk');
    expect(from(MAC, 'https://l.instagram.com/?u=x')).toBe('instagram');
    expect(from(MAC, 'https://app.slack.com/client')).toBe('slack');
    // 안드로이드 앱은 패키지 이름을 Referer로 보낸다.
    expect(from(IPHONE, 'android-app://com.slack/')).toBe('slack');
    expect(from(IPHONE, 'android-app://com.kakao.talk/')).toBe('kakaotalk');
    expect(from(IPHONE, 'android-app://com.example.reader/')).toBe('com.example.reader');
    expect(from(MAC, 'https://blog.example.org/post')).toBe('blog.example.org');
    expect(from(MAC, 'https://game.example.com/')).toBe('direct'); // 새로고침
    expect(from(MAC, 'not a url')).toBe('direct');
    expect(from(MAC)).toBe('direct');
  });
});
