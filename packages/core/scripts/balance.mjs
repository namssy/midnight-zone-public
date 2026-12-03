/**
 * 난이도 조정용: 전략별 생존 시간(초) 분포를 잰다.
 *
 *   pnpm --filter @game/core balance
 *   pnpm --filter @game/core balance '{"bullet":{"aimError":32},"spawn":{"initialCount":30}}'
 *
 *   pnpm --filter @game/core balance --item
 *   pnpm --filter @game/core balance --item '{"spawn":{"hardTicksPerExtra":20},"shield":{"max":2}}'
 *
 * 인자로 CONFIG 일부를 덮어써서 수치를 바꿨을 때의 결과를 미리 볼 수 있다.
 * --item을 붙이면 아이템전을 재고, 덮어쓰는 대상도 ITEM_CONFIG가 된다.
 * 실제로 수치를 바꾸면 그 모드의 규칙 버전을 올리고 골든 리플레이를 다시 만든다.
 *
 * 아이템전의 통과 기준 (docs/design-item-mode.md 5.3절):
 * "느린 봇 + 아이템"의 하위 10%가 40초 이상, 평균이 55~65초.
 */

import vm from 'node:vm';
import { build } from 'esbuild';

const args = process.argv.slice(2);
const itemMode = args.includes('--item');
const override = JSON.parse(args.find((a) => !a.startsWith('--')) ?? '{}');
const out = await build({
  entryPoints: [new URL('../src/index.ts', import.meta.url).pathname],
  bundle: true,
  format: 'iife',
  globalName: 'Core',
  write: false,
});
const Core = vm.runInNewContext(`${out.outputFiles[0].text}; Core`);
const { CONFIG, ITEM_CONFIG, createGame, step } = Core;
const target = itemMode ? ITEM_CONFIG : CONFIG;
for (const [group, values] of Object.entries(override)) {
  if (typeof values === 'object' && values !== null) Object.assign(target[group], values);
  else target[group] = values;
}

const idle = () => 0;
// 빙빙 돌기: 화면 가운데 근처에서 8방향을 차례로 돈다.
const circle = (period) => (s) => [8, 10, 2, 6, 4, 5, 1, 9][Math.floor(s.tick / period) % 8];
// 회피 봇: 몇 틱 앞을 보고 총알에서 가장 먼 입력을 고른다 (사람보다 반응이 빠르다).
const CAND = [0, 1, 2, 4, 8, 5, 9, 6, 10];
// seek가 0보다 크면 화면의 아이템 쪽으로 끌린다. 총알이 충분히 멀 때만 아이템을 우선한다.
const SAFE = 45 * 45;
const bot =
  (look, seek = 0) =>
  (s) => {
    let best = 0,
      bestScore = -Infinity;
    for (const input of CAND) {
      const dx = (input & 8 ? 1 : 0) - (input & 4 ? 1 : 0),
        dy = (input & 2 ? 1 : 0) - (input & 1 ? 1 : 0);
      const sp = dx && dy ? CONFIG.player.speed * Math.SQRT1_2 : CONFIG.player.speed;
      let score = Infinity;
      for (const t of look) {
        const px = Math.min(CONFIG.width - 20, Math.max(20, s.player.x + dx * sp * t));
        const py = Math.min(CONFIG.height - 20, Math.max(20, s.player.y + dy * sp * t));
        for (const b of s.bullets) {
          const ex = b.x + b.vx * t - px,
            ey = b.y + b.vy * t - py;
          const d = ex * ex + ey * ey;
          if (d < score) score = d;
        }
        const cx = px - CONFIG.width / 2,
          cy = py - CONFIG.height / 2;
        score -= (cx * cx + cy * cy) * 0.002;
        const pickup = seek > 0 ? s.items?.pickup : null;
        if (pickup) {
          if (score > SAFE) score = SAFE;
          score -= Math.hypot(pickup.x - px, pickup.y - py) * seek;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        best = input;
      }
    }
    return best;
  };
// 사람에 가까운 봇: 반응이 늦다 (12틱=0.2초마다만 판단을 바꾼다).
const slowBot = (every, seek = 0) => {
  const f = bot([6, 12, 20], seek);
  let cur = 0;
  return (s) => {
    if (s.tick % every === 0) cur = f(s);
    return cur;
  };
};

function run(policyFactory, seeds, cap = 60 * 600) {
  const t = [];
  for (let seed = 1; seed <= seeds; seed++) {
    const s = createGame(seed * 7919, itemMode ? 'item' : 'classic'),
      p = policyFactory();
    while (!s.dead && s.tick < cap) step(s, p(s));
    t.push(s.tick / 60);
  }
  t.sort((a, b) => a - b);
  const q = (f) => t[Math.floor((t.length - 1) * f)].toFixed(1);
  const mean = (t.reduce((a, b) => a + b, 0) / t.length).toFixed(1);
  return `p10 ${q(0.1)}  중앙 ${q(0.5)}  평균 ${mean}  p90 ${q(0.9)}  최대 ${q(1)}`;
}
console.log(itemMode ? '아이템전' : '클래식', JSON.stringify(override));
if (itemMode) {
  console.log(
    '느린 봇 + 아이템',
    run(() => slowBot(12, 6), 200),
  );
  console.log(
    '느린 봇 (아이템 무시)',
    run(() => slowBot(12), 100),
  );
  console.log(
    '더 느린 봇 0.3s + 아이템',
    run(() => slowBot(18, 6), 200),
  );
}
console.log(
  '가만히     ',
  run(() => idle, 300),
);
console.log(
  '빙빙(느리게)',
  run(() => circle(30), 300),
);
console.log(
  '빙빙(빠르게)',
  run(() => circle(8), 300),
);
console.log(
  '느린 봇 0.2s',
  run(() => slowBot(12), 60),
);
console.log(
  '빠른 봇     ',
  run(() => bot([4, 8, 14]), 40),
);
