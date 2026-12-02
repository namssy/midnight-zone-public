export { CONFIG, RULESET_VERSION, TICK_RATE } from './config.ts';
export {
  INPUT_DOWN,
  INPUT_LEFT,
  INPUT_MAX,
  INPUT_RIGHT,
  INPUT_UP,
  InputRecorder,
  encodeRle,
  rleTickCount,
  validateRle,
} from './input.ts';
export type { InputRle, InputRun } from './input.ts';
export { BULLET_AIMED, BULLET_FAST, createGame, hashState, step, targetBulletCount } from './sim.ts';
export type { Bullet, BulletKind, GameEvent, GameState } from './sim.ts';
export { simulateReplay } from './replay.ts';
export type { Replay, ReplayResult } from './replay.ts';
