import { resolve } from 'node:path';
import { buildApp } from './app.ts';
import { openDb } from './db/index.ts';
import { LIMITS } from './limits.ts';
import { DEFAULT_WEB_DIST } from './paths.ts';

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '0.0.0.0';
const dbPath = resolve(process.env.DB_PATH ?? './data/game.db');

const app = await buildApp({
  db: openDb(dbPath),
  webDist: process.env.WEB_DIST ?? DEFAULT_WEB_DIST,
  // 리버스 프록시 뒤에서만 켠다. 직접 노출된 상태에서 켜면 IP를 속일 수 있다.
  trustProxy: process.env.TRUST_PROXY === 'true',
  logger: true,
});

app.service.cleanup();
const cleanupTimer = setInterval(() => app.service.cleanup(), LIMITS.cleanupIntervalMs);
cleanupTimer.unref();

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}

await app.listen({ port, host });
