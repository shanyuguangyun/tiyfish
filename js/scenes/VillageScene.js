/**
 * 村庄场景（底图驱动 + 2D 走动 + 动作动画）
 * 底图：images/bg_village.png
 * 布局顺序：底图 -> 门 -> 土坑 -> 交互标签 -> 主角 -> 倒下的竹子/蚯蚓 -> 粒子 -> HUD
 * 主角可以走到画面任意位置（斜着走），走到交互点后自动播放动作
 */
import { state } from '../core/GameState.js';
import { drawTopBar, hitRect, roundRect, drawButton, coverRect, drawCover, drawTopShade, drawCard } from '../core/Draw.js';
import { Character } from '../core/Character.js';
import { Effects } from '../core/Effects.js';
import { assets } from '../core/Assets.js';
import { makeRod, rollQuality, HOOK_QUALITY, LINE_TYPES, ROD_TYPES, SHOP_ITEMS } from '../data/Gear.js';

const VIEWS = { main: 'main', craft: 'craft', hook: 'hook', shop: 'shop' };

// 底图比例（宽/高）
const BG_ASPECT = 480 / 840;

// 可走区域（底图纵向比例）
const WALK_Y0 = 0.60;
const WALK_Y1 = 0.875;
const STAND_Y = 0.805;

// 交互点：hit 为可点击区域 [x0,y0,x1,y1]，tag 为气泡位置，stand 为主角站位（底图比例）
const SPOTS = {
  bamboo: { label: '砍竹子', act: '砍竹', hit: [0.00, 0.20, 0.33, 0.68], tag: [0.17, 0.525], stand: [0.24, 0.66] },
  field: { label: '挖蚯蚓', act: '挖蚯蚓', hit: [0.30, 0.42, 0.70, 0.70], tag: [0.52, 0.555], stand: [0.48, 0.672] },
  house: { label: '回家', act: '进屋', hit: [0.62, 0.32, 1.00, 0.64], tag: [0.816, 0.452], stand: [0.816, 0.592] },
};

// 房门区域（底图比例）
const DOOR = { fx0: 0.799, fx1: 0.836, fy0: 0.474, fy1: 0.537 };

// 现实节奏：一根竹子要砍 4 刀，一条蚯蚓要翻 3 铲土；每刀/每铲都耗体力
const CHOP_NEED = 4;
const DIG_NEED = 3;
const CHOP_STAMINA = 2;
const DIG_STAMINA = 2;
const SWING_FRAMES = 44;   // 每刀/每铲动作时长（帧）
const HIT_FRAME = 14;      // 力道落在这一帧
const DIG_HIT_FRAME = 10;
const DIG_YIELD_FRAME = 24; // 第 3 铲之后，过一会儿才翻出蚯蚓

export class VillageScene {
  constructor(game) {
    this.game = game;
    this.char = new Character(120, 400);
    this.effects = new Effects();
    this.view = VIEWS.main;
    this.pendingSpot = null;
    this.activeSpot = null;
    this.action = null;
    this.soil = null;          // 挖蚯蚓翻出来的一小堆松土（只保留一个）
    this.chopCount = 0;        // 当前这根竹子已经砍了几刀
    this.digCount = 0;         // 当前这一处已经翻了几铲土
    this.stalks = [];
    this.worm = null;
    this.hook = null;          // 绑钩：按住拉线小游戏状态
    this.door = { open: 0, target: 0 };
    this.doorCenter = { x: 0, y: 0 };
    this.homeFrom = { x: 0, y: 0 };
    this.t = 0;
  }

  /* ---------- 布局 ---------- */
  _bg(W, H) {
    return coverRect(BG_ASPECT, W, H);
  }

  _pt(fx, fy) {
    const b = this._bg(this.game.W, this.game.H);
    return { x: b.dx + fx * b.dw, y: b.dy + fy * b.dh };
  }

  _hud(W, H) {
    const y = H - 106, h = 46, gap = 10, pad = 14;
    const bw = (W - pad * 2 - gap * 2) / 3;
    return [
      { key: 'craft', label: '制作', x: pad, y, w: bw, h },
      { key: 'shop', label: '商店', x: pad + bw + gap, y, w: bw, h },
      { key: 'fish', label: '去钓鱼', x: pad + (bw + gap) * 2, y, w: bw, h, primary: true },
    ];
  }

  enter() {
    this.view = VIEWS.main;
    this.hook = null;
    this.pendingSpot = null;
    this.activeSpot = null;
    this.action = null;
    this.effects.clear();
    // 砍到一半的竹子 / 挖到一半的土坑保留：离开村子再回来接着砍、接着挖
    // （this.soil / this.chopCount / this.digCount 不再清零）
    this.stalks = [];
    this.worm = null;
    this.door.open = 0;
    this.door.target = 0;
    const W = this.game.W, H = this.game.H;
    const b = this._bg(W, H);
    this.char.height = Math.round(H * 0.078);
    this.char.visible = true;
    this.char.alpha = 1;
    this.char.clearPose();
    this.char.y = b.dy + STAND_Y * b.dh;
    if (!this.char.x || this.char.x < 10) this.char.x = W * 0.35;
    this.char.x = Math.max(W * 0.08, Math.min(W * 0.92, this.char.x));
    this.char.stop();
    this.doorCenter = {
      x: b.dx + ((DOOR.fx0 + DOOR.fx1) / 2) * b.dw,
      y: b.dy + DOOR.fy1 * b.dh + 2,
    };
  }

