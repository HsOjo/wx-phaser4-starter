import Phaser from 'phaser';
import { isWechatMiniGame } from '../util/platform';

// Two backends behind one interface:
//   - Browser / real builds with XHR: Phaser's HTML5 Audio (preloaded keys).
//   - WeChat Mini Game: wx.createInnerAudioContext(), because the WeChat adapter
//     exposes no XMLHttpRequest, so Phaser's audio loader throws on that runtime.
//     Audio is therefore NOT preloaded on WeChat (see BootScene.preload).
//
// bgm is a registry singleton either way, so scene.restart() reuses the one
// looping track instead of stacking a second.
export class SoundManager {
  private scene: Phaser.Scene;
  private wechat: boolean;
  private bgm?: Phaser.Sound.BaseSound;
  private wxBgm?: WxMiniGameInnerAudioContext;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    this.wechat = isWechatMiniGame();
    if (this.wechat) {
      this.startWxBgm();
    } else {
      this.startPhaserBgm();
    }
  }

  playShoot(): void {
    if (this.wechat) {
      this.playWxSfx('audio/bullet.mp3', 0.5);
    } else {
      this.scene.sound.play('shoot', { volume: 0.5 });
    }
  }

  playBoom(): void {
    if (this.wechat) {
      this.playWxSfx('audio/boom.mp3', 0.6);
    } else {
      this.scene.sound.play('boom', { volume: 0.6 });
    }
  }

  stopBgm(): void {
    if (this.wechat) {
      this.wxBgm?.stop();
    } else {
      this.bgm?.stop();
    }
  }

  private startPhaserBgm(): void {
    let bgm = this.scene.game.registry.get('bgm') as Phaser.Sound.BaseSound | undefined;
    if (!bgm) {
      bgm = this.scene.sound.add('bgm', { loop: true, volume: 0.5 });
      this.scene.game.registry.set('bgm', bgm);
    }
    this.bgm = bgm;
    if (bgm.isPlaying) return;
    // HTML5 Audio can't start before the first user gesture: calling play() while
    // the sound manager is still locked silently fails and is not retried, so we
    // defer to the 'unlocked' event (which fires inside that first gesture).
    if (this.scene.sound.locked) {
      this.scene.sound.once('unlocked', () => {
        if (!bgm!.isPlaying) bgm!.play();
      });
    } else {
      bgm.play();
    }
  }

  private startWxBgm(): void {
    let ctx = this.scene.game.registry.get('wxBgm') as
      | WxMiniGameInnerAudioContext
      | undefined;
    if (!ctx) {
      ctx = wx.createInnerAudioContext();
      ctx.src = 'audio/bgm.mp3';
      ctx.loop = true;
      ctx.volume = 0.5;
      this.scene.game.registry.set('wxBgm', ctx);
    }
    this.wxBgm = ctx;
    ctx.play();
  }

  // One short-lived context per shot so rapid sfx can overlap; freed on end.
  private playWxSfx(src: string, volume: number): void {
    const ctx = wx.createInnerAudioContext();
    ctx.src = src;
    ctx.volume = volume;
    ctx.onEnded(() => ctx.destroy());
    ctx.onError(() => ctx.destroy());
    ctx.play();
  }
}
