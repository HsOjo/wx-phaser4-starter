// Scale factor mapping the source game's device-pixel units (authored against a
// ~375px reference width) onto this project's fixed 1280px design resolution.
export const K = 1280 / 375;

export function isWechatMiniGame(): boolean {
  return typeof wx !== 'undefined' && typeof wx.createCanvas === 'function';
}

// Physical screen size in logical pixels. Deterministic, so both main.ts (to
// size the canvas) and BootScene (to feed the WeChat patch) can call it
// independently and get the same numbers — no registry hand-off needed.
export function getScreenSize(): { screenW: number; screenH: number } {
  if (isWechatMiniGame()) {
    const info =
      typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : wx.getSystemInfoSync();
    return { screenW: info.windowWidth, screenH: info.windowHeight };
  }
  return { screenW: window.innerWidth, screenH: window.innerHeight };
}

export function vibrate(type: 'light' | 'medium'): void {
  if (isWechatMiniGame()) {
    wx.vibrateShort?.({ type });
    return;
  }
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    navigator.vibrate(type === 'medium' ? 30 : 15);
  }
}
