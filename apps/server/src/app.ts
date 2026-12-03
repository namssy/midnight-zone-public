import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { constants as zlib } from 'node:zlib';
import compress from '@fastify/compress';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { CONFIG, INPUT_MAX, RULESET_VERSION } from '@game/core';
import Fastify, { type FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ApiError, RankingsResponse } from './api-types.ts';
import type { Db } from './db/index.ts';
import { GameService, ServiceError } from './service.ts';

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
    .array(
      z.tuple([
        z.number().int().min(0).max(INPUT_MAX),
        z.number().int().min(1).max(CONFIG.maxTicks),
      ]),
    )
    .min(1)
    .max(CONFIG.maxTicks),
  claimedTicks: z.number().int().min(1).max(CONFIG.maxTicks),
  nickname: nicknameSchema.optional(),
});

const nicknameBodySchema = z.object({ sessionId: sessionIdSchema, nickname: nicknameSchema });

/** 링크 미리보기 크롤러는 상대 경로를 받아들이지 않으므로 이 태그들의 경로를 절대 주소로 바꾼다. */
const ABSOLUTE_META = /(<meta (?:property|name)="(?:og:url|og:image|twitter:image)" content=")(\/[^"]*")/g;
/** Host 헤더는 클라이언트가 보낸 값이라, HTML에 넣기 전에 호스트 이름 모양인지 확인한다. */
const SAFE_HOST = /^[a-z0-9.-]+(?::\d+)?$/i;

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

  // 텍스트 응답(HTML, JS, CSS, JSON)을 압축해 보낸다. 음악과 이미지는 이미 압축된 형식이라 건너뛴다.
  // 요청마다 새로 압축하므로 brotli는 속도 위주의 낮은 단계를 쓴다 (기본값 11은 큰 JS 번들에 너무 느리다).
  await app.register(compress, {
    encodings: ['br', 'gzip'],
    brotliOptions: { params: { [zlib.BROTLI_PARAM_QUALITY]: 5 } },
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

  app.post('/api/sessions', limit(30), () => service.createSession());

  app.post('/api/runs', limit(20), (request) => service.submitRun(submitSchema.parse(request.body)));

  app.put('/api/runs/:id/nickname', limit(10), (request) => {
    const { id } = runIdParamsSchema.parse(request.params);
    const body = nicknameBodySchema.parse(request.body);
    return service.setNickname(id, body.sessionId, body.nickname);
  });

  app.get(
    '/api/rankings',
    (): RankingsResponse => ({ rulesetVersion: RULESET_VERSION, entries: service.rankings() }),
  );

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
            fixedOrigin ?? (SAFE_HOST.test(request.host) ? `${request.protocol}://${request.host}` : undefined);
          const html = origin === undefined ? indexHtml : indexHtml.replace(ABSOLUTE_META, `$1${origin}$2`);
          return reply.type('text/html; charset=utf-8').header('cache-control', 'no-cache').send(html);
        });
      }
    }
    await app.register(fastifyStatic, { root: options.webDist });
  }
  app.setNotFoundHandler((_request, reply) =>
    reply.status(404).send({ error: 'not-found' } satisfies ApiError),
  );

  app.decorate('service', service);
  return app;
}

declare module 'fastify' {
  interface FastifyInstance {
    service: GameService;
  }
}