  update() {
    this.t += 1;
    const W = this.game.W, H = this.game.H;
    const b = this._bg(W, H);

    this.char.update();
    this.effects.update();

    // 主角纵深缩放（越靠上越小）
    if (!(this.action && this.action.type === 'home')) {
      const fy = (this.char.y - b.dy) / b.dh;
      const k = Math.max(0, Math.min(1, (fy - WALK_Y0) / (WALK_Y1 - WALK_Y0)));
      this.char.scale = 0.8 + 0.2 * k;
    }

    // 松土堆（只保留一个，慢慢淡化消失；还没挖出蚯蚓就离开的话，土堆留着）
    if (this.soil) {
      const so = this.soil;
      so.r += (so.max - so.r) * 0.18;
      if (--so.life <= 0) {
        if (this.digCount > 0) {
          so.life = 1e9;
          so.stage = this.digCount;
        } else {
          this.soil = null;
        }
      }
    }
    // 倒下的竹子
    for (let i = this.stalks.length - 1; i >= 0; i--) {
      const s = this.stalks[i];
      if (!s.landed) {
        s.vy += 0.4;
        s.y += s.vy;
        s.rot += s.vr;
        if (s.y >= s.groundY) {
          s.y = s.groundY;
          s.rot = Math.PI / 2 - 0.08;
          s.landed = true;
        }
      }
      if (--s.life <= 0) this.stalks.splice(i, 1);
    }
    // 蚯蚓
    if (this.worm) {
      this.worm.t += 1;
      if (--this.worm.life <= 0) this.worm = null;
    }
    // 门开合（指数逼近）
    const d = this.door;
    d.open += (d.target - d.open) * 0.22;
    if (Math.abs(d.target - d.open) < 0.012) d.open = d.target;

    // 动作推进
    if (this.action) {
      this._updateAction();
    }

    // 绑钩：按住拉线
    if (this.hook) this._updateHook();
  }

  /* ---------- 输入 ---------- */
  onTouchStart(x, y) {
    if (this.view === VIEWS.hook) { this._hookPress(); return; }
    if (this.view !== VIEWS.main) return;
    const W = this.game.W, H = this.game.H;
    // HUD 交给 onTouchEnd
    for (const b of this._hud(W, H)) {
      if (hitRect(x, y, b.x, b.y, b.w, b.h)) return;
    }
    if (y < 52) return;
    if (this.action) return; // 动作播放中不响应移动

    // 命中交互点：先走过去，到了停下；再点一次才真正动手
    for (const key of Object.keys(SPOTS)) {
      const sp = SPOTS[key];
      const p0 = this._pt(sp.hit[0], sp.hit[1]);
      const p1 = this._pt(sp.hit[2], sp.hit[3]);
      if (x >= p0.x && x <= p1.x && y >= p0.y && y <= p1.y) {
        const st = this._pt(sp.stand[0], sp.stand[1]);
        const near = this.char.arrived && Math.hypot(this.char.x - st.x, this.char.y - st.y) < 14;
        this.activeSpot = key;
        if (near) {
          this._startAction(key);
        } else {
          this.pendingSpot = key;
          this.char.moveTo(st.x, st.y);
        }
        return;
      }
    }
    // 点地面：走过去（二维）
    this.activeSpot = null;
    this.pendingSpot = null;
    const b = this._bg(W, H);
    const fx = Math.max(0.07, Math.min(0.93, (x - b.dx) / b.dw));
    const fy = Math.max(WALK_Y0, Math.min(WALK_Y1, (y - b.dy) / b.dh));
    const p = this._pt(fx, fy);
    this.char.moveTo(p.x, p.y);
  }

  onTouchEnd(x, y) {
    if (this.view === VIEWS.hook) { this._hookRelease(); return; }
    if (this.view === VIEWS.craft) return this._handleCraft(x, y);
    if (this.view === VIEWS.shop) return this._handleShop(x, y);
    const W = this.game.W, H = this.game.H;
    for (const b of this._hud(W, H)) {
      if (hitRect(x, y, b.x, b.y, b.w, b.h)) {
        if (b.key === 'craft') this.view = VIEWS.craft;
        else if (b.key === 'shop') this.view = VIEWS.shop;
        else if (b.key === 'fish') this.game.switchScene('map');
        return;
      }
    }
  }

  /* ---------- 动作 ---------- */
  _startAction(key) {
    if (key === 'bamboo') this._startChop();
    else if (key === 'field') this._startDig();
    else if (key === 'house') this._startHome();
  }

  _startChop() {
    if (state.stamina < CHOP_STAMINA) {
      this.game.showToast('体力不足，先回家休息');
      return;
    }
    if (this.chopCount >= CHOP_NEED) this.chopCount = 0;
    this.char.facing = -1; // 面向竹林
    this.char.setPose('chop', SWING_FRAMES);
    this.action = { type: 'chop', t: 0 };
  }

  _startDig() {
    if (state.stamina < DIG_STAMINA) {
      this.game.showToast('体力不足，先回家休息');
      return;
    }
    if (this.digCount >= DIG_NEED) this.digCount = 0;
    this.char.facing = 1;
    this.char.setPose('dig', SWING_FRAMES);
    this.action = { type: 'dig', t: 0 };
  }

  _startHome() {
    this.action = { type: 'home', stage: 'open', t: 0 };
    this.door.target = 1;
    this.homeFrom = { x: this.char.x, y: this.char.y };
  }

