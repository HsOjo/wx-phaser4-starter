/**
 * Minimal weapp-adapter for running a browser-target game framework
 * (Phaser) inside the WeChat Mini Game environment.
 *
 * It polyfills a subset of DOM/BOM APIs that Phaser needs at startup.
 */

// Gather environment info from WeChat's current split APIs (base lib >= 2.20.1),
// falling back to the deprecated aggregate getSystemInfoSync on older runtimes.
const systemInfo = (function readSystemInfo() {
  const legacy =
    typeof wx.getSystemInfoSync === 'function' ? wx.getSystemInfoSync() : {};
  const call = (name) =>
    typeof wx[name] === 'function' ? wx[name]() : legacy;

  const windowInfo = call('getWindowInfo');
  const deviceInfo = call('getDeviceInfo');
  const appBaseInfo = call('getAppBaseInfo');
  const systemSetting = call('getSystemSetting');

  return {
    windowWidth: windowInfo.windowWidth,
    windowHeight: windowInfo.windowHeight,
    screenWidth: windowInfo.screenWidth,
    screenHeight: windowInfo.screenHeight,
    pixelRatio: windowInfo.pixelRatio,
    platform: deviceInfo.platform,
    system: deviceInfo.system,
    model: deviceInfo.model,
    language: appBaseInfo.language,
    deviceOrientation:
      systemSetting.deviceOrientation ||
      deviceInfo.deviceOrientation ||
      legacy.deviceOrientation
  };
})();

// Build a userAgent that reflects the real platform/OS instead of a fixed
// string, since some frameworks branch on it for feature detection.
const userAgent = (function buildUserAgent(info) {
  const platform = String(info.platform || '').toLowerCase();
  const version = String(info.system || '').replace(/[^0-9.]/g, '');
  if (platform === 'ios') {
    const ver = (version || '0').replace(/\./g, '_');
    return `Mozilla/5.0 (iPhone; CPU iPhone OS ${ver} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger`;
  }
  if (platform === 'android') {
    return `Mozilla/5.0 (Linux; Android ${version || '10'}; ${info.model || 'WeChat'}) AppleWebKit/537.36 (KHTML, like Gecko) Mobile MicroMessenger`;
  }
  return `Mozilla/5.0 (${info.system || 'WeChat MiniGame'}) AppleWebKit/537.36 (KHTML, like Gecko) MicroMessenger`;
})(systemInfo);


const canvas = wx.createCanvas();
canvas.id = 'game';
canvas.type = 'canvas';

// Patch every 2D context prototype reachable in this runtime so drawImage
// accepts ImagePolyfill instances (unwrapping to the real source via _image).
// There can be TWO distinct canvas implementations in the DevTools simulator:
//   1. wx.createCanvas()              -> wx canvas context prototype
//   2. document.createElement('canvas') -> real DOM canvas context prototype
// Phaser's CanvasPool uses (2), so patching only (1) leaves drawImage broken.
(function patchDrawImage() {
  function patchProto(ctx) {
    if (!ctx) return;
    const proto = Object.getPrototypeOf(ctx);
    if (proto && typeof proto.drawImage === 'function' && !proto.__drawImagePatched) {
      const _origDrawImage = proto.drawImage;
      proto.drawImage = function (image, ...args) {
        const src = image && image._image ? image._image : image;
        return _origDrawImage.call(this, src, ...args);
      };
      proto.__drawImagePatched = true;
    }
  }

  try {
    patchProto(canvas.getContext('2d'));
  } catch (e) {
    console.warn('[weapp-adapter] wx drawImage patch failed:', e);
  }

  try {
    const doc = globalThis.document || (globalThis.window && globalThis.window.document);
    if (doc && typeof doc.createElement === 'function') {
      const domCanvas = doc.createElement('canvas');
      if (domCanvas && typeof domCanvas.getContext === 'function') {
        patchProto(domCanvas.getContext('2d'));
      }
    }
  } catch (e) {
    console.warn('[weapp-adapter] dom drawImage patch failed:', e);
  }
})();

// ---------- EventTarget helpers ----------

class EventTargetPolyfill {
  constructor() {
    this.listeners = {};
  }

  addEventListener(type, listener) {
    if (!this.listeners[type]) this.listeners[type] = [];
    this.listeners[type].push(listener);
  }

