import Phaser from 'phaser';
import { K } from '../util/platform';

// Infinite vertical scroll backdrop matching the source game's background.js:
// the 512x512 bg is stretched to fill the whole screen (W x H) and two stacked
// copies scroll down in relay — copy `b` reveals the top `top` pixels, copy `a`
// fills the rest above it. When `top` passes one screen height it wraps, so the
// seam is never visible. This replaces a TileSprite, which repeated the texture
// at its native size (a grid of small tiles) instead of one stretched image.
export class Background {
  private a: Phaser.GameObjects.Image;
  private b: Phaser.GameObjects.Image;
  private h: number;
  private top = 0;

  constructor(scene: Phaser.Scene) {
    const W = scene.scale.width;
    const H = scene.scale.height;
    this.h = H;
    this.a = this.makeLayer(scene, W, H);
    this.b = this.makeLayer(scene, W, H);
    this.layout();
  }

  private makeLayer(scene: Phaser.Scene, w: number, h: number): Phaser.GameObjects.Image {
    return scene.add.image(0, 0, 'bg').setOrigin(0, 0).setDisplaySize(w, h).setDepth(-10);
  }

  // Source scrolled 2 px/frame @60fps = 120 px/s, scaled by K into design space.
  update(dt: number): void {
    this.top += 120 * K * (dt / 1000);
    if (this.top >= this.h) this.top -= this.h;
    this.layout();
  }

  private layout(): void {
    this.b.y = this.top;
    this.a.y = this.top - this.h;
  }
}
