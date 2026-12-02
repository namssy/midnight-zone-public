import { existsSync } from 'node:fs';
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