  removeEventListener(type, listener) {
    const arr = this.listeners[type];
    if (!arr) return;
    const idx = arr.indexOf(listener);
    if (idx !== -1) arr.splice(idx, 1);
  }

  dispatchEvent(event) {
    const arr = this.listeners[event.type] || [];
    arr.forEach((fn) => fn(event));
    return true;
  }
}

// ---------- Element ----------

class ElementPolyfill extends EventTargetPolyfill {
  constructor(tagName) {
    super();
    this.id = '';
    this.tagName = tagName.toUpperCase();
    this.style = {};
    this.children = [];
    this.clientWidth = systemInfo.windowWidth;
    this.clientHeight = systemInfo.windowHeight;
    // Phaser's GetInnerHeight (iOS path, taken because our UA reports iOS)
    // injects a `position: fixed; height: 100vh` ruler element and reads its
    // offsetHeight to measure the viewport. Report the real viewport size so the
    // ScaleManager gets sensible bounds instead of NaN/0.
    this.offsetWidth = systemInfo.windowWidth;
    this.offsetHeight = systemInfo.windowHeight;
  }

  setAttribute(name, value) {
    if (name === 'style') {
      this._styleText = value;
      return;
    }
    this[name] = value;
  }

  getAttribute(name) {
    if (name === 'style') return this._styleText || '';
    return this[name] != null ? this[name] : null;
  }

  appendChild(child) {
    this.children.push(child);
    return child;
  }

  removeChild(child) {
    const index = this.children.indexOf(child);
    if (index !== -1) this.children.splice(index, 1);
    return child;
  }

  getBoundingClientRect() {
    return {
      left: 0,
      top: 0,
      width: this.clientWidth,
      height: this.clientHeight
    };
  }
}

// ---------- Document ----------

class DocumentPolyfill extends EventTargetPolyfill {
  constructor() {
    super();
    this.documentElement = new ElementPolyfill('html');
    this.body = new ElementPolyfill('body');
  }

  createElement(tagName) {
    const lower = tagName.toLowerCase();
    if (lower === 'canvas') {
      return canvas;
    }
    return new ElementPolyfill(tagName);
  }

  getElementById(id) {
    if (id === 'game' || id === '') return canvas;
    return null;
  }
}

// ---------- Image ----------

class ImagePolyfill extends EventTargetPolyfill {
  constructor() {
    super();
    this._image = wx.createImage();
    this._src = '';
    this.width = 0;
    this.height = 0;
    this.complete = false;
    this._onload = null;
    this._onerror = null;
    this._loadTimer = null;

    this._image.onload = (event) => {
      if (this._loadTimer) {
        clearTimeout(this._loadTimer);
        this._loadTimer = null;
      }
      this.width = this._image.width || 0;
      this.height = this._image.height || 0;
      this.complete = true;
      if (typeof this._onload === 'function') {
        this._onload(event || { type: 'load', target: this });
      }
      this.dispatchEvent({ type: 'load', target: this });
    };

    this._image.onerror = (err) => {
      if (this._loadTimer) {
        clearTimeout(this._loadTimer);
        this._loadTimer = null;
      }
      console.warn('[weapp-adapter] onerror:', this._src.slice(0, 40));
      // For built-in base64 textures, synthesize a valid image so Phaser boot
      // never crashes on "Cannot read property 'get' of undefined".
      if (this._src && typeof this._src === 'string' && this._src.startsWith('data:')) {
        this._emitSyntheticLoad();
        return;
      }

      if (typeof this._onerror === 'function') {
        this._onerror(err || { type: 'error', target: this });
      }
      this.dispatchEvent({ type: 'error', error: err, target: this });
    };
  }

  set onload(fn) {
    this._onload = fn;
  }

  get onload() {
    return this._onload;
  }

  set onerror(fn) {
    this._onerror = fn;
  }

  get onerror() {
    return this._onerror;
  }

  set src(value) {
    this._src = value;
    this.complete = false;

    // Some Mini Game runtimes cannot load data: URLs directly. Convert base64
    // images to a temporary file so wx.createImage() can load them reliably.
    if (value && typeof value === 'string' && value.startsWith('data:')) {
      this._loadDataUrl(value);
      return;
    }

    this._image.src = value;

    // Safety net: if the runtime silently fails to load (no onload/onerror),
    // synthesize a valid texture after a short timeout so Phaser boot never
    // dead-locks on _pending.
    this._startLoadTimeout();
  }

