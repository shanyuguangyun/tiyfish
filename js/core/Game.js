/**
 * Game 主循环 - 管理 Canvas、触摸事件、场景切换与渲染调度
 */
import { state } from './GameState.js';
import { drawToast } from './Draw.js';
import { assets } from './Assets.js';
import { IntroScene } from '../scenes/IntroScene.js';
import { MapSelectScene } from '../scenes/MapSelectScene.js';
import { VillageScene } from '../scenes/VillageScene.js';
import { PondScene } from '../scenes/PondScene.js';

export class Game {
  constructor() {
    this.canvas = wx.createCanvas();
    this.ctx = this.canvas.getContext('2d');
    this.W = 0;
    this.H = 0;
    this.scenes = {};
    this.scene = null;
    this.toast = { msg: '', until: 0 };
    this._resize();
    wx.onWindowResize(() => this._resize());

    this.scenes.intro = new IntroScene(this);
    this.scenes.map = new MapSelectScene(this);
    this.scenes.village = new VillageScene(this);
    this.scenes.pond = new PondScene(this);

    // 首次进入显示开场，之后直接进村庄
    const first = !state.save.seenIntro;
    if (first) {
      this.switchScene('intro');
      state.save.seenIntro = true;
      state.dirty();
    } else {
      this.switchScene('village');
    }

    wx.onTouchStart((e) => this._touch(e, 'start'));
    wx.onTouchEnd((e) => this._touch(e, 'end'));
    // 来电 / 系统手势 / 切后台会打断触摸：按「松手」处理，避免遛鱼时「按住收线」卡死
    if (typeof wx.onTouchCancel === 'function') wx.onTouchCancel((e) => this._touch(e, 'end'));

    // 异步加载素材（像素贴图就位后自动启用）
    assets.load().then(() => { this._assetsReady = true; });
  }

  _resize() {
    const info = wx.getSystemInfoSync();
    this.W = info.windowWidth;
    this.H = info.windowHeight;
    // 整数缩放 + 关闭平滑，营造像素颗粒感
    this.canvas.width = this.W;
    this.canvas.height = this.H;
    this.ctx.imageSmoothingEnabled = true;
  }

  switchScene(name, data = null) {
    const scene = this.scenes[name];
    if (!scene) return;
    this.scene = scene;
    this.scene.enter(data);
    state.currentScene = name;
  }

  showToast(msg, ms = 1800) {
    this.toast.msg = msg;
    this.toast.until = Date.now() + ms;
  }

  _touch(e, phase) {
    const t = e.changedTouches[0];
    if (!t) return;
    const x = t.clientX, y = t.clientY;
    if (this.scene) {
      if (phase === 'start') this.scene.onTouchStart(x, y);
      else this.scene.onTouchEnd(x, y);
    }
  }

  run() {
    // 逻辑按固定 60Hz 步进：画面帧率高低（60/120Hz、掉帧）都不影响砍竹/挖土/换饵/收竿/咬钩的时长
    const STEP = 1000 / 60;
    let last = Date.now();
    let acc = 0;
    const loop = () => {
      const now = Date.now();
      let dt = now - last;
      last = now;
      if (dt < 0) dt = 0;
      if (dt > 120) dt = 120;      // 切后台回来/长卡顿：最多补 7 步，不让人物瞬移
      acc += dt;
      let steps = 0;
      while (acc >= STEP && steps < 5) {
        acc -= STEP;
        this._update();
        steps += 1;
      }
      if (acc > STEP * 2) acc = 0;   // 追不上就丢掉积压，避免越拖越卡
      this._render();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  _update() {
    if (this.scene) this.scene.update();
    if (this.toast.msg && Date.now() > this.toast.until) this.toast.msg = '';
    state.persist();
  }

  _render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.W, this.H);
    if (this.scene) this.scene.render(ctx, this.W, this.H);
    drawToast(ctx, this.toast.msg, this.W, this.H);
  }
}
