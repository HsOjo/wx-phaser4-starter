// Type declarations for WeChat Mini Game APIs used by this project.

declare global {
  interface WxMiniGameSystemInfo {
    windowWidth: number;
    windowHeight: number;
    pixelRatio: number;
    platform: string;
    language: string;
  }

  interface WxMiniGameCanvas {
    id: string;
    type: string;
    width: number;
    height: number;
    getContext(contextType: string): any;
    addEventListener(type: string, listener: any): void;
    removeEventListener(type: string, listener: any): void;
    dispatchEvent(event: any): void;
  }

  interface WxMiniGameImage {
    src: string;
    width: number;
    height: number;
    onload: (() => void) | null;
    onerror: ((err?: any) => void) | null;
  }

  interface WxMiniGameInnerAudioContext {
    src: string;
    loop: boolean;
    volume: number;
    autoplay: boolean;
    play(): void;
    pause(): void;
    stop(): void;
    seek(position: number): void;
    destroy(): void;
    onEnded(callback: () => void): void;
    onCanplay(callback: () => void): void;
    onError(callback: (err: any) => void): void;
  }

  interface WxMiniGameWindowInfo {
    windowWidth: number;
    windowHeight: number;
    screenWidth: number;
    screenHeight: number;
    pixelRatio: number;
  }

  interface WxApi {
    getSystemInfoSync(): WxMiniGameSystemInfo;
    getWindowInfo?(): WxMiniGameWindowInfo;
    createCanvas(): WxMiniGameCanvas;
    createImage(): WxMiniGameImage;
    createInnerAudioContext(): WxMiniGameInnerAudioContext;
    requestAnimationFrame(callback: FrameRequestCallback): number;
    cancelAnimationFrame(handle: number): void;
    vibrateShort?(options: { type?: 'heavy' | 'medium' | 'light' }): void;
  }

  const wx: WxApi;
}

export {};