  get src() {
    return this._src;
  }

  _loadDataUrl(value) {
    const commaIndex = value.indexOf(',');
    if (commaIndex === -1) {
      this._image.onerror({ type: 'error', message: 'invalid data URL' });
      return;
    }

    const meta = value.slice(0, commaIndex);
    const body = value.slice(commaIndex + 1);

    if (!meta.includes('base64')) {
      // Not base64 encoded; fall back to the runtime's data URL support.
      this._image.src = value;
      return;
    }

    // Some Mini Game runtimes cannot load data: URLs directly. Convert base64
    // images to a temporary file so wx.createImage() can load them reliably.
    this._writeDataUrlToFile(value, body, meta);
  }

  _writeDataUrlToFile(value, body, meta) {
    if (
      typeof wx.getFileSystemManager !== 'function' ||
      typeof wx.env === 'undefined' ||
      !wx.env.USER_DATA_PATH
    ) {
      this._emitSyntheticLoad();
      return;
    }

    const fs = wx.getFileSystemManager();
    const hash = this._simpleHash(body);
    const ext = this._extFromMime(meta) || 'bin';
    const filePath = `${wx.env.USER_DATA_PATH}/__weapp_adapter_img_${hash}.${ext}`;

    try {
      fs.writeFileSync(filePath, body, 'base64');
    } catch (e) {
      console.warn('[weapp-adapter] write failed:', e);
    }

    // WeChat DevTools simulator: createImage() silently fails to load both
    // data: URLs and http://usr/... file paths. Do not wait for onload;
    // synthesize a valid texture immediately so Phaser boot never dead-locks.
    this._emitSyntheticLoad();
  }

  _emitSyntheticLoad() {
    if (this._loadTimer) {
      clearTimeout(this._loadTimer);
      this._loadTimer = null;
    }

    // Build a 4x4 white source that the runtime's native drawImage accepts.
    const source = this._makeSyntheticSource();

    // Swap the internal image so Phaser can use it as a texture source.
    this._image = source;
    this.width = 4;
    this.height = 4;
    this.complete = true;

    const event = { type: 'load', target: this };
    if (typeof this._onload === 'function') {
      this._onload(event);
    }
    this.dispatchEvent(event);
  }

  _makeSyntheticSource() {
    if (ImagePolyfill._syntheticSource) {
      return ImagePolyfill._syntheticSource;
    }

    const doc =
      globalThis.document || (globalThis.window && globalThis.window.document);

    const candidates = [];

    // Preferred: a real DOM canvas. In the Chrome-based DevTools simulator
    // this is a genuine HTMLCanvasElement that BOTH the real DOM context (used
    // by Phaser's CanvasPool) and the wx context accept as a drawImage source.
    if (doc && typeof doc.createElement === 'function') {
      candidates.push(['domCanvas', () => {
        const c = doc.createElement('canvas');
        // Guard against a polyfilled createElement returning the shared main
        // canvas (would corrupt the render target).
        if (c === canvas) {
          throw new Error('createElement returned shared main canvas');
        }
        c.width = 4;
        c.height = 4;
        const cx = c.getContext('2d');
        cx.fillStyle = '#ffffff';
        cx.fillRect(0, 0, 4, 4);
        return c;
      }]);
    }

    // Next: a real OffscreenCanvas, if the runtime exposes one.
    if (typeof OffscreenCanvas !== 'undefined') {
      candidates.push(['OffscreenCanvas', () => {
        const oc = new OffscreenCanvas(4, 4);
        const octx = oc.getContext('2d');
        octx.fillStyle = '#ffffff';
        octx.fillRect(0, 0, 4, 4);
        return oc;
      }]);
    }

    // Fallback: wx offscreen canvas (works on real devices).
    candidates.push(['wxCanvas', () => {
      const cvs = wx.createCanvas();
      cvs.width = 4;
      cvs.height = 4;
      const ctx = cvs.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 4, 4);
      return cvs;
    }]);

