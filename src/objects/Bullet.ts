import Phaser from 'phaser';
import { K } from '../util/platform';

export class Bullet extends Phaser.Physics.Arcade.Sprite {
  constructor(scene: Phaser.Scene, x = 0, y = 0) {
    super(scene, x, y, 'bullet');
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setDisplaySize(16 * K, 30 * K);
  }

  // Source speed 10 px/frame @60fps = 600 px/s upward, scaled by K.
  fire(x: number, y: number): void {
    this.enableBody(true, x, y, true, true);
    this.setVelocityY(-(10 * 60 * K));
  }

  kill(): void {
    this.disableBody(true, true);
  }

  preUpdate(time: number, delta: number): void {
    super.preUpdate(time, delta);
    if (this.active && this.y < -this.displayHeight) {
      this.kill();
    }
  }
}
