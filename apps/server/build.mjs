// 서버를 파일 두 개(server.js, cli.js)로 번들한다. @game/core는 TS 소스라 함께 묶고,
// 나머지 의존성은 node_modules에서 그대로 불러온다.
import { build } from 'esbuild';

await build({
  entryPoints: ['src/server.ts', 'src/cli.ts'],
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  packages: 'external',
  // packages: 'external'은 워크스페이스 패키지도 밖에 두므로 core만 다시 안으로 넣는다.
  plugins: [
    {
      name: 'bundle-core',
      setup(b) {
        b.onResolve({ filter: /^@game\/core$/ }, async (args) => {
          const resolved = await b.resolve('../../packages/core/src/index.ts', {
            kind: args.kind,
            resolveDir: import.meta.dirname,
          });
          return { path: resolved.path };
        });
      },
    },
  ],
  sourcemap: true,
});