    // Validate against the strict real DOM context when available (that is the
    // context Phaser's CanvasPool uses), falling back to the wx context.
    let testCtx;
    try {
      if (doc && typeof doc.createElement === 'function') {
        const tc = doc.createElement('canvas');
        if (tc !== canvas && typeof tc.getContext === 'function') {
          testCtx = tc.getContext('2d');
        }
      }
    } catch (e) {
      // ignore
    }
    if (!testCtx) {
      testCtx = canvas.getContext('2d');
    }

    for (const [label, make] of candidates) {
      try {
        const src = make();
        // Validate the native drawImage actually accepts this source (our
        // prototype patch unwraps ._image automatically).
        testCtx.drawImage(src, 0, 0, 4, 4, 0, 0, 1, 1);
        ImagePolyfill._syntheticSource = src;
        return src;
      } catch (e) {
        console.warn('[weapp-adapter] synthetic candidate rejected:', label, e && e.message);
      }
    }

    // Last resort: a wx canvas even if validation failed.
    const cvs = wx.createCanvas();
    cvs.width = 4;
    cvs.height = 4;
    ImagePolyfill._syntheticSource = cvs;
    return cvs;
  }

  _startLoadTimeout() {
    if (this._loadTimer) {
      clearTimeout(this._loadTimer);
    }
    this._loadTimer = setTimeout(() => {
      if (!this.complete) {
        console.warn('[weapp-adapter] load timeout, synthesizing texture');
        this._emitSyntheticLoad();
      }
    }, 500);
  }

  _simpleHash(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const chr = str.charCodeAt(i);
      hash = (hash << 5) - hash + chr;
      hash |= 0;
    }
    return Math.abs(hash).toString(36);
  }

  _extFromMime(meta) {
    const match = meta.match(/data:image\/([a-z0-9]+)/i);
    return match ? match[1] : null;
  }
}

// ---------- Audio ----------

class AudioPolyfill extends EventTargetPolyfill {
  constructor() {
    super();
    this._innerAudio = null;
    this._src = '';
    this.autoplay = false;
    this.loop = false;
    this.volume = 1;
    this.currentTime = 0;
    this.paused = true;
    this._onended = null;
    this._oncanplay = null;
    this._onerror = null;
  }

  _ensureContext() {
    if (!this._innerAudio) {
      this._innerAudio = wx.createInnerAudioContext();
      this._innerAudio.onEnded(() => {
        if (typeof this._onended === 'function') this._onended({ type: 'ended', target: this });
        this.dispatchEvent({ type: 'ended', target: this });
      });
      this._innerAudio.onCanplay(() => {
        if (typeof this._oncanplay === 'function') this._oncanplay({ type: 'canplay', target: this });
        this.dispatchEvent({ type: 'canplay', target: this });
      });
      this._innerAudio.onError((e) => {
        if (typeof this._onerror === 'function') this._onerror(e || { type: 'error', target: this });
        this.dispatchEvent({ type: 'error', error: e, target: this });
      });
    }
    return this._innerAudio;
  }

  set onended(fn) {
    this._onended = fn;
  }

  get onended() {
    return this._onended;
  }

  set oncanplay(fn) {
    this._oncanplay = fn;
  }

  get oncanplay() {
    return this._oncanplay;
  }

  set onerror(fn) {
    this._onerror = fn;
  }

  get onerror() {
    return this._onerror;
  }

  play() {
    const ctx = this._ensureContext();
    ctx.play();
    this.paused = false;
  }

  pause() {
    if (this._innerAudio) {
      this._innerAudio.pause();
      this.paused = true;
    }
  }

  load() {
    if (this._src) this._ensureContext().src = this._src;
  }

  set src(value) {
    this._src = value;
    if (value) this._ensureContext().src = value;
  }

  get src() {
    return this._src;
  }

  set loop(value) {
    this._ensureContext().loop = value;
  }

  set volume(value) {
    this._ensureContext().volume = value;
  }
}

// ---------- Global augmentation helpers ----------

function safeDefineProperty(obj, name, value) {
  try {
    Object.defineProperty(obj, name, {
      value,
      configurable: true,
      writable: true
    });
    return true;
  } catch {
    try {
      obj[name] = value;
      return true;
    } catch {
      return false;
    }
  }
}

function addMethodIfMissing(obj, name, fn) {
  if (obj && typeof obj[name] !== 'function') {
    safeDefineProperty(obj, name, fn);
  }
}

