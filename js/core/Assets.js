/**
 * 素材加载系统
 * 图片放 images/ 目录，在 SPRITES 里登记即可。
 * 加载失败（文件不存在）会静默跳过，代码绘制兜底。
 */
const SPRITES = {
  bg_village: 'images/bg_village.png',   // 村庄底图
  bg_river: 'images/bg_river.png',       // 河边底图
  bg_dinner: 'images/bg_dinner.png',     // 开场吃饭底图
  char_cat: 'images/char_cat.png',       // 主角（橘猫·正面）
  char_cat_back: 'images/char_cat_back.png', // 主角（橘猫·背面）
};

class Assets {
  constructor() {
    this.images = {};
    this.loaded = false;
    this._pending = null;
  }

  load() {
    if (this._pending) return this._pending;
    this._pending = new Promise((resolve) => {
      const keys = Object.keys(SPRITES);
      let pending = keys.length;
      const done = () => {
        if (--pending <= 0) { this.loaded = true; resolve(); }
      };
      if (keys.length === 0) { this.loaded = true; resolve(); return; }
      keys.forEach((key) => {
        try {
          const img = wx.createImage();
          img.onload = () => { this.images[key] = img; done(); };
          img.onerror = () => { done(); };
          img.src = SPRITES[key];
        } catch (e) {
          done();
        }
      });
    });
    return this._pending;
  }

  get(key) {
    const img = this.images[key];
    return img && img.width > 0 ? img : null;
  }

  getFish(fishId) {
    return this.get('fish_' + fishId);
  }
}

export const assets = new Assets();
export { SPRITES };
