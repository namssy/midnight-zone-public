/**
 * 브라우저 간 결정론 확인 (설계 10절).
 *
 * 같은 리플레이를 Node(V8), Chromium(V8), Firefox(SpiderMonkey), WebKit(JavaScriptCore)에서
 * 돌려 틱 수와 최종 상태 해시가 모두 같은지 확인한다.
 *
 *   pnpm --filter @game/core exec playwright install chromium firefox webkit   (처음 한 번)
 *   pnpm --filter @game/core determinism
 *
 * 확인하는 것:
 *   1. 골든 리플레이(test/golden/v<버전>.json, item-v<버전>.json)가 저장된 결과와 같다.
 *   2. 모드별, 시드별로 의사 난수 입력을 넣어 맞을 때까지 돌린 결과가 엔진끼리 같다.
 */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { build } from 'esbuild';
import { chromium, firefox, webkit } from 'playwright';

const bundle = await build({
  entryPoints: [new URL('../src/index.ts', import.meta.url).pathname],
  bundle: true,
  format: 'iife',
  globalName: 'Core',
  target: 'es2020',
  write: false,
});
const coreSource = bundle.outputFiles[0].text;

/** 각 엔진 안에서 실행된다. 바깥 변수를 쓰지 않는다. */
function runCases(goldens, cases) {
  const { simulateReplay, createGame, step, hashState } = Core;
  const results = [];
  for (const golden of goldens) {
    const r = simulateReplay(golden.replay);
    results.push(r.ok ? `${r.ticks}:${r.hash}` : `invalid:${r.reason}`);
  }
  for (const { seed, mode } of cases) {
    // 입력은 정수 LCG로 만든다 (엔진마다 같은 입력열). 몇 틱마다 방향을 바꾼다.
    let lcg = seed >>> 0;
    const state = createGame(seed, mode);
    let input = 0;
    while (!state.dead && state.tick < 20000) {
      if (state.tick % 7 === 0) {
        lcg = (Math.imul(lcg, 1664525) + 1013904223) >>> 0;
        input = lcg >>> 28;
      }
      step(state, input);
    }
    results.push(`${state.tick}:${hashState(state)}`);
  }
  return results;
}

const versions = JSON.parse(vm.runInNewContext(`${coreSource}; JSON.stringify(Core.RULESET_VERSIONS)`));
const readGoldens = (name) =>
  JSON.parse(readFileSync(new URL(`../test/golden/${name}`, import.meta.url), 'utf8'));
const goldens = [...readGoldens(`v${versions.classic}.json`), ...readGoldens(`item-v${versions.item}.json`)];
const seeds = [3, 1234567, -42, 0x7fffffff, -0x80000000, 20261202, 99991, 5];
const cases = ['classic', 'item'].flatMap((mode) => seeds.map((seed) => ({ seed, mode })));
const expectedGoldens = goldens.map((g) => `${g.ticks}:${g.hash}`);

const results = {
  node: vm.runInNewContext(
    `${coreSource}; (${runCases})(${JSON.stringify(goldens)}, ${JSON.stringify(cases)})`,
  ),
};
for (const [name, type] of Object.entries({ chromium, firefox, webkit })) {
  const browser = await type.launch();
  try {
    const page = await browser.newPage();
    await page.addScriptTag({ content: coreSource });
    results[name] = await page.evaluate(
      `(${runCases})(${JSON.stringify(goldens)}, ${JSON.stringify(cases)})`,
    );
    results[`${name} version`] = browser.version();
  } finally {
    await browser.close();
  }
}

let failed = false;
const engines = ['node', 'chromium', 'firefox', 'webkit'];
console.log(
  `ruleset classic v${versions.classic}, item v${versions.item} · node ${process.versions.node} (V8 ${process.versions.v8})`,
);
for (const name of engines.slice(1)) console.log(`${name} ${results[`${name} version`]}`);
console.log('');
results.node.forEach((expected, i) => {
  const c = cases[i - goldens.length];
  const label =
    i < goldens.length ? `golden #${i} ${goldens[i].replay.mode ?? 'classic'}` : `${c.mode} seed ${c.seed}`;
  const golden = i < goldens.length ? expectedGoldens[i] : expected;
  const mismatched = engines.filter((name) => results[name][i] !== golden);
  if (mismatched.length > 0) failed = true;
  console.log(
    `${mismatched.length === 0 ? 'ok  ' : 'FAIL'} ${label.padEnd(24)} ${golden}` +
      (mismatched.length === 0
        ? ''
        : `  ← 다른 엔진: ${mismatched.map((n) => `${n}=${results[n][i]}`).join(', ')}`),
  );
});
console.log(failed ? '\n결과가 엔진마다 다릅니다.' : `\n${engines.join(', ')} 모두 일치.`);
process.exit(failed ? 1 : 0);
