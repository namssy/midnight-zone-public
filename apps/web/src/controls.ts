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
  const joystick = nipplejs.create({
    zone: document.getElementById('pad')!,
    mode: 'dynamic',
    size: 120,
    color: 'white',
    fadeTime: 100,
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
