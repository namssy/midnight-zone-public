/** 키보드와 가상 조이스틱을 같은 4비트 입력으로 합친다 (설계 7.4절). */
import nipplejs from 'nipplejs';
import { keyBit, quantizeDirection } from './logic/direction.ts';

let keyboardBits = 0;
let joystickBits = 0;

export function isTouchDevice(): boolean {
  return window.matchMedia('(pointer: coarse)').matches;
}

export function initControls(): void {
  window.addEventListener('keydown', (event) => {
    const bit = keyBit(event.code);
    if (bit === 0 || event.target instanceof HTMLInputElement) return;
    keyboardBits |= bit;
    event.preventDefault();
  });
  window.addEventListener('keyup', (event) => {
    keyboardBits &= ~keyBit(event.code);
  });
  // 포커스를 잃으면 keyup을 받지 못한다. 눌린 채로 남지 않게 지운다.
  window.addEventListener('blur', () => {
    keyboardBits = 0;
  });

  if (!isTouchDevice()) return;
  document.body.classList.add('touch');
  createJoystick();
  // 고정형 조이스틱은 만들 때의 영역 크기로 자리를 잡는다. 화면이 돌거나 크기가 바뀌면 다시 만든다.
  let timer: number | undefined;
  window.addEventListener('resize', () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(createJoystick, 150);
  });
}

let joystick: ReturnType<typeof nipplejs.create> | undefined;

/** 조이스틱 영역(#pad) 가운데에 고정형 조이스틱을 둔다. 영역 어디를 눌러도 가운데 기준으로 방향을 읽는다. */
function createJoystick(): void {
  joystick?.destroy();
  joystickBits = 0;
  joystick = nipplejs.create({
    zone: document.getElementById('pad')!,
    mode: 'static',
    position: { left: '50%', top: '50%' },
    size: 128,
    restOpacity: 1,
    fadeTime: 0,
  });
  joystick.on('move', (event) => {
    const { vector, force } = event.data;
    // nipplejs는 위쪽이 +y, 게임은 아래쪽이 +y다.
    joystickBits = quantizeDirection(vector.x, -vector.y, Math.min(1, force));
  });
  joystick.on('end', () => {
    joystickBits = 0;
  });
}

/** 지금 이 순간의 입력 4비트. */
export function readInput(): number {
  return keyboardBits | joystickBits;
}
