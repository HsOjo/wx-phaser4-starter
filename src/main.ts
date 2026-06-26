import Phaser from 'phaser';
import { BootScene } from './scenes/BootScene';
import { GameScene } from './scenes/GameScene';
import { isWechatMiniGame } from './util/platform';

function getCanvas(): HTMLCanvasElement {
  if (isWechatMiniGame()) {
    const canvas = document?.getElementById?.('game') as HTMLCanvasElement | null;
    if (canvas) return canvas;

    const cvs = document.createElement('canvas');
    cvs.id = 'game';
    return cvs;
  }

  const existing = document.getElementById('game') as HTMLCanvasElement | null;
  if (existing) return existing;

  const cvs = document.createElement('canvas');
  cvs.id = 'game';
  document.body.appendChild(cvs);
  return cvs;
}

function getGameSize(): { width: number; height: number } {
  if (isWechatMiniGame()) {
    const info =
      typeof wx.getWindowInfo === 'function'
        ? wx.getWindowInfo()
        : wx.getSystemInfoSync();
    return { width: info.windowWidth, height: info.windowHeight };
  }
  return { width: window.innerWidth, height: window.innerHeight };
}

// Fixed design resolution. The whole game is authored in these coordinates;
// every device renders the same logical layout, so font sizes and positions
// stay identical across screens and pixel ratios.
//
// This is also the canvas drawing-buffer width (the render resolution). Keep it
// >= the physical width of target devices so the buffer is down-sampled (crisp)
// rather than up-scaled (blurry); 1280 covers phones and the WeChat simulator.
// Larger screens (e.g. desktop browsers) soften slightly — the inherent
// trade-off of a fixed design resolution.
const DESIGN_WIDTH = 1280;

const { width: screenW, height: screenH } = getGameSize();
const DESIGN_HEIGHT = Math.round(DESIGN_WIDTH * (screenH / screenW));
const canvas = getCanvas();

// Phaser's Scale Manager auto modes (FIT / WIDTH_CONTROLS_HEIGHT) measure the
// DOM parent and attach window resize listeners, which the WeChat runtime can't
// satisfy and which black-screens the game. Stay in NONE mode and size things
// ourselves: the buffer is the design resolution, and the browser canvas is
// stretched to fill the viewport via CSS. The WeChat screen canvas stretches the
// buffer fullscreen on its own (matching design aspect = device aspect avoids
// distortion).
if (!isWechatMiniGame()) {
  canvas.style.width = `${screenW}px`;
  canvas.style.height = `${screenH}px`;
}

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.CANVAS,
  canvas,
  width: DESIGN_WIDTH,
  height: DESIGN_HEIGHT,
  backgroundColor: '#808080',
  // Force-enable touch: Phaser's auto-detection relies on navigator
  // maxTouchPoints, which the WeChat runtime may not report reliably.
  // activePointers sets how many concurrent touches are tracked (default 1).
  input: { touch: true, activePointers: 10 },
  scale: { mode: Phaser.Scale.NONE },
  // Route all audio through HTML5 Audio so the WeChat adapter's AudioPolyfill
  // handles it uniformly across browser / simulator / device.
  audio: { disableWebAudio: true },
  // Arcade physics is used only for overlap-based collision (no gravity).
  physics: { default: 'arcade', arcade: { debug: false } },
  scene: [BootScene, GameScene],
};

new Phaser.Game(config);
