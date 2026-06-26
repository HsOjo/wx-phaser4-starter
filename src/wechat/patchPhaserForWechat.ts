import Phaser from 'phaser';

interface PatchOptions {
  screenW: number;
  screenH: number;
}

// WeChat-specific repairs that can only be applied to a live, fully-booted
// Phaser.Game instance (they touch game.scale / game.input), so they can't live
// in weapp-adapter.js — that runs before the game exists, and in the real
// runtime the adapter and this bundle don't even share the same `document`.
//
// Call this from a Scene's create(), NOT right after `new Phaser.Game()`. Phaser
// boots asynchronously and, in the WeChat runtime, none of the usual post-boot
// hooks are reachable from this realm: the 'ready' event never reaches a
// listener registered here. A Scene's create() is the one place guaranteed to
// run after boot, so we apply the scale/input fixes synchronously from there —
// by then game.scale and game.input are live.
export function patchPhaserForWechat(
  game: Phaser.Game,
  { screenW, screenH }: PatchOptions
): void {
  patchScaleBounds(game, screenW, screenH);
  patchTouchMove(game);
  driveGameLoop(game);
}

// The WeChat screen canvas has no getBoundingClientRect, so Phaser's
// ScaleManager.updateBounds throws when computing the canvas bounds used for
// input mapping. Replace it with the on-screen touch coordinate space: the
// canvas fills the whole screen, and WeChat reports touches in window logical
// pixels (screenW x screenH).
function patchScaleBounds(game: Phaser.Game, screenW: number, screenH: number): void {
  const scale = (game as any).scale;
  if (!scale) return;

  scale.updateBounds = function (): void {
    const bounds = this.canvasBounds;
    bounds.x = 0;
    bounds.y = 0;
    bounds.width = screenW;
    bounds.height = screenH;
  };

  // Map WeChat's logical-pixel touch coords (win-based, 0..screenW) onto the
  // design resolution (0..gameSize.width). We override transformX/Y directly —
  // these are the final step in InputManager's pointer mapping. Patching
  // displayScale or canvasBounds doesn't work: ScaleManager rebuilds
  // displayScale as a fresh Vector2 on boot and recomputes bounds from a DOM
  // rect we can't supply, so both revert (observed on-device: dScale=1,
  // bounds=0x0). Phaser never reassigns these instance methods, so it sticks.
  const cfg = (game as any).config || {};
  const gameWidth = scale.gameSize?.width || cfg.width;
  const gameHeight = scale.gameSize?.height || cfg.height;
  const scaleX = gameWidth / screenW;
  const scaleY = gameHeight / screenH;

  scale.transformX = function (x: number): number {
    return x * scaleX;
  };
  scale.transformY = function (y: number): number {
    return y * scaleY;
  };
}

// Phaser's InputManager.onTouchMove calls document.elementFromPoint to decide
// whether a moving touch is still over the canvas. The WeChat runtime's
// `document` (the one this bundle actually references) is a locked native object
// with no elementFromPoint, so every touchmove threw a TypeError that the
// adapter's touch bridge had to swallow. The canvas is always fullscreen, so the
// touch is always over it — replace onTouchMove with the same logic minus the
// hit-test. The TouchManager listener calls manager.onTouchMove via live
// property lookup, so overriding the method here takes effect. `game.input` is
// the InputManager itself (the TouchManager's `.manager`).
function patchTouchMove(game: Phaser.Game): void {
  const inputManager = (game as any).input;
  if (!inputManager || typeof inputManager.onTouchMove !== 'function') return;

  const TOUCH_MOVE = (Phaser as any).Input?.TOUCH_MOVE ?? 4;
  inputManager.onTouchMove = function (event: any): void {
    const pointers = this.pointers;
    const changed = [];
    for (let i = 0; i < event.changedTouches.length; i++) {
      const touch = event.changedTouches[i];
      for (let p = 1; p < pointers.length; p++) {
        const pointer = pointers[p];
        if (pointer.active && pointer.identifier === touch.identifier) {
          if (!this.isOver) this.setCanvasOver(event);
          pointer.touchmove(touch, event);
          this.activePointer = pointer;
          changed.push(pointer);
          break;
        }
      }
    }
    this.updateInputPlugins(TOUCH_MOVE, changed);
  };
}

// In the WeChat runtime, Phaser's internal requestAnimationFrame loop runs for
// the first frame and is then never re-scheduled, freezing the game after one
// frame (nothing animates, timers never advance). Drive Phaser's TimeStep from
// our own rAF instead.
//
// Source of the rAF matters: in the bundle realm, `globalThis`/`window`
// requestAnimationFrame is a dead reference whose callback never runs (observed
// in DevTools simulator lib 3.15.2 — the game froze right after BootScene). The
// canonical WeChat frame driver is `wx.requestAnimationFrame`, which fires in
// both the simulator and on-device, so prefer it and fall back to the realm rAF
// only if wx doesn't expose one. The browser build never calls this.
function driveGameLoop(game: Phaser.Game): void {
  const wxRaf =
    typeof wx !== 'undefined' && typeof wx.requestAnimationFrame === 'function'
      ? (cb: (t: number) => void): void => {
          wx.requestAnimationFrame(cb);
        }
      : undefined;
  const realmRaf: ((cb: (t: number) => void) => void) | undefined =
    (globalThis as any).requestAnimationFrame ||
    ((globalThis as any).window &&
      (globalThis as any).window.requestAnimationFrame);
  const raf = wxRaf || realmRaf;
  if (typeof raf !== 'function') return;

  const drive = (time: number): void => {
    const loop = (game as any).loop;
    if (game.isBooted && loop && loop.running) {
      // Disable Phaser's own (stalled) rAF so it can never double-step.
      loop.raf.isRunning = false;
      // Guard the step: a single throwing frame (e.g. a transient draw error in
      // the WeChat canvas) must not skip the raf(drive) re-registration below,
      // which would permanently freeze this self-driven loop.
      try {
        loop.step(time);
      } catch {
        // swallow — keep the loop alive for the next frame
      }
    }
    raf(drive);
  };
  raf(drive);
}
