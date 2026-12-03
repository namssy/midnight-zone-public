import { existsSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { constants as zlib } from 'node:zlib';
import compress from '@fastify/compress';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { CONFIG, GAME_MODES, INPUT_MAX, RULESET_VERSIONS } from '@game/core';
import Fastify, { type FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ApiError, RankingsResponse } from './api-types.ts';
import type { Db } from './db/index.ts';
import { GameService, ServiceError } from './service.ts';
import { Stats, type StatsEvent } from './stats.ts';

export interface AppOptions {
  db: Db;
  now?: () => number;
  /** 웹 빌드 결과물 폴더. 있으면 정적 파일로 함께 제공한다. */
  webDist?: string | undefined;
  /**
   * 사이트의 공개 주소 (예: https://example.com). 링크 미리보기 메타 태그의 절대 주소에 쓴다.
   * 없으면 요청의 프로토콜과 Host로 만든다.
   */
  publicUrl?: string | undefined;
  /**
   * 앞에 있는 리버스 프록시의 단계 수. 0이면 프록시를 믿지 않는다.
   * 단계 수만큼만 X-Forwarded-For를 믿으므로, 클라이언트가 헤더에 넣어 보낸 가짜 IP는 무시된다.
   */
  trustProxyHops?: number;
  /** 집계에서 하루의 경계를 정하는 시간대. 기본은 Asia/Seoul. */
  statsTimeZone?: string | undefined;
  /** 테스트에서는 끈다. */
  rateLimit?: boolean;
  logger?: boolean;
}

/** 닉네임: 앞뒤 공백 제거 후 2~12자, 글자·숫자·공백·밑줄·하이픈만. */
const nicknameSchema = z
  .string()
  .transform((value) => value.normalize('NFC').trim().replace(/\s+/g, ' '))
  .pipe(
    z
      .string()
      .min(2)
      .max(12)
      .regex(/^[\p{L}\p{N}_\- ]+$/u),
  );

const sessionIdSchema = z.string().min(1).max(64);

const submitSchema = z.object({
  sessionId: sessionIdSchema,
  inputs: z
    .array(z.tuple([z.number().int().min(0).max(INPUT_MAX), z.number().int().min(1).max(CONFIG.maxTicks)]))
    .min(1)
    .max(CONFIG.maxTicks),
  claimedTicks: z.number().int().min(1).max(CONFIG.maxTicks),
  nickname: nicknameSchema.optional(),
});

const modeSchema = z.enum(GAME_MODES);
/** 본문 없이 보내는 예전 클라이언트도 받는다. mode가 없으면 클래식이다. */
const sessionBodySchema = z.object({ mode: modeSchema.optional() }).nullish();
const rankingsQuerySchema = z.object({ mode: modeSchema.optional() });

const nicknameBodySchema = z.object({ sessionId: sessionIdSchema, nickname: nicknameSchema });

/** 링크 미리보기 크롤러는 상대 경로를 받아들이지 않으므로 이 태그들의 경로를 절대 주소로 바꾼다. */
const ABSOLUTE_META = /(<meta (?:property|name)="(?:og:url|og:image|twitter:image)" content=")(\/[^"]*")/g;
/** Host 헤더는 클라이언트가 보낸 값이라, HTML에 넣기 전에 호스트 이름 모양인지 확인한다. */
const SAFE_HOST = /^[a-z0-9.-]+(?::\d+)?$/i;

/**
 * 모든 응답에 붙이는 보안 헤더. HSTS는 HTTPS를 끝내는 리버스 프록시가 붙인다.
 * CSP: 같은 출처의 파일만 허용한다. Phaser가 받은 이미지를 blob 주소로 그리고,
 * 조이스틱과 Phaser가 요소에 style을 직접 쓰므로 그 둘만 풀어 둔다.
 */
const SECURITY_HEADERS: Record<string, string> = {
  'content-security-policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "connect-src 'self' data: blob:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'cross-origin-opener-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
};

/** 없는 주소로 들어온 사람에게 보여 줄 페이지. API가 아닌 경로에만 쓴다. */
const NOT_FOUND_HTML = `<!doctype html>
<html lang="ko">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>페이지를 찾을 수 없습니다 · Midnight Zone</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#050b14;color:#dff6ff;font-family:system-ui,-apple-system,'Apple SD Gothic Neo','Noto Sans KR',sans-serif;text-align:center}
p{color:#7fa3b8}a{color:#ffe27a}
</style>
</head>
<body>
<main>
<h1>404</h1>
<p>이 깊이에는 아무것도 없습니다.</p>
<a href="/">Midnight Zone으로 돌아가기</a>
</main>
</body>
</html>
`;

/** 집계할 요청이면 그 종류. 페이지 열기, 판 시작, 기록 제출(통과와 거부), 닉네임 등록만 센다. */
function statsEventOf(method: string, route: string | undefined, status: number): StatsEvent | undefined {
  const ok = status >= 200 && status < 300;
  if (method === 'GET' && (route === '/' || route === '/index.html')) return ok ? 'visit' : undefined;
  if (method === 'POST' && route === '/api/sessions') return ok ? 'session' : undefined;
  if (method === 'POST' && route === '/api/runs') {
    if (ok) return 'run';
    // 형식이 틀린 요청과 레이트리밋은 "거부된 기록"이 아니다.
    return status === 400 || status === 429 ? undefined : 'run_rejected';
  }
  if (method === 'PUT' && route === '/api/runs/:id/nickname') return ok ? 'nickname' : undefined;
  return undefined;
}

const runIdParamsSchema = z.object({ id: z.coerce.number().int().positive() });

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const hops = options.trustProxyHops ?? 0;
  const app = Fastify({
    logger: options.logger ?? false,
    // 소켓에서부터 세어 앞의 hops단계까지만 프록시로 믿는다.
    trustProxy: hops > 0 ? (_address: string, hop: number) => hop < hops : false,
    bodyLimit: 1024 * 1024,
  });
  const service = new GameService(options.db, options.now);
  const stats = new Stats(options.db, options.now, options.statsTimeZone);

  // 쿠키 없는 집계 (stats.ts). 응답이 나간 뒤에 세고, 실패해도 요청에는 영향을 주지 않는다.
  app.addHook('onResponse', async (request, reply) => {
    const event = statsEventOf(request.method, request.routeOptions.url, reply.statusCode);
    if (event === undefined) return;
    try {
      stats.record(event, {
        ip: request.ip,
        userAgent: request.headers['user-agent'],
        host: request.host,
        referer: request.headers.referer,
        mode: request.statsMode,
      });
    } catch (error) {
      request.log.warn(error, 'stats');
    }
  });

  // 텍스트 응답(HTML, JS, CSS, JSON)을 압축해 보낸다. 음악과 이미지는 이미 압축된 형식이라 건너뛴다.
  // 요청마다 새로 압축하므로 brotli는 속도 위주의 낮은 단계를 쓴다 (기본값 11은 큰 JS 번들에 너무 느리다).
  await app.register(compress, {
    encodings: ['br', 'gzip'],
    brotliOptions: { params: { [zlib.BROTLI_PARAM_QUALITY]: 5 } },
  });

  app.addHook('onRequest', async (_request, reply) => {
    reply.headers(SECURITY_HEADERS);
  });

  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: () => {
      const error = new ServiceError('rate-limited', 429);
      return error;
    },
  });
  const limit = (max: number) =>
    options.rateLimit === false ? {} : { config: { rateLimit: { max, timeWindow: '1 minute' } } };

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ServiceError) {
      return reply.status(error.status).send({ error: error.code } satisfies ApiError);
    }
    if (error instanceof z.ZodError) {
      return reply.status(400).send({ error: 'bad-request' } satisfies ApiError);
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (status !== undefined && status >= 400 && status < 500) {
      return reply.status(status).send({ error: 'bad-request' } satisfies ApiError);
    }
    app.log.error(error);
    return reply.status(500).send({ error: 'internal' } satisfies ApiError);
  });

  // 집계에 쓸 모드. 핸들러가 서버에서 확인한 값만 적는다.
  app.decorateRequest('statsMode', undefined);

  app.post('/api/sessions', limit(30), (request) => {
    const mode = sessionBodySchema.parse(request.body)?.mode ?? 'classic';
    request.statsMode = mode;
    return service.createSession(mode);
  });

  app.post('/api/runs', limit(20), (request) => {
    // 모드는 받지 않는다. 세션에 적힌 모드로 검증하고 그 모드의 랭킹에 넣는다.
    const { mode, ...run } = service.submitRun(submitSchema.parse(request.body));
    request.statsMode = mode;
    return run;
  });

  app.put('/api/runs/:id/nickname', limit(10), (request) => {
    const { id } = runIdParamsSchema.parse(request.params);
    const body = nicknameBodySchema.parse(request.body);
    return service.setNickname(id, body.sessionId, body.nickname);
  });

  app.get('/api/rankings', (request): RankingsResponse => {
    const mode = rankingsQuerySchema.parse(request.query).mode ?? 'classic';
    return { mode, rulesetVersion: RULESET_VERSIONS[mode], entries: service.rankings(mode) };
  });

  app.get('/api/runs/:id/replay', (request) => {
    const { id } = runIdParamsSchema.parse(request.params);
    return service.replay(id);
  });

  if (options.webDist !== undefined && existsSync(options.webDist)) {
    const indexPath = join(options.webDist, 'index.html');
    if (existsSync(indexPath)) {
      const indexHtml = readFileSync(indexPath, 'utf8');
      const fixedOrigin = options.publicUrl?.replace(/\/+$/, '');
      for (const url of ['/', '/index.html']) {
        app.get(url, (request, reply) => {
          const origin =
            fixedOrigin ??
            (SAFE_HOST.test(request.host) ? `${request.protocol}://${request.host}` : undefined);
          const html = origin === undefined ? indexHtml : indexHtml.replace(ABSOLUTE_META, `$1${origin}$2`);
          return reply.type('text/html; charset=utf-8').header('cache-control', 'no-cache').send(html);
        });
      }
    }
    await app.register(fastifyStatic, {
      root: options.webDist,
      setHeaders: (reply, path) => {
        // Vite가 assets/ 아래에 내는 파일은 이름에 내용 해시가 들어 있어 바뀌지 않는다. 다시 묻지 않게 한다.
        if (path.includes(`${sep}assets${sep}`)) {
          reply.header('cache-control', 'public, max-age=31536000, immutable');
        }
      },
    });
  }
  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith('/api/') || (request.method !== 'GET' && request.method !== 'HEAD')) {
      return reply.status(404).send({ error: 'not-found' } satisfies ApiError);
    }
    return reply.status(404).type('text/html; charset=utf-8').send(NOT_FOUND_HTML);
  });

  app.decorate('service', service);
  app.decorate('stats', stats);
  return app;
}

declare module 'fastify' {
  interface FastifyRequest {
    statsMode: 'classic' | 'item' | undefined;
  }
  interface FastifyInstance {
    service: GameService;
    stats: Stats;
  }
}