  _updateAction() {
    const a = this.action;
    const h = this.char.height * this.char.scale;
    const fy = this.char.facing;

    if (a.type === 'chop') {
      a.t += 1;
      if (a.t === HIT_FRAME) {
        const bx = this.char.x + fy * h * 0.55;
        const by = this.char.y - h * 0.55;
        // 每一刀：木屑 + 少量竹叶
        this.effects.burst(bx, by, 8, {
          colors: ['#e8d9a0', '#c9a85a', '#9ad06a'], angle: -Math.PI / 2, spread: 2.4,
          speed: 3, size: 3.4, life: 32, g: 0.16, shape: 'square', vr: 0.5,
        });
        this.effects.burst(bx - h * 0.2, this.char.y - h * 2.6, 5, {
          colors: ['#4a9a4a', '#6ab84a', '#2f7a3a'], angle: Math.PI / 2, spread: 1.5,
          speed: 1.4, size: 4, life: 60, g: 0.04, shape: 'leaf', vr: 0.28, vx: -0.3,
        });
        state.costStamina(CHOP_STAMINA);
        this.chopCount += 1;

        if (this.chopCount >= CHOP_NEED) {
          // 最后一刀：竹子折断倒下，掉一根竹子
          this.effects.burst(bx - h * 0.2, this.char.y - h * 2.8, 14, {
            colors: ['#4a9a4a', '#6ab84a', '#2f7a3a'], angle: Math.PI / 2, spread: 1.6,
            speed: 1.8, size: 4.4, life: 78, g: 0.04, shape: 'leaf', vr: 0.3, vx: -0.4,
          });
          this.effects.text(bx, this.char.y - h * 1.15, '咔嚓！倒了', { color: '#ffe9a8', size: 17 });
          this.stalks.push({
            x: bx - h * 0.12, y: this.char.y - h * 2.2, vy: 0.5, rot: 0, vr: 0.085,
            len: h * 1.9, landed: false, life: 240, groundY: this.char.y - h * 0.12,
          });
          state.addItem('bamboo', 1);
          this.chopCount = 0;
          this.game.showToast('砍到一根竹子');
        } else {
          // 这一刀没断：竹身晃一下，飘字显示进度
          this.effects.text(bx, this.char.y - h * 1.15, `咔嚓 ${this.chopCount}/${CHOP_NEED}`, { color: '#ffe9a8', size: 14 });
        }
      }
      if (a.t >= SWING_FRAMES) {
        this.char.clearPose();
        this.action = null;
      }
      return;
    }

    if (a.type === 'dig') {
      a.t += 1;
      const hx = this.char.x + fy * h * 0.42;
      const hy = this.char.y - 2;
      if (a.t === DIG_HIT_FRAME) {
        state.costStamina(DIG_STAMINA);
        this.digCount += 1;
        // 松土堆只有一堆，越挖越大；不是每铲都有蚯蚓
        const stage = Math.min(DIG_NEED, this.digCount);
        this.soil = { x: hx, y: hy, r: 0, max: h * (0.2 + stage * 0.055), life: 260, stage };
      }
      if (a.t === 12 || a.t === 24 || a.t === 36) {
        this.effects.burst(hx, hy, 5, {
          colors: ['#8a6a3a', '#6a4a2a', '#a8824a'], angle: -Math.PI / 2, spread: 2.0,
          speed: 2.2, size: 2.6, life: 24, g: 0.22, shape: 'square', vr: 0.5,
        });
      }
      if (a.t === DIG_YIELD_FRAME && this.digCount >= DIG_NEED) {
        // 翻到第三铲，才从土里钻出一条蚯蚓
        this.effects.text(hx, hy - h * 0.7, '有蚯蚓！', { color: '#ffd0d8', size: 15 });
        this.worm = { x: hx, y: hy, t: 0, life: 90 };
        // 挖到的蚯蚓直接进饵料袋（钓鱼时就是用它）
        state.addBait('earthworm', 1);
        this.digCount = 0;
        // 偶尔土里还刨出点能卖钱的废品
        if (Math.random() < 0.35) {
          state.addMoney(1);
          this.game.showToast('挖到一条蚯蚓，还刨出个废品卖了 ¥1');
        } else {
          this.game.showToast('挖到一条蚯蚓');
        }
      }
      if (a.t >= SWING_FRAMES) {
        this.char.clearPose();
        this.action = null;
      }
      return;
    }

    if (a.type === 'home') {
      a.t += 1;
      const dc = this.doorCenter;
      const from = this.homeFrom;
      if (a.stage === 'open') {
        if (this.door.open > 0.8) { a.stage = 'enter'; a.t = 0; }
      } else if (a.stage === 'enter') {
        const k = Math.min(1, a.t / 22);
        this.char.x = dc.x;
        this.char.y = from.y + (dc.y - from.y) * k;
        this.char.scale = 0.82 - 0.27 * k;
        this.char.alpha = 1 - k;
        this.char.moving = true;
        this.char.walkT += 0.18;
        if (k >= 1) {
          this.char.visible = false;
          this.char.moving = false;
          this.door.target = 0;
          a.stage = 'close';
          a.t = 0;
        }
      } else if (a.stage === 'close') {
        if (this.door.open < 0.15) {
          a.stage = 'rest';
          a.t = 0;
          state.stamina = state.maxStamina;
          this.game.showToast('进屋歇了会儿，体力回满');
        }
      } else if (a.stage === 'rest') {
        if (a.t >= 34) {
          this.door.target = 1;
          a.stage = 'open2';
          a.t = 0;
        }
      } else if (a.stage === 'open2') {
        if (this.door.open > 0.8) {
          a.stage = 'exit';
          a.t = 0;
          this.char.visible = true;
          this.char.alpha = 0;
          this.char.scale = 0.55;
          this.char.x = dc.x;
          this.char.y = dc.y;
        }
      } else if (a.stage === 'exit') {
        const k = Math.min(1, a.t / 24);
        this.char.x = dc.x;
        this.char.y = dc.y + (from.y - dc.y) * k;
        this.char.scale = 0.55 + 0.27 * k;
        this.char.alpha = k;
        this.char.moving = true;
        this.char.walkT += 0.18;
        if (k >= 1) {
          this.char.alpha = 1;
          this.char.moving = false;
          this.door.target = 0;
          a.stage = 'close2';
          a.t = 0;
        }
      } else if (a.stage === 'close2') {
        if (this.door.open < 0.08) {
          this.door.open = 0;
          this.action = null;
          this.char.clearPose();
        }
      }
    }
  }

  _buyLine() {
    if (state.money < 1) return this.game.showToast('钱不够，需要 ¥1');
    state.costMoney(1);
    state.addItem('line', 1);
    this.game.showToast('买到一截鹅毛鱼线');
  }

  /* ---------- 制作 / 绑钩 / 商店 ---------- */
  _panelBtns(W, H) {
    return { back: { x: 14, y: H - 66, w: 88, h: 44 } };
  }

  _handleCraft(x, y) {
    const W = this.game.W, H = this.game.H;
    const back = this._panelBtns(W, H).back;
    if (hitRect(x, y, back.x, back.y, back.w, back.h)) { this.view = VIEWS.main; return; }
    const card = this._card(W, H);
    if (hitRect(x, y, card.x, card.y + 132, card.w, 46)) return this._buyLine();
    const can = state.hasItem('bamboo') && state.hasItem('line');
    if (hitRect(x, y, card.x, card.y + 190, card.w, 52)) {
      if (!state.hasItem('bamboo')) return this.game.showToast('没有竹子，先去竹林砍');
      if (!state.hasItem('line')) return this.game.showToast('没有鱼线，先花 ¥1 买一截');
      if (!can) return;
      this._startHook();
    }
  }

  /* ---------- 绑钩：按住使劲拉线，松手定型 ---------- */
  _startHook() {
    state.removeItem('bamboo', 1);
    state.removeItem('line', 1);
    this.view = VIEWS.hook;
    this.effects.clear();
    this.hook = {
      tension: 0, holding: false, state: 'pull', t: 0,
      quality: null, shake: 0, doneT: 0,
    };
  }

