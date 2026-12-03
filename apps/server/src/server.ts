import { resolve } from 'node:path';
import { buildApp } from './app.ts';
import { openDb } from './db/index.ts';
import { LIMITS } from './limits.ts';
import { DEFAULT_WEB_DIST } from './paths.ts';

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '0.0.0.0';
const dbPath = resolve(process.env.DB_PATH ?? './data/game.db');

/** TRUST_PROXY: 비었거나 'false'면 0, 'true'면 1단계, 숫자면 그 단계 수. */
function trustProxyHops(value: string | undefined): number {
  if (value === undefined || value === '' || value === 'false') return 0;
  if (value === 'true') return 1;
  const hops = Number(value);
  if (!Number.isInteger(hops) || hops < 0) throw new Error(`TRUST_PROXY 값이 올바르지 않습니다: ${value}`);
  return hops;
}

/** PUBLIC_URL: 비었으면 쓰지 않는다. 메타 태그에 그대로 들어가므로 http(s) 주소만 받는다. */
function publicUrl(value: string | undefined): string | undefined {
  if (value === undefined || value === '') return undefined;
  if (!URL.canParse(value) || !/^https?:$/.test(new URL(value).protocol)) {
    throw new Error(`PUBLIC_URL 값이 올바르지 않습니다: ${value}`);
  }
  return new URL(value).origin;
}

const app = await buildApp({
  db: openDb(dbPath),
  webDist: process.env.WEB_DIST ?? DEFAULT_WEB_DIST,
  publicUrl: publicUrl(process.env.PUBLIC_URL),
  statsTimeZone: process.env.STATS_TIMEZONE || undefined,
  // 리버스 프록시 뒤에서만 켠다 (프록시 단계 수). 직접 노출된 상태에서 켜면 IP를 속일 수 있다.
  trustProxyHops: trustProxyHops(process.env.TRUST_PROXY),
  logger: true,
});

const cleanup = (): void => {
  app.service.cleanup();
  app.stats.cleanup();
};
cleanup();
const cleanupTimer = setInterval(cleanup, LIMITS.cleanupIntervalMs);
cleanupTimer.unref();

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}

await app.listen({ port, host });
