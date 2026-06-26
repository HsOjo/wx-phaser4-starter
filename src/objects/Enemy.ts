import Phaser from 'phaser';
import { K } from '../util/platform';

export class Enemy extends Phaser.Physics.Arcade.Sprite {
  // True from explode() until the next spawn(), so a second bullet landing in
  // the same frame can't re-trigger the death animation or double-count score.
  dying = false;

  constructor(scene: Phaser.Scene, x = 0, y = 0) {
    super(scene, x, y, 'enemy');
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setDisplaySize(60 * K, 60 * K);
  }

  spawn(x: number, y: number, vy: number): void {
    this.dying = false;
    this.enableBody(true, x, y, true, true);
    this.setTexture('enemy');
    this.setDisplaySize(60 * K, 60 * K);
    this.setVelocity(0, vy);
  }

  kill(): void {
    this.disableBody(true, true);
  }

  explode(): void {
    this.dying = true;
    this.setVelocity(0, 0);
    if (this.body) this.body.enable = false;
    this.once('animationcomplete', () => this.kill());
    this.play('explode');
  }

  preUpdate(time: number, delta: number): void {
    super.preUpdate(time, delta);
    if (this.active && !this.dying && this.y > this.scene.scale.height + this.displayHeight) {
      this.kill();
    }
  }
}