  _updateHook() {
    const hk = this.hook;
    hk.t += 1;
    if (hk.state === 'pull') {
      if (hk.holding) {
        hk.tension += 0.0105;
        hk.shake = Math.min(1, hk.tension * 1.05);
        if (hk.tension >= 1.0) this._finishHook('snap');
      } else {
        hk.tension = Math.max(0, hk.tension - 0.045);
        hk.shake *= 0.82;
      }
    } else {
      hk.doneT += 1;
      hk.shake *= 0.9;
      if (hk.state === 'snap') hk.tension = Math.max(0, hk.tension - 0.05);
    }
  }

  _hookPress() {
    const hk = this.hook;
    if (!hk) return;
    if (hk.state === 'pull') hk.holding = true;
    else if (hk.doneT > 24) this._closeHook();
  }

  _hookRelease() {
    const hk = this.hook;
    if (!hk || hk.state !== 'pull' || !hk.holding) return;
    hk.holding = false;
    const t = hk.tension;
    let q;
    if (t < 0.20) q = 'rough';
    else if (t < 0.45) q = 'normal';
    else if (t < 0.66) q = 'fine';
    else if (t < 0.90) q = 'perfect';
    else q = 'normal'; // 拉太狠，结有点伤
    this._finishHook('done', q, t);
  }

  _finishHook(stateName, qualityKey, tension) {
    const hk = this.hook;
    if (!hk || hk.state !== 'pull') return;
    hk.state = stateName;
    hk.doneT = 0;
    hk.tension = Math.min(1.05, tension === undefined ? hk.tension : tension);

    const q = stateName === 'snap' ? 'rough' : qualityKey;
    hk.quality = q;
    if (stateName === 'snap') {
      hk.holding = false;
      this.game.showToast('线绷断了！凑合绑了个钩');
    }

    // 自制竹竿：品质系数接绑钩结果
    const mult = HOOK_QUALITY[q].mult;
    const rod = makeRod('bamboo', mult);
    const hook = { quality: q, name: HOOK_QUALITY[q].name, mult };
    const line = { kind: 'line', type: 'thin', name: LINE_TYPES.thin.name, pull: 2 * mult };
    state.save.gear.rod = rod;
    state.save.gear.hook = hook;
    state.save.gear.line = line;
    state.save.equipped.rod = rod;
    state.save.equipped.line = line;
    state.save.equipped.hook = hook;
    state.dirty();

    this.effects.burst(this.game.W / 2, this.game.H * 0.34, 10, {
      colors: ['#fff3c4', '#ffe08a', '#ffffff'], angle: -Math.PI / 2, spread: 2.6,
      speed: 2.6, size: 2.6, life: 34, g: 0.12, shape: 'square', vr: 0.5,
    });
  }

  _closeHook() {
    this.hook = null;
    this.effects.clear();
    this.view = VIEWS.main;
    const rod = state.save.equipped.rod;
    if (rod) this.game.showToast(`制得「${rod.name}」，拉力 ${rod.pull.toFixed(1)} 斤`);
  }

  _shopList() { return SHOP_ITEMS; }

  _shopLayout(W, H) {
    const w = Math.min(W - 32, 360);
    const items = this._shopList();
    const rowH = 46, gap = 6;
    const h = 62 + items.length * (rowH + gap) + 46;   // 底部留够放提示文字的空间
    const x = (W - w) / 2, y = Math.max(70, (H - h) / 2 - 30);
    return { x, y, w, h, rowH, gap, items };
  }

  _handleShop(x, y) {
    const W = this.game.W, H = this.game.H;
    const back = this._panelBtns(W, H).back;
    if (hitRect(x, y, back.x, back.y, back.w, back.h)) { this.view = VIEWS.main; return; }
    const c = this._shopLayout(W, H);
    const list = c.items;
    list.forEach((it, i) => {
      const iy = c.y + 62 + i * (c.rowH + c.gap);
      if (hitRect(x, y, c.x + 12, iy, c.w - 24, c.rowH)) {
        if (state.money < it.price) return this.game.showToast('钱不够');
        this._buy(it);
      }
    });
  }

  _buy(item) {
    state.costMoney(item.price);
    if (item.type === 'rod') {
      const q = rollQuality(ROD_TYPES[item.rodType].qualityRange);
      const rod = makeRod(item.rodType, q);
      state.save.gear.rod = rod;
      state.save.equipped.rod = rod;
      state.dirty();
      this.game.showToast(`买到${rod.name}，拉力 ${rod.pull.toFixed(1)} 斤`);
    } else if (item.type === 'line') {
      const q = rollQuality(LINE_TYPES[item.lineType].qualityRange);
      const line = { kind: 'line', type: item.lineType, name: LINE_TYPES[item.lineType].name, pull: LINE_TYPES[item.lineType].basePull * q };
      state.save.gear.line = line;
      state.save.equipped.line = line;
      state.dirty();
      this.game.showToast(`买到${line.name}`);
    } else if (item.type === 'bait') {
      state.addBait(item.baitType, item.count);
      this.game.showToast(`买到${item.name}`);
    } else {
      state.save.inventory[item.type] = (state.save.inventory[item.type] || 0) + 1;
      state.dirty();
      this.game.showToast(`买到${item.name}`);
    }
  }

  /* ---------- 渲染 ---------- */
  render(ctx, W, H) {
    this._drawBg(ctx, W, H);

    if (this.view === VIEWS.main) {
      this._renderMain(ctx, W, H);
    } else {
      drawTopBar(ctx, state, W);
      if (this.view === VIEWS.craft) this._renderCraft(ctx, W, H);
      else if (this.view === VIEWS.hook) this._renderHook(ctx, W, H);
      else if (this.view === VIEWS.shop) this._renderShop(ctx, W, H);
    }
  }

