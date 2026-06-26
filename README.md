# WxPhaser4Starter

基于 **Phaser 4 + TypeScript + Vite** 的微信小游戏脚手架模板，一套代码同时运行在 **浏览器** 和 **微信小游戏** 两个平台，内置一个完整的「飞机大战」竖屏射击示例。

模板的核心价值在于一套针对微信小游戏运行时的适配层：微信的 JS 运行环境缺少 `XMLHttpRequest`、`requestAnimationFrame` 行为异常、`document` 是受限的原生对象，直接跑 Phaser 会黑屏或单帧冻结。本模板通过自定义适配器 + 运行时补丁解决了这些问题，你可以基于它直接开发自己的小游戏。

## 玩法

- 飞机自动开火，手指拖动飞机移动
- 子弹击中敌机得分，敌机碰到飞机则游戏结束
- 结束面板显示得分，可点击「重新开始」
- 命中与碰撞带有震动反馈（`wx.vibrateShort` / `navigator.vibrate`）

## 技术栈

| 项 | 说明 |
| --- | --- |
| 引擎 | Phaser 4（CANVAS 渲染，Arcade 物理仅用于碰撞重叠检测） |
| 语言 | TypeScript（strict 模式） |
| 构建 | Vite —— 浏览器用 dev server，小游戏打包成单文件 IIFE bundle |
| 平台 | 浏览器 + 微信小游戏 |

## 目录结构

```
src/
  main.ts                      游戏入口：建立画布、计算设计分辨率、创建 Phaser.Game
  scenes/
    BootScene.ts               资源加载（浏览器走 Phaser loader，微信走 wx.createImage 轮询注入）
    GameScene.ts               主玩法：开火/刷怪定时器、碰撞、计分、结束面板
  objects/
    Player.ts / Enemy.ts / Bullet.ts / Background.ts   游戏对象
  audio/SoundManager.ts        双后端音频（Phaser HTML5 Audio / wx.createInnerAudioContext）
  wechat/patchPhaserForWechat.ts  运行时补丁（见下）
  util/platform.ts             平台判断、屏幕尺寸、缩放系数 K、震动
  types/wx.d.ts                微信 API 类型声明

libs/weapp-adapter.js          微信小游戏 weapp-adapter（提供 document/canvas/Image 等 polyfill）
game.js / game.json            微信小游戏入口与配置
project.config.json            微信开发者工具项目配置
images/ audio/                 游戏素材
dist/game.bundle.js            Vite 打包产物（微信端实际加载的代码）
```

## 开发与构建

### 浏览器调试

```bash
npm install
npm run dev          # 启动 Vite dev server，默认 http://localhost:5173
```

### 构建微信小游戏 bundle

```bash
npm run build        # tsc 类型检查 + Vite 打包到 dist/game.bundle.js
```

随后用**微信开发者工具**打开项目根目录（编译类型为「小游戏」）。入口 `game.js` 会先加载 `libs/weapp-adapter.js`，再加载打包好的 `dist/game.bundle.js`。

## 微信小游戏适配要点

微信运行时与浏览器差异很大，以下是本项目踩坑后形成的关键适配（细节见各文件注释）：

- **资源加载**：Phaser 4 的 loader 全程依赖 `XMLHttpRequest`，微信不提供。因此微信端**绕过 loader**，在 `BootScene.create()` 中用 `wx.createImage()` 加载图片，并轮询 `img.width` 判断就绪（模拟器里 `onload` 回调不触发），超时则用纯色占位纹理兜底，避免启动死锁。
- **渲染缩放**：固定 1280px 设计分辨率 + `Scale.NONE`。Phaser 的自动缩放模式会读取 DOM 父节点并监听 window resize，微信无法满足导致黑屏，所以自己管理画布尺寸。
- **触摸坐标**：重写 `ScaleManager.updateBounds` / `transformX` / `transformY`，把微信上报的逻辑像素触摸坐标映射到设计分辨率（微信画布无 `getBoundingClientRect`）。
- **主循环驱动**：微信运行时里 Phaser 内部的 `requestAnimationFrame` 只跑一帧就不再调度，游戏单帧冻结。改用 `wx.requestAnimationFrame` 自驱动 Phaser 的 TimeStep。
- **音频**：微信端用 `wx.createInnerAudioContext()`（无 XHR 无法走 Phaser 音频 loader），BGM 存入 registry 单例避免重复叠加，音效用一次性短生命周期 context 以支持快速重叠播放。
- **补丁时机**：上述触碰 `game.scale` / `game.input` 的补丁只能在 Phaser 完全 boot 后生效，而微信 realm 里 `new Phaser.Game()` 后的各类 boot 钩子都不可达，所以统一在 `BootScene.create()` 里同步应用。

## License

[MIT](LICENSE)
