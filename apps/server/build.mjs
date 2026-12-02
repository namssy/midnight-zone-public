// 서버를 파일 두 개(server.js, cli.js)로 번들한다.
// @game/core(TS 소스)와 그 의존성(pure-rand)은 함께 묶고,
// 서버가 직접 의존하는 패키지는 node_modules에서 그대로 불러온다.
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const { dependencies } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const external = Object.keys(dependencies)
  .filter((name) => name !== '@game/core')
  .flatMap((name) => [name, `${name}/*`]);

await build({
  entryPoints: ['src/server.ts', 'src/cli.ts'],
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  external,
  sourcemap: true,
});