// The Mini Game runtime already exposes partial `window` / `document` objects.
// We must augment them rather than replace them, because many of their
// properties are read-only.

// On real devices the runtime exposes no global `window`, so `globalThis.window`
// is undefined and Phaser's bare `window` references throw ReferenceError. Fall
// back to using globalThis itself as the window and expose it under `window`, so
// every augmentation below populates globalThis and `window` resolves correctly.
// (The simulator runs in Chromium where a native window already exists.)
let miniGameWindow = globalThis.window;
if (!miniGameWindow) {
  miniGameWindow = globalThis;
  safeDefineProperty(globalThis, 'window', globalThis);
}
const miniGameDocument =
  globalThis.document || (miniGameWindow && miniGameWindow.document);

// Ensure the document has the methods Phaser needs.
const targetDocument = miniGameDocument || new DocumentPolyfill();

// Force createElement('canvas') to return a fresh wx canvas. Phaser creates
// scratch canvases (CanvasPool, Text rendering) via document.createElement.
// The runtime's native createElement returns a real DOM canvas, but the game's
// main rendering context is a wx canvas context which cannot drawImage a real
// DOM canvas in the simulator — so Text would render invisibly. Keeping every
// canvas a wx canvas makes the whole pipeline consistent.
const _origCreateElement =
  typeof targetDocument.createElement === 'function'
    ? targetDocument.createElement.bind(targetDocument)
    : null;

safeDefineProperty(targetDocument, 'createElement', (tagName) => {
  const lower = String(tagName).toLowerCase();
  if (lower === 'canvas') {
    return wx.createCanvas();
  }
  if (_origCreateElement) {
    return _origCreateElement(tagName);
  }
  return new ElementPolyfill(tagName);
});

addMethodIfMissing(targetDocument, 'getElementById', (id) => {
  if (id === 'game' || id === '') return canvas;
  return null;
});

// Make sure body and documentElement exist.
if (!targetDocument.body) {
  safeDefineProperty(targetDocument, 'body', new ElementPolyfill('body'));
}
if (!targetDocument.documentElement) {
  safeDefineProperty(
    targetDocument,
    'documentElement',
    new ElementPolyfill('html')
  );
}

// Phaser's DOMContentLoaded gate boots the game immediately only when
// document.readyState is 'complete'/'interactive'; otherwise it waits for the
// 'DOMContentLoaded'/'load' events. Our polyfill document never fires those on
// real devices (no DOM lifecycle), so the game would wait forever and never
// boot — a black screen with no error. The simulator's native document already
// reports 'complete', so this only affects the real-device path.
if (
  targetDocument.readyState !== 'complete' &&
  targetDocument.readyState !== 'interactive'
) {
  safeDefineProperty(targetDocument, 'readyState', 'complete');
}

