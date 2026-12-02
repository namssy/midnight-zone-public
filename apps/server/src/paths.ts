import { fileURLToPath } from 'node:url';

// 이 파일은 src/ 바로 아래에, 번들 결과는 dist/ 바로 아래에 있다.
// 두 경우 모두 한 단계 위가 apps/server다.
export const MIGRATIONS_DIR = fileURLToPath(new URL('../drizzle', import.meta.url));
export const DEFAULT_WEB_DIST = fileURLToPath(new URL('../../web/dist', import.meta.url));
