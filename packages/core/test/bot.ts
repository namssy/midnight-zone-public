/**
 * 테스트용 회피 봇. 골든 리플레이를 만들 때만 쓴다 (규칙의 일부가 아니다).
 * 9가지 입력 각각에 대해 몇 틱 앞을 내다보고 총알과 가장 멀어지는 입력을 고른다.
 */
import { CONFIG, type GameState } from '../src/index.ts';

const CANDIDATES = [0, 1, 2, 4, 8, 5, 9, 6, 10];
const LOOKAHEAD = [4, 8, 14];

/** 총알이 이만큼 멀면 충분히 안전하다고 보고 아이템을 우선한다 (거리 제곱). */
const SAFE = 45 * 45;

/** seek가 0보다 크면 화면의 아이템 쪽으로 끌린다 (아이템전의 골든 리플레이용). */
export function botInput(state: GameState, seek = 0): number {
  const { speed } = CONFIG.player;
  let best = 0;
  let bestScore = -Infinity;
  for (const input of CANDIDATES) {
    const dx = (input & 8 ? 1 : 0) - (input & 4 ? 1 : 0);
    const dy = (input & 2 ? 1 : 0) - (input & 1 ? 1 : 0);
    const scale = dx !== 0 && dy !== 0 ? speed * Math.SQRT1_2 : speed;
    let score = Infinity;
    for (const t of LOOKAHEAD) {
      const px = Math.min(CONFIG.width - 20, Math.max(20, state.player.x + dx * scale * t));
      const py = Math.min(CONFIG.height - 20, Math.max(20, state.player.y + dy * scale * t));
      for (const b of state.bullets) {
        const ex = b.x + b.vx * t - px;
        const ey = b.y + b.vy * t - py;
        const d = ex * ex + ey * ey;
        if (d < score) score = d;
      }
      // 가운데 쪽을 조금 선호한다.
      const cx = px - CONFIG.width / 2;
      const cy = py - CONFIG.height / 2;
      score -= (cx * cx + cy * cy) * 0.002;
      const pickup = seek > 0 ? state.items?.pickup : null;
      if (pickup) {
        if (score > SAFE) score = SAFE;
        const ix = pickup.x - px;
        const iy = pickup.y - py;
        score -= Math.sqrt(ix * ix + iy * iy) * seek;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = input;
    }
  }
  return best;
}