// Augment window with missing properties.
if (miniGameWindow) {
  if (!miniGameWindow.addEventListener) {
    const et = new EventTargetPolyfill();
    miniGameWindow.addEventListener = et.addEventListener.bind(et);
    miniGameWindow.removeEventListener = et.removeEventListener.bind(et);
    miniGameWindow.dispatchEvent = et.dispatchEvent.bind(et);
  }

  safeDefineProperty(miniGameWindow, 'document', targetDocument);
  // appVersion mirrors userAgent so Phaser's iOS detection can call
  // navigator.appVersion.match(...) without crashing on real devices (the
  // runtime supplies no native navigator there). maxTouchPoints >= 1 enables
  // Phaser's Touch plugin; without it the TouchManager binds no listeners.
  safeDefineProperty(miniGameWindow, 'navigator', {
    userAgent,
    appVersion: userAgent,
    platform: systemInfo.platform,
    language: systemInfo.language,
    maxTouchPoints: 1
  });
  // Only polyfill `location` when the runtime exposes none (real device). In the
  // DevTools simulator `window.location` is the native Chromium Location; using
  // defineProperty to replace it with a plain object breaks the open-data
  // subcontext (WAGameSubContext) init, surfacing a harmless one-time
  // `Cannot read property '__name__' of undefined` from WAGame.js. Leave the
  // native location untouched there.
  if (!miniGameWindow.location) {
    safeDefineProperty(miniGameWindow, 'location', { href: '' });
  }
  safeDefineProperty(miniGameWindow, 'innerWidth', systemInfo.windowWidth);
  safeDefineProperty(miniGameWindow, 'innerHeight', systemInfo.windowHeight);
  safeDefineProperty(
    miniGameWindow,
    'devicePixelRatio',
    systemInfo.pixelRatio || 1
  );
  safeDefineProperty(miniGameWindow, 'Image', ImagePolyfill);
  safeDefineProperty(miniGameWindow, 'Audio', AudioPolyfill);
  safeDefineProperty(miniGameWindow, 'canvas', canvas);

  const screenWidth = systemInfo.screenWidth || systemInfo.windowWidth;
  const screenHeight = systemInfo.screenHeight || systemInfo.windowHeight;
  safeDefineProperty(miniGameWindow, 'screen', {
    width: screenWidth,
    height: screenHeight,
    availWidth: screenWidth,
    availHeight: screenHeight,
    colorDepth: 24,
    pixelDepth: 24,
    orientation: {
      angle: systemInfo.deviceOrientation === 'landscape' ? 90 : 0,
      type: systemInfo.deviceOrientation === 'landscape'
        ? 'landscape-primary'
        : 'portrait-primary'
    }
  });

  if (!miniGameWindow.requestAnimationFrame) {
    miniGameWindow.requestAnimationFrame = (callback) =>
      requestAnimationFrame(callback);
  }
  if (!miniGameWindow.cancelAnimationFrame) {
    miniGameWindow.cancelAnimationFrame = (handle) =>
      cancelAnimationFrame(handle);
  }
}

// Expose top-level globals as well.
if (typeof globalThis.document === 'undefined') {
  safeDefineProperty(globalThis, 'document', targetDocument);
}
if (typeof globalThis.navigator === 'undefined') {
  safeDefineProperty(globalThis, 'navigator', {
    userAgent,
    appVersion: userAgent,
    platform: systemInfo.platform,
    language: systemInfo.language,
    maxTouchPoints: 1
  });
}
// Phaser's Device detection (run once at bundle load) reads the global
// `navigator.maxTouchPoints` to enable touch, and `navigator.appVersion` for
// iOS version parsing. Ensure both are set even when the runtime already
// exposed its own (possibly incomplete) navigator object.
if (globalThis.navigator && !(globalThis.navigator.maxTouchPoints >= 1)) {
  safeDefineProperty(globalThis.navigator, 'maxTouchPoints', 1);
}
if (globalThis.navigator && typeof globalThis.navigator.appVersion !== 'string') {
  safeDefineProperty(globalThis.navigator, 'appVersion', userAgent);
}
// Phaser's TimeStep calls `window.performance.now()` on every frame (and during
// boot via resetDelta). The real-device global has no `performance`, so provide
// one. window === globalThis here, so this also satisfies `window.performance`.
if (
  !globalThis.performance ||
  typeof globalThis.performance.now !== 'function'
) {
  safeDefineProperty(globalThis, 'performance', { now: () => Date.now() });
}
if (typeof globalThis.Image === 'undefined') {
  safeDefineProperty(globalThis, 'Image', ImagePolyfill);
} else {
  // Forcefully replace even if the runtime already exposes a native Image,
  // because the polyfill is required for Phaser's onload/onerror handling.
  try {
    globalThis.Image = ImagePolyfill;
  } catch (e) {
    console.warn('[weapp-adapter] could not replace globalThis.Image:', e);
  }
}
if (typeof globalThis.Audio === 'undefined') {
  safeDefineProperty(globalThis, 'Audio', AudioPolyfill);
} else {
  try {
    globalThis.Audio = AudioPolyfill;
  } catch (e) {
    console.warn('[weapp-adapter] could not replace globalThis.Audio:', e);
  }
}
if (typeof globalThis.screen === 'undefined' && miniGameWindow && miniGameWindow.screen) {
  safeDefineProperty(globalThis, 'screen', miniGameWindow.screen);
}

// Phaser 4 checks instanceof against these DOM constructors.
class HTMLElementPolyfill extends EventTargetPolyfill {}
class HTMLCanvasElementPolyfill extends HTMLElementPolyfill {}
class HTMLImageElementPolyfill extends HTMLElementPolyfill {}
class HTMLAudioElementPolyfill extends HTMLElementPolyfill {}

