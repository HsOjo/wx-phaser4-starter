import Phaser from 'phaser';
import { Background } from '../objects/Background';
import { Player } from '../objects/Player';
import { Enemy } from '../objects/Enemy';
import { Bullet } from '../objects/Bullet';
import { SoundManager } from '../audio/SoundManager';
import { K, vibrate } from '../util/platform';

export class GameScene extends Phaser.Scene {
  bullets!: Phaser.Physics.Arcade.Group;
  enemies!: Phaser.Physics.Arcade.Group;
  player!: Player;
  audio!: SoundManager;

  private bg!: Background;
  private scoreText!: Phaser.GameObjects.Text;
  private score = 0;
  private isOver = false;
  private shootTimer!: Phaser.Time.TimerEvent;
  private spawnTimer!: Phaser.Time.TimerEvent;

  constructor() {
    super({ key: 'Game' });
  }

  create(): void {
    // Fields persist across scene.restart() (same instance), so reset explicitly.
    this.score = 0;
    this.isOver = false;

    const W = this.scale.width;
    const H = this.scale.height;

    this.bg = new Background(this);

    this.bullets = this.physics.add.group({
      classType: Bullet,
      maxSize: 60,
      runChildUpdate: true,
    });
    this.enemies = this.physics.add.group({
      classType: Enemy,
      runChildUpdate: true,
    });

    const playerH = 80 * K;
    this.player = new Player(this, W / 2, H - playerH / 2 - 30 * K);

    this.scoreText = this.add
      .text(10 * K, 10 * K, '0', {
        fontSize: Math.round(20 * K) + 'px',
        color: '#ffffff',
        fontFamily: 'Arial',
      })
      .setDepth(10);

    this.audio = new SoundManager(this);

    this.physics.add.overlap(this.bullets, this.enemies, (b, e) =>
      this.handleBulletHit(b as unknown as Bullet, e as unknown as Enemy)
    );
    this.physics.add.overlap(this.player, this.enemies, () => this.handlePlayerHit());

    // Source cadence: shoot every 20 frames ≈ 333ms; spawn every 30 frames ≈ 500ms.
    this.shootTimer = this.time.addEvent({
      delay: 333,
      loop: true,
      callback: () => this.player.shoot(),
    });
    this.spawnTimer = this.time.addEvent({
      delay: 500,
      loop: true,
      callback: () => this.spawnEnemy(),
    });
  }

  private spawnEnemy(): void {
    if (this.isOver) return;
    const W = this.scale.width;
    const enemyW = 60 * K;
    const enemyH = 60 * K;
    const enemy = this.enemies.get() as Enemy | null;
    if (!enemy) return;
    const x = Phaser.Math.Between(enemyW / 2, W - enemyW / 2);
    const vy = Phaser.Math.FloatBetween(3, 9) * 60 * K; // source 3~9 px/frame @60fps
    enemy.spawn(x, -enemyH, vy);
  }

  private handleBulletHit(bullet: Bullet, enemy: Enemy): void {
    if (!bullet.active || !enemy.active || enemy.dying) return;
    bullet.kill();
    enemy.explode();
    this.score++;
    this.scoreText.setText(String(this.score));
    this.audio.playBoom();
    vibrate('light');
  }

  private handlePlayerHit(): void {
    if (this.isOver) return;
    this.player.explode();
    this.audio.playBoom();
    vibrate('medium');
    this.gameOver();
  }

  private gameOver(): void {
    this.isOver = true;
    this.audio.stopBgm();
    this.shootTimer.remove();
    this.spawnTimer.remove();

    (this.enemies.getChildren() as Enemy[]).forEach((e) => e.setVelocity(0, 0));
    (this.bullets.getChildren() as Bullet[]).forEach((b) => b.setVelocity(0, 0));

    this.showGameOverUI();
  }

  private showGameOverUI(): void {
    const W = this.scale.width;
    const H = this.scale.height;
    const cx = W / 2;
    const textStyle = {
      fontSize: Math.round(20 * K) + 'px',
      color: '#ffffff',
      fontFamily: 'Arial',
    };

    // Source panel drawn at (W/2-150, H/2-100, 300x300) -> centered at H/2+50.
    this.add
      .image(cx, H / 2 + 50 * K, 'common', 'panel')
      .setDisplaySize(300 * K, 300 * K)
      .setDepth(20);

    this.add.text(cx, H / 2 - 50 * K, '游戏结束', textStyle).setOrigin(0.5).setDepth(21);
    this.add
      .text(cx, H / 2 + 30 * K, '得分: ' + this.score, textStyle)
      .setOrigin(0.5)
      .setDepth(21);

    const btn = this.add
      .image(cx, H / 2 + 100 * K, 'common', 'restartBtn')
      .setDisplaySize(120 * K, 40 * K)
      .setDepth(21)
      .setInteractive();
    this.add.text(cx, H / 2 + 100 * K, '重新开始', textStyle).setOrigin(0.5).setDepth(22);

    btn.on('pointerdown', () => this.scene.restart());
  }

  update(_time: number, delta: number): void {
    this.bg.update(delta);
  }
}
