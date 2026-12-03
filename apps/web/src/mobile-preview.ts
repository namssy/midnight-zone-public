import { CONFIG, createGame, step, TICK_RATE } from '@game/core';
import Phaser from 'phaser';
import { TickClock } from './logic/clock.ts';
import { keyBit, quantizeDirection } from './logic/direction.ts';
import { GameView, RENDER_SCALE } from './render/GameView.ts';

const time = document.querySelector<HTMLElement>('#time')!;
const count = document.querySelector<HTMLElement>('#count')!;
const pause = document.querySelector<HTMLButtonElement>('#pause')!;
const overlay = document.querySelector<HTMLElement>('#overlay')!;
const message = document.querySelector<HTMLElement>('#message')!;
const proceed = document.querySelector<HTMLButtonElement>('#continue')!;
const pad = document.querySelector<HTMLElement>('#pad')!;
const ring = pad.querySelector<HTMLElement>('.ring')!;
const knob = document.querySelector<HTMLElement>('#knob')!;

const clock = new TickClock();
let state = createGame(20261202);
let view: GameView | undefined;
let mode: 'ready' | 'playing' | 'paused' | 'ended' = 'ready';
let keys = 0;
let direction = 0;
let pointer: number | undefined;

function ready(): void {
  state = createGame(20261202);
  // 시안의 첫 화면에서 두 장애물과 잠수정을 바로 볼 수 있게 한다.
  for (let i = 0; i < TICK_RATE; i++) step(state, 0);
  mode = 'ready';
  clock.reset();
  overlay.hidden = true;
  pause.disabled = true;
}

function start(): void {
  if (mode !== 'ready') return;
  state = createGame(20261202);
  mode = 'playing';
  pause.disabled = false;
}

function showOverlay(title: string, action: string): void {
  message.textContent = title;
  proceed.textContent = action;
  overlay.hidden = false;
  pause.disabled = true;
  direction = 0;
  keys = 0;
  pointer = undefined;
  knob.style.transform = '';
  proceed.focus();
}

pause.addEventListener('click', () => {
  if (mode !== 'playing') return;
  mode = 'paused';
  showOverlay('일시정지', '계속하기');
});

proceed.addEventListener('click', () => {
  if (mode === 'ended') ready();
  if (mode === 'ready') start();
  else if (mode === 'paused') {
    mode = 'playing';
    clock.reset();
    overlay.hidden = true;
    pause.disabled = false;
  }
});

function moveKnob(event: PointerEvent): void {
  if (event.pointerId !== pointer) return;
  const box = ring.getBoundingClientRect();
  const x = event.clientX - box.left - box.width / 2;
  const y = event.clientY - box.top - box.height / 2;
  const distance = Math.hypot(x, y);
  const scale = 32 / Math.max(32, distance);
  direction = quantizeDirection(x, y, Math.min(distance / 32, 1));
  knob.style.transform = `translate(${x * scale}px, ${y * scale}px)`;
  if (direction) start();
}

pad.addEventListener('pointerdown', (event) => {
  if (!view || pointer !== undefined || (mode !== 'ready' && mode !== 'playing')) return;
  pointer = event.pointerId;
  pad.setPointerCapture(pointer);
  moveKnob(event);
});
pad.addEventListener('pointermove', moveKnob);
pad.addEventListener('lostpointercapture', (event) => {
  if (event.pointerId !== pointer) return;
  pointer = undefined;
  direction = 0;
  knob.style.transform = '';
});

window.addEventListener('keydown', (event) => {
  const bit = keyBit(event.code);
  if (!view || !bit || (mode !== 'ready' && mode !== 'playing')) return;
  event.preventDefault();
  keys |= bit;
  start();
});
window.addEventListener('keyup', (event) => {
  keys &= ~keyBit(event.code);
});
window.addEventListener('blur', () => pause.click());

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'preview-game',
  width: CONFIG.width * RENDER_SCALE,
  height: CONFIG.height * RENDER_SCALE,
  pixelArt: true,
  scene: {
    preload(this: Phaser.Scene) {
      GameView.preload(this);
    },
    create(this: Phaser.Scene) {
      view = new GameView(this);
      ready();
    },
    update(_time: number, delta: number) {
      if (mode === 'playing') {
        const ticks = clock.advance(delta);
        for (let i = 0; i < ticks && !state.dead; i++) step(state, keys | direction);
        if (state.dead) {
          mode = 'ended';
          showOverlay(`${(state.tick / TICK_RATE).toFixed(2)}초 생존`, '다시 시작');
        }
      }
      view?.draw(state);
      time.textContent = (mode === 'ready' ? 0 : state.tick / TICK_RATE).toFixed(2);
      count.textContent = String(
        state.bullets.filter(({ x, y }) => x >= 0 && x < CONFIG.width && y >= 0 && y < CONFIG.height).length,
      );
    },
  },
});