  _drawBg(ctx, W, H) {
    const img = assets.get('bg_village');
    if (img) {
      drawCover(ctx, img, W, H, BG_ASPECT);
    } else {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#8fc9e8');
      g.addColorStop(0.55, '#cfe8c0');
      g.addColorStop(1, '#7ab85a');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    drawTopShade(ctx, W);
  }

  _renderMain(ctx, W, H) {
    // 门（开合时覆盖底图）
    this._drawDoor(ctx, W, H);
    // 挖蚯蚓翻出的松土
    this._drawSoil(ctx);

    // 交互标签
    const pulse = 0.5 + 0.5 * Math.sin(this.t * 0.08);
    const readyKey = this._readySpot();
    for (const key of Object.keys(SPOTS)) {
      const sp = SPOTS[key];
      const p = this._pt(sp.tag[0], sp.tag[1]);
      const ready = readyKey === key;
      const need = key === 'bamboo' ? CHOP_NEED : key === 'field' ? DIG_NEED : 0;
      const cur = key === 'bamboo' ? this.chopCount : key === 'field' ? this.digCount : 0;
      let text = sp.label;
      if (need) text = `${sp.label} ${cur}/${need}`;
      if (ready) text = need ? `点一下${sp.act} ${cur}/${need}` : `点一下${sp.act}`;
      this._drawTag(ctx, p.x, p.y, text, this.activeSpot === key || ready, pulse, ready);
    }

    // 主角
    this.char.draw(ctx);

    // 到位后头顶的提示箭头
    if (readyKey) this._drawReadyHint(ctx);

    // 倒下的竹子 / 蚯蚓
    this._drawStalks(ctx);
    this._drawWorm(ctx);

    // 粒子与飘字
    this.effects.draw(ctx);

    // 背包小条
    const inv = state.save.inventory;
    const rod = state.save.equipped.rod;
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const baitWorm = (inv.bait && inv.bait.earthworm) || 0;
    const txt = `竹 ${inv.bamboo || 0}  线 ${inv.line || 0}  蚯蚓 ${baitWorm}`;
    const tw = ctx.measureText(txt).width;
    ctx.fillStyle = 'rgba(20,30,20,0.42)';
    roundRect(ctx, 12, H - 144, tw + 20, 26, 13);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(txt, 22, H - 130);

    const rodTxt = rod ? `${rod.name} ${rod.pull.toFixed(1)}斤` : '还没有鱼竿';
    const rw = ctx.measureText(rodTxt).width;
    ctx.fillStyle = 'rgba(20,30,20,0.42)';
    roundRect(ctx, 12, H - 178, rw + 20, 26, 13);
    ctx.fill();
    ctx.fillStyle = rod ? '#ffe9a8' : '#ffd0d0';
    ctx.fillText(rodTxt, 22, H - 164);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    // 底部按钮
    for (const b of this._hud(W, H)) {
      drawButton(ctx, b.x, b.y, b.w, b.h, b.label, {
        fill: b.primary ? '#2f8f5b' : '#3b6ea5',
        fontSize: 15,
      });
    }

    drawTopBar(ctx, state, W);
  }

  /** 房门开合：门扇向内收窄，露出深色室内与暖光 */
  _drawDoor(ctx, W, H) {
    const open = this.door.open;
    if (open <= 0.002) return;
    const b = this._bg(W, H);
    const x0 = b.dx + DOOR.fx0 * b.dw;
    const x1 = b.dx + DOOR.fx1 * b.dw;
    const y0 = b.dy + DOOR.fy0 * b.dh;
    const y1 = b.dy + DOOR.fy1 * b.dh;
    const w = x1 - x0, h = y1 - y0;

    ctx.save();
    // 门洞：室内暗部 + 底部暖光
    ctx.fillStyle = '#1a1008';
    ctx.fillRect(x0, y0, w, h);
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, 'rgba(30,18,8,0.0)');
    g.addColorStop(0.55, 'rgba(120,70,25,0.45)');
    g.addColorStop(1, 'rgba(255,186,92,0.75)');
    ctx.fillStyle = g;
    ctx.fillRect(x0, y0, w, h);

    // 门扇（向内收窄，颜色对齐底图木门）
    const leafW = Math.max(1, w * (1 - open * 0.84));
    ctx.fillStyle = '#c79255';
    ctx.fillRect(x0, y0, leafW, h);
    ctx.fillStyle = '#9c6f3e';
    ctx.fillRect(x0 + leafW - Math.max(1, leafW * 0.16), y0, Math.max(1, leafW * 0.16), h);
    ctx.fillStyle = 'rgba(120,84,44,0.55)';
    if (leafW > 6) ctx.fillRect(x0 + leafW * 0.45, y0 + 2, 1, h - 4);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(x0, y0, w, 2);
    // 门框描边
    ctx.strokeStyle = 'rgba(90,60,30,0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 + 0.5, y0 + 0.5, w - 1, h - 1);

    // 门口暖光溢出
    ctx.globalAlpha = open * 0.45;
    const gl = ctx.createRadialGradient(x0 + w / 2, y1, 1, x0 + w / 2, y1, w * 2.2);
    gl.addColorStop(0, 'rgba(255,205,115,0.95)');
    gl.addColorStop(1, 'rgba(255,205,115,0)');
    ctx.fillStyle = gl;
    ctx.beginPath();
    ctx.ellipse(x0 + w / 2, y1 + 1, w * 2.2, h * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawSoil(ctx) {
    const so = this.soil;
    if (!so) return;
    const a = Math.min(1, so.life / 70);
    ctx.save();
    ctx.globalAlpha = a;
    // 松土堆（不是黑窟窿）：土黄色小土包 + 几粒碎土
    ctx.fillStyle = '#7d5c36';
    ctx.beginPath();
    ctx.ellipse(so.x, so.y, so.r * 1.25, so.r * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#9c7646';
    ctx.beginPath();
    ctx.ellipse(so.x - so.r * 0.16, so.y - so.r * 0.17, so.r * 0.86, so.r * 0.4, 0, 0, Math.PI * 2);
    ctx.fill();
    // 翻开的一小块深色土
    ctx.fillStyle = 'rgba(94,66,38,0.6)';
    ctx.beginPath();
    ctx.ellipse(so.x + so.r * 0.26, so.y + so.r * 0.03, so.r * 0.32, so.r * 0.14, 0, 0, Math.PI * 2);
    ctx.fill();
    // 碎土粒
    ctx.fillStyle = '#6a4a2a';
    const seed = [[-0.95, 0.26], [0.72, -0.2], [1.08, 0.3], [-0.5, -0.3], [0.3, 0.38]];
    for (const [dx, dy] of seed) {
      ctx.beginPath();
      ctx.arc(so.x + dx * so.r, so.y + dy * so.r, Math.max(1.4, so.r * 0.11), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** 猫已站到交互点，等玩家再点一下 */
  _readySpot() {
    if (this.action || !this.pendingSpot) return null;
    const sp = SPOTS[this.pendingSpot];
    if (!sp) return null;
    const st = this._pt(sp.stand[0], sp.stand[1]);
    if (this.char.arrived && Math.hypot(this.char.x - st.x, this.char.y - st.y) < 14) return this.pendingSpot;
    return null;
  }

  _drawReadyHint(ctx) {
    const c = this.char;
    const h = c.height * c.scale;
    const bob = Math.sin(this.t * 0.18) * 3;
    const x = c.x, y = c.y - h - 14 + bob;
    ctx.save();
    ctx.fillStyle = 'rgba(255,214,107,0.95)';
    ctx.strokeStyle = 'rgba(90,60,10,0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - 4, y + 9);
    ctx.lineTo(x + 4, y + 9);
    ctx.lineTo(x, y + 16);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#5a3a00';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('!', x, y + 1);
    ctx.restore();
  }

  _drawStalks(ctx) {
    for (const s of this.stalks) {
      const a = Math.min(1, s.life / 50);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(s.x, s.y);
      ctx.rotate(s.rot);
      ctx.fillStyle = '#5aa84a';
      ctx.fillRect(-3, -s.len, 6, s.len);
      ctx.fillStyle = '#3f8a3a';
      for (let i = 1; i < 4; i++) ctx.fillRect(-3, (-s.len * i) / 4, 6, 2.5);
      ctx.fillStyle = '#4a9a4a';
      for (let i = 0; i < 3; i++) {
        ctx.save();
        ctx.translate(0, -s.len + i * 14);
        ctx.rotate(-0.6 - i * 0.5);
        ctx.beginPath();
        ctx.ellipse(10, 0, 12, 4, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }
  }

  _drawWorm(ctx) {
    const w = this.worm;
    if (!w) return;
    const h = this.char.height * this.char.scale;
    const k = Math.min(1, w.t / 16);
    const a = Math.min(1, w.life / 24);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.strokeStyle = '#e88a9a';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    const rise = h * 0.3 * k;
    for (let i = 0; i <= 8; i++) {
      const p = i / 8;
      const px = w.x + Math.sin(p * 6 + w.t * 0.35) * 3.5 * p;
      const py = w.y - rise * p;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();
  }

  _drawTag(ctx, x, y, text, active, pulse, ready = false) {
    if (ready) y += Math.sin(this.t * 0.18) * 2 - 3;
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(text).width;
    const w = tw + 24, h = 26;
    // 靠边的标签（比如竹林）别被屏幕裁掉
    x = Math.max(w / 2 + 6, Math.min(this.game.W - w / 2 - 6, x));
    const bx = x - w / 2, by = y - h / 2;
    ctx.fillStyle = active ? 'rgba(255,214,107,0.95)' : 'rgba(20,30,20,0.62)';
    roundRect(ctx, bx, by, w, h, 13);
    ctx.fill();
    ctx.fillStyle = active ? '#4a2f00' : '#ffffff';
    ctx.fillText(text, x, y + 1);
    // 小三角指针
    const ty = by + h;
    ctx.beginPath();
    ctx.moveTo(x - 6, ty - 1);
    ctx.lineTo(x + 6, ty - 1);
    ctx.lineTo(x, ty + 7 + pulse * 2);
    ctx.closePath();
    ctx.fillStyle = active ? 'rgba(255,214,107,0.95)' : 'rgba(20,30,20,0.62)';
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  _card(W, H) {
    const w = Math.min(W - 32, 360);
    return { x: (W - w) / 2, y: 96, w, h: Math.min(H - 190, 420) };
  }

  _drawPanel(ctx, W, H, title) {
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 0, W, H);
    const c = this._card(W, H);
    ctx.fillStyle = 'rgba(250,246,236,0.97)';
    roundRect(ctx, c.x, c.y, c.w, c.h, 16);
    ctx.fill();
    ctx.fillStyle = '#3a2a14';
    ctx.font = 'bold 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, W / 2, c.y + 30);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    return c;
  }

  _renderCraft(ctx, W, H) {
    const c = this._drawPanel(ctx, W, H, '制作渔具');
    const inv = state.save.inventory;
    ctx.fillStyle = '#5a4a2a';
    ctx.font = '13px sans-serif';
    ctx.fillText(`竹子 ×${inv.bamboo || 0}    鱼线 ×${inv.line || 0}`, c.x + 16, c.y + 68);
    ctx.fillText('把竹子烧直，再绑上钩子', c.x + 16, c.y + 92);

    drawButton(ctx, c.x + 12, c.y + 132, c.w - 24, 46, '买鹅毛鱼线  ¥1', {
      disabled: state.money < 1, fill: '#4a6e8a', fontSize: 15,
    });
    const can = state.hasItem('bamboo') && state.hasItem('line');
    drawButton(ctx, c.x + 12, c.y + 190, c.w - 24, 52, '开始制作（烧直 + 绑钩）', {
      disabled: !can, fill: '#2f8f5b', fontSize: 15,
    });
    ctx.fillStyle = '#8a7a5a';
    ctx.font = '12px sans-serif';
    ctx.fillText(can ? '绑钩时按住拉线，拉到最佳区间松手' : '需要 1 根竹子 + 1 截鱼线', c.x + 16, c.y + 262);

    const back = this._panelBtns(W, H).back;
    drawButton(ctx, back.x, back.y, back.w, back.h, '返回', { fill: '#6a6a6a' });
  }

  _renderHook(ctx, W, H) {
    const hk = this.hook;
    if (!hk) return;
    // 压暗背景，聚焦手里的活
    ctx.fillStyle = 'rgba(14,22,14,0.74)';
    ctx.fillRect(0, 0, W, H);
    drawTopBar(ctx, state, W);

    const px = 12, py = 84, pw = W - 24, ph = H - 84 - 170;
    drawCard(ctx, px, py, pw, ph);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#3a2a14';
    ctx.font = 'bold 17px sans-serif';
    ctx.fillText('绑鱼钩', W / 2, py + 30);
    ctx.fillStyle = '#8a7a5a';
    ctx.font = '12px sans-serif';
    ctx.fillText(hk.state === 'pull' ? '按住屏幕把线拉紧，到最佳区间松手' : '', W / 2, py + 50);
    ctx.textAlign = 'left';

    const t = Math.max(0, Math.min(1.05, hk.tension));
    const shake = hk.shake;
    const wsL = px + 18, wsR = px + pw - 18;
    const wsT = py + 64, wsB = py + ph - 214;

    ctx.save();
    if (shake > 0.02) {
      ctx.translate((Math.random() - 0.5) * shake * 3.2, (Math.random() - 0.5) * shake * 3.2);
    }

    // 竿柄 -> 竿梢（张力越大越弯）
    const gx = wsL + 4, gy = wsB - 22;
    const tx = wsR - 70 - 24 * t;
    const ty = wsT + 26 + 50 * t;
    const cxp = (gx + tx) / 2 + 6;
    const cyp = (gy + ty) / 2 + 14 + t * 54;
    this._drawBambooRod(ctx, gx, gy, cxp, cyp, tx, ty, Math.max(6, W * 0.02));

    // 钩眼位置：线拉紧后被提起来
    const sway = (1 - t) * Math.sin(hk.t * 0.07) * 6;
    const ex = tx + 30 - 6 * t + sway + (Math.random() - 0.5) * shake * 1.4;
    const ey = ty + 176 - 86 * t;

    // 手（猫爪）在下方拽线
    const pawX = wsR - 74 + (Math.random() - 0.5) * shake * 1.6;
    const pawY = wsB - 40 + 22 * t + (Math.random() - 0.5) * shake * 1.6;

    // 绑在钩上的线：先画竿梢→钩眼的线，再画钩眼→爪的线
    this._drawTautLine(ctx, tx, ty, ex, ey - 2, (1 - t) * 26, shake);
    this._drawTautLine(ctx, ex, ey + 4, pawX, pawY - 8, (1 - t) * 18 + 4, shake);

    // 鱼钩（带缠绕的结，越紧越密）
    this._drawHookAt(ctx, ex, ey, t, hk.t, shake);

    // 猫爪
    this._drawPaw(ctx, pawX, pawY, t, shake);

    // 张力过大时的警示纹
    if (t > 0.88) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, (t - 0.88) / 0.12) * (0.55 + 0.45 * Math.sin(hk.t * 0.9));
      ctx.strokeStyle = '#e05252';
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        const ox = ex + 46 + i * 9;
        ctx.beginPath();
        ctx.moveTo(ox, ey - 26 + i * 3);
        ctx.lineTo(ox + 12, ey - 34 + i * 3);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.restore();

    // ---- 张力表 ----
    const gx0 = px + 20, gy0 = py + ph - 196, gw = pw - 40, gh = 18;
    const MAXT = 1.05;
    const tx0 = (v) => gx0 + (Math.min(MAXT, v) / MAXT) * gw;

    ctx.fillStyle = '#3a2a14';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText('线张力', gx0, gy0 - 8);

    ctx.save();
    roundRect(ctx, gx0, gy0, gw, gh, 9);
    ctx.clip();
    const zones = [
      [0, 0.20, '#c9c3b4'],
      [0.20, 0.45, '#9ec6d8'],
      [0.45, 0.66, '#a8d68a'],
      [0.66, 0.90, '#57bd5b'],
      [0.90, 1.0, '#e08a4a'],
      [1.0, 1.05, '#d04a3a'],
    ];
    for (const [a, b, c] of zones) {
      ctx.fillStyle = c;
      ctx.fillRect(tx0(a), gy0, tx0(b) - tx0(a) + 0.5, gh);
    }
    ctx.restore();

    // 指针
    const nx = tx0(t);
    ctx.fillStyle = t >= 0.90 ? '#c0392b' : '#3a2a14';
    ctx.fillRect(nx - 1.5, gy0 - 5, 3, gh + 10);
    ctx.beginPath();
    ctx.moveTo(nx - 6, gy0 - 10);
    ctx.lineTo(nx + 6, gy0 - 10);
    ctx.lineTo(nx, gy0 - 2);
    ctx.closePath();
    ctx.fill();

    // 刻度说明
    ctx.font = '10px sans-serif';
    ctx.fillStyle = '#9a8a6a';
    ctx.textAlign = 'center';
    ctx.fillText('太松', tx0(0.10), gy0 + gh + 14);
    ctx.fillText('最佳', tx0(0.78), gy0 + gh + 14);
    ctx.fillText('绷断', tx0(1.02), gy0 + gh + 14);
    ctx.textAlign = 'left';

    // 状态提示
    let hint, hintColor;
    if (hk.state === 'snap') { hint = '线绷断了…'; hintColor = '#c0392b'; }
    else if (hk.state === 'done') { hint = '松手定型！'; hintColor = '#2f8f5b'; }
    else if (t < 0.20) { hint = '太松了，使劲按住拉'; hintColor = '#8a7a5a'; }
    else if (t < 0.45) { hint = '还有点松，再加把劲'; hintColor = '#4a7a8a'; }
    else if (t < 0.66) { hint = '快拉紧了…'; hintColor = '#3f7f3f'; }
    else if (t < 0.90) { hint = '最佳！现在松手'; hintColor = '#2f8f5b'; }
    else { hint = '要到极限了，快松手！'; hintColor = '#c0392b'; }

    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = hintColor;
    ctx.fillText(hint, W / 2, gy0 + gh + 40);

    // 结算
    if (hk.state !== 'pull') {
      const q = HOOK_QUALITY[hk.quality];
      const isSnap = hk.state === 'snap';
      const msg = isSnap ? `线绷断了 · ${q.name}` : `${q.name}！`;
      ctx.font = 'bold 22px sans-serif';
      ctx.fillStyle = isSnap ? '#c0392b' : (hk.quality === 'perfect' ? '#d99a1a' : '#2f8f5b');
      ctx.fillText(msg, W / 2, py + ph - 76);
      ctx.font = '12px sans-serif';
      ctx.fillStyle = '#6b5a3a';
      const desc = isSnap ? '凑合做了根粗糙竹竿' : q.desc;
      ctx.fillText(`${desc}（拉力系数 ×${q.mult}）`, W / 2, py + ph - 52);
      if (hk.doneT > 24) {
        ctx.font = '12px sans-serif';
        ctx.fillStyle = '#8a7a5a';
        ctx.fillText('点击继续', W / 2, py + ph - 26);
      }
    } else {
      ctx.font = '11px sans-serif';
      ctx.fillStyle = '#a09480';
      ctx.fillText('按住不放，张力条越涨越紧；拉过头会绷断', W / 2, py + ph - 22);
    }
    ctx.textAlign = 'left';
  }

  /** 竹子鱼竿（带竹节、弯弧） */
  _drawBambooRod(ctx, x0, y0, cx, cy, x1, y1, lw) {
    ctx.save();
    ctx.lineCap = 'round';
    // 暗面
    ctx.strokeStyle = '#3f7a30';
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cx, cy, x1, y1);
    ctx.stroke();
    // 亮面
    ctx.strokeStyle = '#7ec452';
    ctx.lineWidth = lw * 0.45;
    ctx.beginPath();
    ctx.moveTo(x0, y0 - lw * 0.22);
    ctx.quadraticCurveTo(cx, cy - lw * 0.22, x1, y1 - lw * 0.22);
    ctx.stroke();
    // 竹节
    ctx.strokeStyle = 'rgba(46,92,34,0.85)';
    ctx.lineWidth = 2;
    for (let i = 1; i <= 5; i++) {
      const k = i / 6;
      const px = (1 - k) * (1 - k) * x0 + 2 * (1 - k) * k * cx + k * k * x1;
      const py = (1 - k) * (1 - k) * y0 + 2 * (1 - k) * k * cy + k * k * y1;
      ctx.beginPath();
      ctx.moveTo(px - lw * 0.55, py - lw * 0.35);
      ctx.lineTo(px + lw * 0.4, py + lw * 0.45);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** 鱼线：sag 为垂度（松弛量），越紧越直，紧时带抖动 */
  _drawTautLine(ctx, x0, y0, x1, y1, sag, shake) {
    ctx.save();
    ctx.lineCap = 'round';
    const mx = (x0 + x1) / 2 + (Math.random() - 0.5) * shake * 2;
    const my = (y0 + y1) / 2 + sag + (Math.random() - 0.5) * shake * 2;
    // 深色描边，保证在米色面板上看得见
    ctx.strokeStyle = 'rgba(96,82,58,0.55)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(mx, my, x1, y1);
    ctx.stroke();
    // 亮芯
    ctx.strokeStyle = '#fbf6e6';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(mx, my, x1, y1);
    ctx.stroke();
    ctx.restore();
  }

  /** 鱼钩 + 缠绕的结（t 越大约束越紧） */
  _drawHookAt(ctx, x, y, t, time, shake) {
    ctx.save();
    ctx.translate(x, y);
    const rot = Math.sin(time * 0.06) * (1 - t) * 0.16 + (Math.random() - 0.5) * shake * 0.03;
    ctx.rotate(rot);

    // 钩身体的路径
    const hookPath = () => {
      ctx.beginPath();
      ctx.moveTo(0, 6);
      ctx.lineTo(0, 36);
      ctx.bezierCurveTo(0, 56, -25, 56, -23, 30);
      ctx.lineTo(-20, 20);
    };
    // 暗描边
    ctx.strokeStyle = '#3b434a';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    hookPath();
    ctx.stroke();
    // 金属亮面
    ctx.strokeStyle = '#aab4bc';
    ctx.lineWidth = 3.4;
    hookPath();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-1.2, 8);
    ctx.lineTo(-1.2, 34);
    ctx.stroke();
    // 倒刺
    ctx.strokeStyle = '#3b434a';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-21, 22);
    ctx.lineTo(-14, 27);
    ctx.stroke();
    // 钩眼
    ctx.strokeStyle = '#3b434a';
    ctx.lineWidth = 3.6;
    ctx.beginPath();
    ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#b8c2c9';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
    ctx.stroke();

    // 缠在钩柄上的线结：拉得越紧，缠绕越密
    const wraps = 5;
    const gap = 6.4 - 3.2 * t;
    const wrapR = 5.6 - 1.0 * t;
    for (let i = 0; i < wraps; i++) {
      const wy = 12 + i * gap;
      ctx.strokeStyle = i % 2 ? 'rgba(245,240,220,0.95)' : 'rgba(226,214,184,0.95)';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(0, wy, wrapR, 2.3, -0.22, 0, Math.PI * 2);
      ctx.stroke();
    }
    // 收尾的线头
    ctx.strokeStyle = 'rgba(248,244,230,0.9)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(wrapR - 0.5, 12 + (wraps - 1) * gap);
    ctx.quadraticCurveTo(wrapR + 9, 12 + wraps * gap + 6, wrapR + 2, 12 + wraps * gap + 16);
    ctx.stroke();

    ctx.restore();
  }

  /** 猫爪（拉线的手） */
  _drawPaw(ctx, x, y, t, shake) {
    ctx.save();
    // 线先绕过爪
    ctx.fillStyle = '#f6b26b';
    ctx.strokeStyle = '#c9803a';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(x, y, 17, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // 指缝
    ctx.strokeStyle = 'rgba(180,110,50,0.65)';
    ctx.lineWidth = 1.4;
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(x + i * 7, y - 9);
      ctx.lineTo(x + i * 7, y - 2);
      ctx.stroke();
    }
    // 用力的褶皱
    if (t > 0.55) {
      ctx.strokeStyle = `rgba(255,255,255,${0.35 + 0.25 * Math.sin(shake * 9)})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(x, y - 16, 12, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    }
    ctx.restore();
  }

  _renderShop(ctx, W, H) {
    const c = this._shopLayout(W, H);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(250,246,236,0.97)';
    roundRect(ctx, c.x, c.y, c.w, c.h, 16);
    ctx.fill();
    ctx.fillStyle = '#3a2a14';
    ctx.font = 'bold 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('渔具商店', W / 2, c.y + 30);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const items = c.items;
    items.forEach((it, i) => {
      const iy = c.y + 62 + i * (c.rowH + c.gap);
      drawButton(ctx, c.x + 12, iy, c.w - 24, c.rowH, `${it.name}   ¥${it.price}`, {
        disabled: state.money < it.price, fill: '#4a6e8a', fontSize: 14,
      });
    });
    ctx.fillStyle = '#8a7a5a';
    ctx.font = '12px sans-serif';
    ctx.fillText('渔具品质随机；鱼护 / 钓箱能多装鱼（12 / 20 条）', c.x + 16, c.y + c.h - 22);

    const back = this._panelBtns(W, H).back;
    drawButton(ctx, back.x, back.y, back.w, back.h, '返回', { fill: '#6a6a6a' });
  }
}
