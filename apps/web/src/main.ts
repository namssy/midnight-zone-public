import { CONFIG } from '@game/core';
import Phaser from 'phaser';
import { initControls } from './controls.ts';
import { music } from './music.ts';
import { RENDER_SCALE } from './render/GameView.ts';
import { GameOverScene } from './scenes/GameOverScene.ts';
import { PlayScene } from './scenes/PlayScene.ts';
import { RankingScene } from './scenes/RankingScene.ts';
import { ReplayScene } from './scenes/ReplayScene.ts';
import { TitleScene } from './scenes/TitleScene.ts';
import { unlockAudioOnFirstGesture } from './sfx.ts';

initControls();
unlockAudioOnFirstGesture();
music.init();

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#05060d',
  pixelArt: true,
  banner: false,
  // 입력은 직접 받고(controls.ts), 소리는 ZzFX로 낸다.
  input: { keyboard: false, mouse: false, touch: false, gamepad: false },
  audio: { noAudio: true },
  scale: {
    mode: Phaser.Scale.FIT,
    width: CONFIG.width * RENDER_SCALE,
    height: CONFIG.height * RENDER_SCALE,
  },
  scene: [TitleScene, PlayScene, GameOverScene, RankingScene, ReplayScene],
});
