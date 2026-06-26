import Phaser from 'phaser';
import { patchPhaserForWechat } from '../wechat/patchPhaserForWechat';
import { isWechatMiniGame, getScreenSize } from '../util/platform';

const IMAGES: Array<[string, string]> = [
  ['bg', 'images/bg.jpg'],
  ['hero', 'images/hero.png'],
  ['enemy', 'images/enemy.png'],
  ['bullet', 'images/bullet.png'],
  ['common', 'images/Common.png'],
];
for (let i = 1; i <= 19; i++) {
  IMAGES.push(['explosion' + i, 'images/explosion' + i + '.png']);
}

export class BootScene extends Phaser.Scene {
  constructor() {
    super({ key: 'Boot' });
  }

  preload(): void {
    // Phaser 4's loader fetches EVERY file (images included) via XMLHttpRequest,
    // which the WeChat adapter doesn't provide — so on WeChat we skip the loader
    // entirely and inject textures manually in create() through new Image()
    // (the adapter's ImagePolyfill -> wx.createImage). Audio likewise bypasses
    // the loader (SoundManager uses wx.createInnerAudioContext).
    if (isWechatMiniGame()) return;
    for (const [key, url] of IMAGES) {
      this.load.image(key, url);
    }
    this.load.audio('bgm', 'audio/bgm.mp3');
    this.load.audio('shoot', 'audio/bullet.mp3');
    this.load.audio('boom', 'audio/boom.mp3');
  }

  create(): void {
    if (isWechatMiniGame()) {
      // Compute the screen size here rather than reading it from the game
      // registry: in the WeChat runtime a value set on the registry in main.ts
      // did NOT survive to this point (it read back undefined), which silently
      // skipped the patch and left the simulator loop frozen. getScreenSize() is
      // deterministic, so this matches the size main.ts used.
      patchPhaserForWechat(this.game, getScreenSize());
      this.loadImagesViaWx(() => this.finishBoot());
    } else {
      this.finishBoot();
    }
  }

  // Manual image load for WeChat (Phaser's loader can't run — no XMLHttpRequest).
  // wx.createImage() DOES decode packaged assets in both the DevTools simulator
  // and on-device, but its onload/onerror events never fire in the simulator
  // realm (same dead-callback family as setTimeout here). So instead of waiting
  // for onload, poll the image's width on the game clock: once width > 0 the
  // pixels are ready and we add the raw wx image as a texture (the adapter's
  // patched drawImage accepts it directly). Anything still unloaded after the
  // cap gets a solid-color placeholder so boot never deadlocks.
  private loadImagesViaWx(done: () => void): void {
    const pending = IMAGES.map(([key, url]) => {
      const img = wx.createImage();
      img.src = url;
      return { key, img };
    });

    const POLL_MS = 100;
    const MAX_MS = 5000;
    let elapsed = 0;

    const tick = (): void => {
      for (let i = pending.length - 1; i >= 0; i--) {
        const { key, img } = pending[i];
        if (img.width > 0 && img.height > 0) {
          if (!this.textures.exists(key)) {
            this.textures.addImage(key, img as unknown as HTMLImageElement);
          }
          pending.splice(i, 1);
        }
      }
      if (pending.length === 0) {
        done();
        return;
      }
      elapsed += POLL_MS;
      if (elapsed >= MAX_MS) {
        for (const { key } of pending) {
          if (!this.textures.exists(key)) this.makePlaceholder(key);
        }
        done();
        return;
      }
      this.time.delayedCall(POLL_MS, tick);
    };

    this.time.delayedCall(POLL_MS, tick);
  }

  // Solid-color stand-in texture, keyed by role color. 256x256 so the Common.png
  // sub-frame rects (panel 119x108, restartBtn at x=120) still fit when 'common'
  // falls back to a placeholder.
  private makePlaceholder(key: string): void {
    if (this.textures.exists(key)) return;
    const color =
      key === 'bg' ? 0x102030
        : key === 'hero' ? 0x33cc66
          : key === 'enemy' ? 0xcc3333
            : key === 'bullet' ? 0xffcc00
              : key === 'common' ? 0x445566
                : 0xff8800; // explosion frames
    const g = this.make.graphics();
    g.fillStyle(color, 1);
    g.fillRect(0, 0, 256, 256);
    g.generateTexture(key, 256, 256);
    g.destroy();
  }

  private finishBoot(): void {
    // Register the two UI sub-frames packed into Common.png (rects from the
    // source gameinfo.js): the game-over panel and the restart button.
    const common = this.textures.get('common');
    common.add('panel', 0, 0, 0, 119, 108);
    common.add('restartBtn', 0, 120, 6, 39, 24);

    // 19 separate textures -> one animation; @60fps ≈ 0.32s, matching the source.
    this.anims.create({
      key: 'explode',
      frames: Array.from({ length: 19 }, (_, i) => ({ key: 'explosion' + (i + 1) })),
      frameRate: 60,
      hideOnComplete: true,
    });

    this.scene.start('Game');
  }
}
