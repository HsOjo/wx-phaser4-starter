import Phaser from "phaser";
import { patchPhaserForWechat } from "../wechat/patchPhaserForWechat";

export class HelloScene extends Phaser.Scene {
  constructor() {
    super({ key: "HelloScene" });
  }

  private createParticleTexture(): string {
    const key = "particle";
    if (this.textures.exists(key)) {
      return key;
    }

    const size = 48;
    const texture = this.textures.createCanvas(key, size, size);
    if (texture) {
      const ctx = texture.getContext();
      // Heart authored in a 32x32 design space, scaled to fill the canvas.
      const s = size / 32;
      ctx.fillStyle = "#ff4d6d";
      ctx.beginPath();
      ctx.moveTo(16 * s, 28 * s);
      ctx.bezierCurveTo(2 * s, 18 * s, 4 * s, 6 * s, 16 * s, 12 * s);
      ctx.bezierCurveTo(28 * s, 6 * s, 30 * s, 18 * s, 16 * s, 28 * s);
      ctx.closePath();
      ctx.fill();
      texture.refresh();
    }

    return key;
  }

  create(): void {
    // Apply WeChat-specific repairs here, not from main.ts: create() is the one
    // place guaranteed to run after Phaser has finished booting in the WeChat
    // runtime (no boot event or requestAnimationFrame reference is reachable from
    // the bundle realm). By now this.game.scale / .input are live.
    if (typeof wx !== "undefined" && typeof wx.createCanvas === "function") {
      const info =
        typeof wx.getWindowInfo === "function"
          ? wx.getWindowInfo()
          : wx.getSystemInfoSync();
      patchPhaserForWechat(this.game, {
        screenW: info.windowWidth,
        screenH: info.windowHeight,
      });
    }

    // Authored in the fixed design resolution from the game config (this.scale
    // is managed by Phaser's Scale Manager, so width is constant and height
    // tracks the device aspect ratio). No per-device scaling math is needed —
    // the Scale Manager maps these coordinates to the screen.
    const { width, height } = this.scale;
    const cx = width / 2;
    const cy = height / 2;

    const textureKey = this.createParticleTexture();

    const emitter = this.add
      .particles(0, 0, textureKey, {
        speed: { min: 80, max: 400 },
        angle: { min: 0, max: 360 },
        scale: { start: 2, end: 0 },
        alpha: { start: 1, end: 0 },
        lifespan: { min: 600, max: 1200 },
        emitting: false,
      })
      .setDepth(0);

    // The emitter GameObject stays at the origin; particles are spawned at the
    // finger via emitParticleAt. Phaser positions particles in the emitter's
    // local space, so moving the emitter (setPosition) drags the whole cloud.
    // Keeping the emitter fixed means each particle holds the world coordinate
    // it was born at, leaving a trail as the finger moves.
    const emitAtPointer = (pointer: Phaser.Input.Pointer): void => {
      emitter.emitParticleAt(pointer.x, pointer.y, 4);
    };

    this.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
      emitAtPointer(pointer);
    });
    this.input.on("pointermove", (pointer: Phaser.Input.Pointer) => {
      if (pointer.isDown) {
        emitAtPointer(pointer);
      }
    });

    this.add
      .text(cx, cy, "Hello World", {
        fontFamily: "sans-serif",
        fontSize: "96px",
        color: "#ffffff",
      })
      .setOrigin(0.5)
      .setDepth(1);
  }
}
