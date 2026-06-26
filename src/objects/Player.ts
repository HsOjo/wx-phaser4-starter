import Phaser from 'phaser';
import { K } from '../util/platform';
import type { GameScene } from '../scenes/GameScene';
import type { Bullet } from './Bullet';

export class Player extends Phaser.Physics.Arcade.Sprite {
  private dragging = false;

  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y, 'hero');
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setDisplaySize(80 * K, 80 * K);
    this.setDepth(5);

    scene.input.on('pointerdown', this.onPointerDown, this);
    scene.input.on('pointermove', this.onPointerMove, this);
    scene.input.on('pointerup', this.onPointerUp, this);
  }

  private onPointerDown(pointer: Phaser.Input.Pointer): void {
    if (!this.active) return;
    // Source hit-test: finger must land within the body expanded by deviation.
    const dev = 30 * K;
    const hw = this.displayWidth / 2 + dev;
    const hh = this.displayHeight / 2 + dev;
    if (Math.abs(pointer.x - this.x) <= hw && Math.abs(pointer.y - this.y) <= hh) {
      this.dragging = true;
      this.moveTo(pointer.x, pointer.y);
    }
  }

  private onPointerMove(pointer: Phaser.Input.Pointer): void {
    if (!this.active || !this.dragging || !pointer.isDown) return;
    this.moveTo(pointer.x, pointer.y);
  }

  private onPointerUp(): void {
    this.dragging = false;
  }

  private moveTo(px: number, py: number): void {
    const W = this.scene.scale.width;
    const H = this.scene.scale.height;
    const hw = this.displayWidth / 2;
    const hh = this.displayHeight / 2;
    this.setPosition(
      Phaser.Math.Clamp(px, hw, W - hw),
      Phaser.Math.Clamp(py, hh, H - hh)
    );
  }

  shoot(): void {
    if (!this.active) return;
    const scene = this.scene as GameScene;
    const bullet = scene.bullets.get() as Bullet | null;
    if (!bullet) return;
    bullet.fire(this.x, this.y - this.displayHeight / 2 - 10 * K);
    scene.audio.playShoot();
  }

  explode(): void {
    this.dragging = false;
    this.setActive(false);
    this.setVisible(false);
    if (this.body) this.body.enable = false;
    const boom = this.scene.add.sprite(this.x, this.y, 'explosion1').setDepth(6);
    boom.setDisplaySize(96 * K, 96 * K);
    boom.once('animationcomplete', () => boom.destroy());
    boom.play('explode');
  }
}