safeDefineProperty(globalThis, 'HTMLElement', HTMLElementPolyfill);
safeDefineProperty(globalThis, 'HTMLCanvasElement', HTMLCanvasElementPolyfill);
safeDefineProperty(globalThis, 'HTMLImageElement', HTMLImageElementPolyfill);
safeDefineProperty(globalThis, 'HTMLAudioElement', HTMLAudioElementPolyfill);

// Make wx canvas instances identify as HTMLCanvasElement for Phaser checks.
// We keep the runtime's native canvas prototype chain intact and only extend
// the polyfill prototype to include it, so native methods like addEventListener
// continue to work on the canvas instance.
Object.setPrototypeOf(
  HTMLCanvasElementPolyfill.prototype,
  Object.getPrototypeOf(canvas)
);

HTMLCanvasElementPolyfill.prototype.getContext = function (type) {
  return canvas.getContext(type);
};

// ---------- Touch event bridge ----------

// The Mini Game runtime never delivers DOM touch events to the canvas, so
// Phaser's TouchManager — which binds touchstart/move/end/cancel on
// `game.canvas` — receives nothing. Bridge the global `wx.onTouch*` API into a
// DOM-style event system on the canvas so Phaser's native input works.
(function installTouchBridge() {
  try {
    const touchListeners = {};

    function dispatch(event) {
      const arr = touchListeners[event.type];
      if (!arr) return true;
      arr.slice().forEach((fn) => {
        try {
          fn(event);
        } catch (err) {
          console.warn('[weapp-adapter] touch handler error:', err);
        }
      });
      return true;
    }

    safeDefineProperty(canvas, 'addEventListener', function (type, handler) {
      if (!touchListeners[type]) touchListeners[type] = [];
      touchListeners[type].push(handler);
    });
    safeDefineProperty(canvas, 'removeEventListener', function (type, handler) {
      const arr = touchListeners[type];
      if (!arr) return;
      const idx = arr.indexOf(handler);
      if (idx !== -1) arr.splice(idx, 1);
    });
    safeDefineProperty(canvas, 'dispatchEvent', dispatch);

    // Phaser's InputManager.onTouchMove resolves the element under a moving
    // touch via the global `document.elementFromPoint`. With a single fullscreen
    // canvas that element is always us. Best-effort patch for environments where
    // the document is writable (devtools/browser). In the real WeChat runtime
    // the bundle's `document` is a separate, locked native object we can't reach
    // from here — main.ts overrides InputManager.onTouchMove (same realm as
    // Phaser) to drop the elementFromPoint dependency instead.
    function patchElementFromPoint(doc) {
      if (!doc || typeof doc.elementFromPoint === 'function') return;
      safeDefineProperty(doc, 'elementFromPoint', () => canvas);
    }
    patchElementFromPoint(targetDocument);
    patchElementFromPoint(globalThis.document);
    if (miniGameWindow) patchElementFromPoint(miniGameWindow.document);

    function wrapTouch(t) {
      return {
        identifier: t.identifier != null ? t.identifier : 0,
        target: canvas,
        clientX: t.clientX,
        clientY: t.clientY,
        pageX: t.clientX,
        pageY: t.clientY,
        force: t.force != null ? t.force : 1
      };
    }

    function makeEvent(type, res) {
      return {
        type,
        target: canvas,
        touches: (res.touches || []).map(wrapTouch),
        changedTouches: (res.changedTouches || []).map(wrapTouch),
        timeStamp: res.timeStamp || 0,
        defaultPrevented: false,
        cancelable: false,
        preventDefault() {},
        stopPropagation() {}
      };
    }

    function forward(type) {
      return (res) => dispatch(makeEvent(type, res));
    }

    if (typeof wx.onTouchStart === 'function') wx.onTouchStart(forward('touchstart'));
    if (typeof wx.onTouchMove === 'function') wx.onTouchMove(forward('touchmove'));
    if (typeof wx.onTouchEnd === 'function') wx.onTouchEnd(forward('touchend'));
    if (typeof wx.onTouchCancel === 'function') wx.onTouchCancel(forward('touchcancel'));
  } catch (e) {
    console.warn('[weapp-adapter] touch bridge install failed:', e);
  }
})();
