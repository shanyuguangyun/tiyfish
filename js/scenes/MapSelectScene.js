/**
 * 选图场景 - 5 张地图卡片选择（底图 + 卡片）
 */
import { state } from '../core/GameState.js';
import { drawTopBar, hitRect, roundRect, drawButton, coverRect, drawCover, drawCard } from '../core/Draw.js';
import { assets } from '../core/Assets.js';
import { MAPS, isUnlocked, unlockHint } from '../data/Map.js';

const BG_ASPECT = 560 / 980;

export class MapSelectScene {
  constructor(game) {
    this.game = game;
    this.selected = null;
    this.t = 0;
  }

  enter() {
    this.selected = null;
    if (!state.currentMap) state.currentMap = 'village_river';
  }

  update() { this.t += 1; }

  onTouchStart(x, y) {}

  _layout(W, H) {
    const top = 118;
    const cardH = 84, gap = 12;
    return { top, cardH, gap };
  }

  onTouchEnd(x, y) {
    const W = this.game.W, H = this.game.H;
    if (hitRect(x, y, 14, H - 66, 92, 44)) {
      this.game.switchScene('village');
      return;
    }
    const L = this._layout(W, H);
    MAPS.forEach((m, i) => {
      const cy = L.top + i * (L.cardH + L.gap);
      if (hitRect(x, y, 16, cy, W - 32, L.cardH)) {
        if (!isUnlocked(m, state)) {
          this.game.showToast(unlockHint(m));
          return;
        }
        state.currentMap = m.id;
        this.game.switchScene('pond');
      }
    });
  }

  render(ctx, W, H) {
    // 背景：村庄底图压暗
    const img = assets.get('bg_village');
    if (img) drawCover(ctx, img, W, H, BG_ASPECT);
    else {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#9ed8f0');
      g.addColorStop(1, '#d8f0e0');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.fillStyle = 'rgba(18,28,20,0.58)';
    ctx.fillRect(0, 0, W, H);

    drawTopBar(ctx, state, W);

    // 标题
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff7e0';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText('今天去哪儿钓鱼？', W / 2, 88);
    ctx.fillStyle = 'rgba(255,247,224,0.65)';
    ctx.font = '12px sans-serif';
    ctx.fillText('选好去处，直接去水边挑位置抛竿', W / 2, 112);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    const L = this._layout(W, H);
    MAPS.forEach((m, i) => {
      const cy = L.top + i * (L.cardH + L.gap);
      this._drawCard(ctx, W, 16, cy, W - 32, L.cardH, m, isUnlocked(m, state), i);
    });

    drawButton(ctx, 14, H - 66, 92, 44, '回村庄', { fill: '#6a6a6a', fontSize: 14 });
  }

  _drawCard(ctx, W, x, y, w, h, map, unlocked, idx) {
    const cur = state.currentMap === map.id;

    // 卡片底 + 阴影
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.28)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = unlocked ? 'rgba(252,248,238,0.96)' : 'rgba(210,206,196,0.82)';
    roundRect(ctx, x, y, w, h, 16);
    ctx.fill();
    ctx.restore();

    // 左侧色条
    ctx.fillStyle = unlocked ? map.color : '#a8a49a';
    roundRect(ctx, x, y, 8, h, 4);
    ctx.fill();

    // 图标圆底
    const ix = x + 34, iy = y + h / 2;
    ctx.fillStyle = unlocked ? map.color : '#b8b4aa';
    ctx.beginPath();
    ctx.arc(ix, iy, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = '26px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(map.icon, ix, iy + 2);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    // 名称 / 描述
    ctx.fillStyle = unlocked ? '#2a1a08' : '#7a766c';
    ctx.font = 'bold 17px sans-serif';
    ctx.fillText(map.name, x + 70, y + 32);
    ctx.font = '12px sans-serif';
    ctx.fillStyle = unlocked ? '#6a5a3a' : '#8a867c';
    ctx.fillText(map.desc, x + 70, y + 54);
    ctx.font = '11px sans-serif';
    ctx.fillStyle = unlocked ? '#3f8f4f' : '#b05050';
    ctx.fillText(unlocked ? (cur ? '· 当前所在' : '· 可去') : unlockHint(map), x + 70, y + 73);
  }
}
