# syntax=docker/dockerfile:1
# 웹 빌드 + 서버 빌드 → 런타임 이미지 1개 (설계 9절).
# better-sqlite3가 네이티브 모듈이라 실행할 기기와 같은 CPU 아키텍처에서 빌드해야 한다.
# 빌드 단계와 실행 단계가 같은 베이스(glibc)를 쓰므로 설치된 모듈을 그대로 옮길 수 있다.

FROM node:22-bookworm-slim AS build
WORKDIR /repo
RUN npm install -g pnpm@12.25.1

# 의존성 목록만 먼저 복사해 설치 단계를 캐시한다.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/core/package.json packages/core/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile

COPY tsconfig.base.json ./
COPY packages packages
COPY apps apps
COPY assets assets
RUN pnpm build

# 서버 실행에 필요한 것만 모은다: 번들(dist), 마이그레이션(drizzle), 운영 의존성.
RUN pnpm --filter @game/server deploy --prod --legacy /out \
 && rm -rf /out/src /out/test


FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DB_PATH=/data/game.db \
    WEB_DIST=/app/web

# 서버 코드는 dist 옆의 drizzle 폴더에서 마이그레이션을 찾는다.
WORKDIR /app/server
COPY --from=build /out ./
COPY --from=build /repo/apps/web/dist /app/web

RUN mkdir /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/rankings').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

CMD ["node", "dist/server.js"]
