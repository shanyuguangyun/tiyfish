/**
 * 河边场景（底图驱动 + 四向走动 + 选位置抛竿 + 遛鱼 + 鱼桶）
 * 底图：images/bg_river.png
 * 现实节奏：
 *   点水面任意位置 → 猫走到正对的岸边 → 挂饵抛竿（消耗 1 条饵）
 *   等口 → 咬钩 → 按住收线/松开放线（张力进绿区涨进度，超红线断竿）→ 起鱼
 *   上鱼后不直接卖钱，而是「收进鱼桶 / 放生」；鱼在桶里活着，打开鱼桶能看见活鱼，可整桶卖掉
 *   等口时可以「收竿」，回岸边后换饵（有蹲下挂饵动作）或点水面换位置
 * 抛得越远（画面越靠上）水越深，越容易出大鱼；靠岸则小鱼多。
 */
import { state } from '../core/GameState.js';
import { drawButton, drawTopBar, roundRect, hitRect, coverRect, drawCover, drawTopShade, drawPill, drawCard } from '../core/Draw.js';
import { Character } from '../core/Character.js';
import { Effects } from '../core/Effects.js';
import { assets } from '../core/Assets.js';
import { rollFish, spawnFish, FISH_TABLE } from '../data/Fish.js';
import { willBreak } from '../data/Gear.js';
import { getMap } from '../data/Map.js';

const PHASE = {
  idle: 'idle', casting: 'casting', waiting: 'waiting', bite: 'bite',
  fight: 'fight', caught: 'caught', broke: 'broke', reel: 'reel',
};

const BG_ASPECT = 480 / 854;
const BANK_FY = 0.862;      // 抛竿时猫站的岸边（底图纵向比例）
const WALK_Y0 = 0.815;      // 岸边可走范围
const WALK_Y1 = 0.925;
const WATER_TOP = 0.405;    // 可抛竿水面（上沿 = 远/深）
const WATER_BOTTOM = 0.770; // 水面下沿（近岸）
const REEL_FRAMES = 26;     // 收竿动画帧数
const REBAIT_FRAMES = 54;   // 挂饵动作帧数（摘饵 30 帧）

const BAITS = [
  { key: 'earthworm', name: '蚯蚓', color: '#e58497' },
  { key: 'grass', name: '草饵', color: '#7fbf4a' },
  { key: 'none', name: '空钩', color: '#9aa4ad' },
];
const BAIT_NAMES = { earthworm: '蚯蚓', grass: '草饵', none: '空钩' };

const frac = (v) => v - Math.floor(v);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export class PondScene {
  constructor(game) {
    this.game = game;
    this.char = new Character(120, 400);
    this.effects = new Effects();
    this.t = 0;
    this.bucketOpen = false;
    this.baitOpen = false;
    this.rebait = null;        // 换饵动作 { t, dur, target }
    this.reelT = 0;
    this.bucketSplash = 0;
    this.baitNote = '';        // 刚才被鱼吃掉的饵（收竿后提示钩空了）
    this.baitHintT = 0;        // 钩空提示延迟几帧再弹，别盖掉「收进鱼桶」的提示
    this._resetRound();
  }

  _resetRound() {
    this.phase = PHASE.idle;
    this.castPoint = null;
    this.depth = 0;
    this.fish = null;
    this.fishPull = 0;
    this.gearPull = 0;
    this.tension = 0;
    this.progress = 0;
    this.holding = false;
    this.surge = 0;
    this.surgeTimer = 0;
    this.biteTimer = 0;
    this.biteWindow = 0;
    this.castT = 0;
    this.landT = 0;
    this.reelT = 0;
    this.caughtFish = null;
    this.pendingCast = null;
  }

  /* ---------- 几何 / 文案 ---------- */
  _bg(W, H) { return coverRect(BG_ASPECT, W, H); }

  _pt(fx, fy) {
    const b = this._bg(this.game.W, this.game.H);
    return { x: b.dx + fx * b.dw, y: b.dy + fy * b.dh };
  }

  _actionRect(W, H) { return { x: W - 14 - 136, y: H - 84, w: 136, h: 44 }; }
  _backRect(W, H) { return { x: 14, y: H - 84, w: 88, h: 44 }; }

  /** 岸边鱼桶的点击区域（右下，按钮上方） */
  _bucketHit(W, H) { return { x: W - 80, y: H - 174, w: 68, h: 64 }; }

  _baitRect(W, H) { return this._actionRect(W, H); }

  _defaultBait() {
    const inv = state.save.inventory.bait || {};
    if ((inv.earthworm || 0) > 0) return 'earthworm';
    if ((inv.grass || 0) > 0) return 'grass';
    return 'none';
  }

  _hasAnyBait() {
    const inv = state.save.inventory.bait || {};
    return (inv.earthworm || 0) + (inv.grass || 0) > 0;
  }

  _baitLabel() {
    const b = this.bait || 'none';
    if (b === 'none') return '空钩';
    const n = (state.save.inventory.bait && state.save.inventory.bait[b]) || 0;
    return `${BAIT_NAMES[b]} ×${n}`;
  }

  _bucketName() {
    const inv = state.save.inventory;
    if (inv.box) return '钓箱';
    if (inv.bucket) return '鱼护';
    return '鱼桶';
  }

  _bucketLabel() {
    return `${this._bucketName()} ${state.bucketCount()}/${state.bucketCapacity()}`;
  }

  enter() {
    this._resetRound();
    this.effects.clear();
    // 上次选的饵如果还有就沿用，别每次进河边都被重置
    if (!this.bait || (this.bait !== 'none' && !state.hasBait(this.bait))) {
      this.bait = this._defaultBait();
    }
    this.bucketOpen = false;
    this.baitOpen = false;
    this.rebait = null;
    this.bucketSplash = 0;
    this.baitHintT = 0;
    const W = this.game.W, H = this.game.H;
    const b = this._bg(W, H);
    this.char.height = Math.round(H * 0.078);
    this.char.x = W * 0.5;
    this.char.y = b.dy + BANK_FY * b.dh;
    this.char.scale = 1;
    this.char.alpha = 1;
    this.char.visible = true;
    this.char.dir = 'up';
    this.char.facing = 1;
    this.char.faceX = 1;
    this.char.turnT = 1;
    this.char.clearPose();
    this.char.stop();
  }

  /* ---------- 帧更新 ---------- */
  update() {
    this.t += 1;
    this.char.update();
    this.effects.update();
    if (this.bucketSplash > 0) this.bucketSplash *= 0.9;

    const W = this.game.W, H = this.game.H;
    const b = this._bg(W, H);

    // 纵深缩放（越靠下越大）
    if (this.phase === PHASE.idle || this.phase === PHASE.casting || this.phase === PHASE.reel) {
      const fy = (this.char.y - b.dy) / b.dh;
      const k = Math.max(0, Math.min(1, (fy - WALK_Y0) / (WALK_Y1 - WALK_Y0)));
      this.char.scale = 0.84 + 0.16 * k;
    }

    // 换饵动作：猫蹲下拨弄饵盒，动作走完才真正换到钩上
    if (this.rebait) {
      this.rebait.t += 1;
      if (this.rebait.t >= this.rebait.dur) {
        this.bait = this.rebait.target;
        const txt = this.bait === 'none' ? '摘掉饵，换成了空钩' : `挂上${BAIT_NAMES[this.bait]}了`;
        this.game.showToast(txt);
        this.rebait = null;
        this.char.clearPose();
        this.char.setDir('up');   // 换完饵转回身面向水面
      }
      return;
    }

    // 打开鱼桶 / 换饵面板时，水面上的事暂停（咬钩倒计时不走）
    if (this.bucketOpen || this.baitOpen) return;

    // 钩空提醒：等前面的提示（收进鱼桶 / 放生 / 鱼跑了）飘完再弹
    if (this.baitHintT > 0 && this.phase === PHASE.idle) {
      this.baitHintT -= 1;
      if (this.baitHintT === 0 && this.bait === 'none') {
        this.game.showToast(this._hasAnyBait() ? '钩空了，点右下「换饵」再抛竿' : '没饵了：回村挖蚯蚓，或去商店买');
      }
    }

    // 走到岸边正对的位置后自动抛竿
    if (this.phase === PHASE.idle && this.pendingCast && this.char.arrived) {
      this._doCast();
    }

    const f = this.castPoint;
    if (this.phase === PHASE.casting && f) {
      this.castT += 1 / 30;
      if (this.castT >= 1) {
        this.castT = 1;
        this.phase = PHASE.waiting;
        // 空钩没味道，鱼要犹豫更久才咬
        const noneMul = this.bait === 'none' ? 2.2 : 1;
        this.biteTimer = (1100 + Math.random() * 2400) * noneMul;
        this.effects.ring(f.x, f.y + 3, { size: 9, life: 36 });
        this.effects.burst(f.x, f.y, 8, {
          colors: ['#ffffff', '#bfe8ff'], angle: -Math.PI / 2, spread: 2.0,
          speed: 2.6, size: 2.6, life: 26, g: 0.25, shape: 'drop', vr: 0.2,
        });
      }
    } else if (this.phase === PHASE.waiting && f) {
      this.biteTimer -= 16;
      if (this.t % 46 === 0) this.effects.ring(f.x, f.y + 3, { size: 7, life: 40 });
      if (this.biteTimer <= 0) {
        this.fish = spawnFish(this._rollFish());
        this.fishPull = this.fish.pull;
        const rod = state.save.equipped.rod || { pull: 2 };
        const line = state.save.equipped.line || { pull: 2 };
        this.gearPull = Math.min(rod.pull, line.pull);
        this.phase = PHASE.bite;
        this.biteWindow = 950;
        // 鱼咬钩把钩上的饵连钩一起吃掉：这时才从饵料袋里扣，扣完钩就空了，想再钓得重新挂饵
        if (this.bait !== 'none') {
          const eaten = this.bait;
          const ok = state.useBait(eaten);
          this.bait = 'none';
          const nm = BAIT_NAMES[eaten] || '饵';
          this.baitNote = ok && !state.hasBait(eaten) ? `最后一条${nm}被鱼吃了` : `${nm}被鱼吃了`;
        }
        this.char.setPose('fight', 0);
        this.effects.ring(f.x, f.y + 3, { size: 10, life: 30 });
        this.effects.burst(f.x, f.y, 5, {
          colors: ['#ffffff', '#cfefff'], angle: -Math.PI / 2, spread: 1.6,
          speed: 2.2, size: 2.2, life: 22, g: 0.24, shape: 'drop',
        });
      }
    } else if (this.phase === PHASE.bite) {
      this.biteWindow -= 16;
      if (this.biteWindow <= 0) {
        this.game.showToast('没提竿，鱼跑了');
        this.fish = null;
        this._nextRound();
      }
    } else if (this.phase === PHASE.fight && f) {
      this._updateFight(f);
    } else if (this.phase === PHASE.reel && f) {
      this.reelT += 1 / REEL_FRAMES;
      if (this.reelT >= 1) {
        this.reelT = 1;
        this._finishReel();
      }
    } else if (this.phase === PHASE.caught || this.phase === PHASE.broke) {
      this.landT += 1;
    }
  }

  _doCast() {
    const p = this.pendingCast;
    this.pendingCast = null;
    if (!p) return;
    if (!state.save.equipped.rod) {
      this.game.showToast('还没有鱼竿，回村做一根');
      return;
    }
    if (state.stamina < 5) {
      this.game.showToast('体力不足，回家歇会儿');
      return;
    }
    // 挂饵：饵是在岸上穿到钩上的，出竿时整条带出去；没鱼咬钩就收竿，饵还在钩上不用扣
    state.costStamina(5);

    const b = this._bg(this.game.W, this.game.H);
    const fy = (p.y - b.dy) / b.dh;
    this.depth = Math.max(0, Math.min(1, (WATER_BOTTOM - fy) / (WATER_BOTTOM - WATER_TOP)));

    this.castPoint = { x: p.x, y: p.y };
    this.phase = PHASE.casting;
    this.castT = 0;
    this.fish = null;
    this.caughtFish = null;
    this.tension = 0;
    this.progress = 0;
    this.holding = false;
    this.char.stop();
    this.char.setDir('up');
    this.char.setPose('cast', 42);
  }

  _nextRound() {
    const keepX = this.char.x, keepY = this.char.y;
    this._resetRound();
    this.char.clearPose();
    this.char.x = keepX;
    this.char.y = keepY;
    this.char.stop();
    // 钩上的饵被鱼吃掉了（钩是空的）：不偷偷替玩家换饵，只留个提醒，换饵要走右下角的挂饵动作
    if (this.baitNote) {
      this.baitNote = '';
      if (this.bait === 'none') this.baitHintT = 40;
    }
  }

  /* ---------- 收竿 / 换位置 / 换饵 ---------- */
  _reelIn() {
    if (this.phase !== PHASE.waiting) return;
    this.phase = PHASE.reel;
    this.reelT = 0;
    this.holding = false;
    this.surge = 0;
    this.fish = null;
    this.char.setDir('up');
    this.char.clearPose();
    const f = this.castPoint;
    if (f) this.effects.ring(f.x, f.y + 3, { size: 9, life: 26 });
  }

  _finishReel() {
    const f = this.castPoint;
    this.phase = PHASE.idle;
    this.castPoint = null;
    this.fish = null;
    this.castT = 0;
    this.landT = 0;
    this.tension = 0;
    this.progress = 0;
    this.holding = false;
    this.surge = 0;
    this.char.clearPose();
    this.char.stop();
    if (f) this.effects.ring(f.x, f.y + 3, { size: 10, life: 30 });
    // 没鱼咬钩就收竿：钩上的饵还在，饵料袋也不扣
    this.game.showToast('收竿了：点水面换位置，或点右下换饵');
  }

  _openBaitPicker() {
    if (this.rebait) return;
    this.baitOpen = true;
    this.bucketOpen = false;
    this.pendingCast = null;
    this.char.stop();
  }

  _baitLayout(W, H) {
    const w = Math.min(W - 48, 300);
    const h = 80 + BAITS.length * 56 + 62;
    const x = (W - w) / 2, y = (H - h) / 2 - 20;
    const items = BAITS.map((b, i) => ({
      key: b.key, name: b.name, color: b.color,
      x: x + 14, y: y + 72 + i * 56, w: w - 28, h: 48,
    }));
    return { x, y, w, h, items, close: { x: x + 14, y: y + h - 56, w: w - 28, h: 42 } };
  }

  _handleBaitPicker(x, y, W, H) {
    const L = this._baitLayout(W, H);
    for (const it of L.items) {
      if (hitRect(x, y, it.x, it.y, it.w, it.h)) {
        this._chooseBait(it.key);
        return;
      }
    }
    if (hitRect(x, y, L.close.x, L.close.y, L.close.w, L.close.h) || !hitRect(x, y, L.x, L.y, L.w, L.h)) {
      this.baitOpen = false;
    }
  }

  _chooseBait(key) {
    this.baitOpen = false;
    if (key === this.bait) {
      this.game.showToast('钩上已经是这个了');
      return;
    }
    if (key !== 'none' && !state.hasBait(key)) {
      this.game.showToast(`${BAIT_NAMES[key]}用完了，回村商店能买`);
      return;
    }
    // 不立刻生效：猫要蹲下来拨饵盒、把饵穿到钩上
    this.rebait = { t: 0, dur: key === 'none' ? 30 : REBAIT_FRAMES, target: key };
    this.baitHintT = 0;
    this.pendingCast = null;
    this.char.stop();
    this.char.setDir('down');   // 换饵时低头蹲着，用正面贴图
    this.char.facing = 1;
    this.char.setPose('bait', this.rebait.dur, key);
  }

  /* ---------- 鱼桶 ---------- */
  _openBucket() {
    if (this.phase !== PHASE.idle && this.phase !== PHASE.waiting && this.phase !== PHASE.caught) return;
    this.bucketOpen = true;
    this.baitOpen = false;
    if (this.phase === PHASE.idle) {
      this.pendingCast = null;
      this.char.stop();
    }
  }

  _bucketLayout(W, H) {
    const w = Math.min(W - 28, 344);
    const h = 410;
    const x = (W - w) / 2, y = Math.max(72, (H - h) / 2 - 10);
    const tank = { x: x + 16, y: y + 54, w: w - 32, h: 176 };
    const btnY = y + h - 62;
    return {
      x, y, w, h, tank,
      sell: { x: x + 16, y: btnY, w: w - 126, h: 46 },
      close: { x: x + w - 102, y: btnY, w: 86, h: 46 },
    };
  }

  _handleBucketPanel(x, y, W, H) {
    const L = this._bucketLayout(W, H);
    if (hitRect(x, y, L.close.x, L.close.y, L.close.w, L.close.h)) { this.bucketOpen = false; return; }
    if (hitRect(x, y, L.sell.x, L.sell.y, L.sell.w, L.sell.h)) {
      if (state.bucketCount() === 0) {
        this.game.showToast('桶里还没鱼，先钓几条');
        return;
      }
      const r = state.sellBucket();
      this.bucketOpen = false;
      this.game.showToast(`卖掉 ${r.count} 条鱼，得 ¥${r.total.toFixed(1)}`);
      return;
    }
    if (!hitRect(x, y, L.x, L.y, L.w, L.h)) this.bucketOpen = false;
  }

  _rollFish() {
    const map = getMap(state.currentMap);
    const pool = map.fishPool || FISH_TABLE.map((f) => f.id);
    const ctx = { weather: state.weather, bait: this.bait === 'none' ? null : this.bait, time: state.timeOfDay };
    let fish = rollFish(ctx, pool);
    const smallBias = this.depth < 0.34;   // 靠岸：小鱼多
    const bigBias = this.depth > 0.66;     // 远处深水：大鱼多
    for (let i = 0; i < 2; i++) {
      if (smallBias && fish.weight[0] >= 3) fish = rollFish(ctx, pool);
      else if (bigBias && fish.weight[1] < 1.5) fish = rollFish(ctx, pool);
      else break;
    }
    // 空钩：没有饵味，基本只可能碰上小鱼
    if (this.bait === 'none') {
      for (let i = 0; i < 4 && fish.weight[0] >= 2; i++) fish = rollFish(ctx, pool);
    }
    return fish;
  }

  _updateFight(f) {
    const ch = this.char;
    ch.pose = 'fight';
    ch.poseDur = 0;
    ch.poseT += 1;
    ch.lean = this.tension;

    if (this.surge > 0) {
      this.surge -= 1;
      if (this.surge % 10 === 0) {
        this.effects.burst(f.x + (Math.random() - 0.5) * 18, f.y + 2, 4, {
          colors: ['#ffffff', '#cfefff'], angle: -Math.PI / 2, spread: 1.8,
          speed: 2.2, size: 2.4, life: 22, g: 0.26, shape: 'drop',
        });
        this.effects.ring(f.x, f.y + 3, { size: 9, life: 26 });
      }
    } else {
      this.surgeTimer -= 1;
      if (this.surgeTimer <= 0) {
        this.surge = 40 + Math.floor(Math.random() * 28);
        this.surgeTimer = 100 + Math.floor(Math.random() * 70);
        this.effects.ring(f.x, f.y + 3, { size: 12, life: 28 });
        this.effects.burst(f.x, f.y, 7, {
          colors: ['#ffffff', '#cfefff'], angle: -Math.PI / 2, spread: 1.7,
          speed: 2.8, size: 2.6, life: 24, g: 0.26, shape: 'drop',
        });
      }
    }

    // 张力：按住收线上涨，松开放线回落
    const rate = 0.013 * (1 + Math.max(0, this.fishPull - this.gearPull) * 0.10);
    if (this.holding) this.tension += rate * (this.surge > 0 ? 2.1 : 1);
    else this.tension -= 0.018;
    this.tension = Math.max(0, Math.min(1, this.tension));

    // 进度：张力落在绿区才涨
    if (this.tension >= 0.22 && this.tension <= 0.86) this.progress += 0.0042;
    else if (this.tension > 0.86) this.progress += 0.0012;
    else this.progress -= 0.0016;
    this.progress = Math.max(0, Math.min(1, this.progress));

    if (this.tension >= 1) {
      if (willBreak(this.fishPull, this.gearPull)) {
        this._onBreak();
        return;
      }
      this.tension = 0.9;
      this.effects.text(ch.x, ch.y - ch.height * 1.5, '好险！', { color: '#ffd86b', size: 15 });
    }
    if (this.progress >= 1) this._onCaught();
  }

  /* ---------- 输入 ---------- */
  onTouchStart(x, y) {
    const W = this.game.W, H = this.game.H;
    if (this.bucketOpen || this.baitOpen || this.rebait) return;

    if (this.phase === PHASE.idle || this.phase === PHASE.waiting) {
      // 按钮区域交给 onTouchEnd
      if (hitRect(x, y, 14, H - 84, 88, 44)) return;
      const act = this._actionRect(W, H);
      if (hitRect(x, y, act.x, act.y, act.w, act.h)) return;
      const bk = this._bucketHit(W, H);
      if (hitRect(x, y, bk.x, bk.y, bk.w, bk.h)) return;
      if (y < 50) return;
    }

    if (this.phase === PHASE.idle) {
      const b = this._bg(W, H);
      const fx = (x - b.dx) / b.dw;
      const fy = (y - b.dy) / b.dh;

      // 点水面 → 走到正对的岸边，自动抛竿到点击处
      if (fy >= WATER_TOP && fy <= WATER_BOTTOM && fx > 0.06 && fx < 0.94) {
        const bankFx = Math.max(0.12, Math.min(0.88, fx));
        this.pendingCast = { x, y };
        this.char.moveTo(b.dx + bankFx * b.dw, b.dy + BANK_FY * b.dh);
        return;
      }
      // 点岸边 → 走过去
      if (fy > WATER_BOTTOM) {
        this.pendingCast = null;
        const txf = Math.max(0.10, Math.min(0.90, fx));
        const tyf = Math.max(WALK_Y0, Math.min(WALK_Y1, fy));
        this.char.moveTo(b.dx + txf * b.dw, b.dy + tyf * b.dh);
      }
      return;
    }

    if (this.phase === PHASE.waiting) {
      // 钩在水里时想换位置/换饵：得先收竿
      this.game.showToast('先点右下「收竿」，再换位置或换饵');
      return;
    }

    if (this.phase === PHASE.bite) {
      this.phase = PHASE.fight;
      this.tension = 0.3;
      this.progress = 0;
      this.holding = true;
      this.surge = 0;
      this.surgeTimer = 70;
      this.char.setDir('up');
      this.char.pose = 'fight';
      this.char.poseDur = 0;
      this.char.poseT = 0;
      const f = this.castPoint;
      if (f) this.effects.ring(f.x, f.y + 3, { size: 12, life: 28 });
    } else if (this.phase === PHASE.fight) {
      this.holding = true;
    }
  }

  onTouchEnd(x, y) {
    const W = this.game.W, H = this.game.H;
    if (this.holding) this.holding = false;

    if (this.bucketOpen) { this._handleBucketPanel(x, y, W, H); return; }
    if (this.baitOpen) { this._handleBaitPicker(x, y, W, H); return; }
    if (this.rebait) {
      // 换饵动作期间不响应别的操作，但点一下要给个回话，别让玩家以为卡住了
      this.game.showToast('正在换饵，稍等一下');
      return;
    }

    if (this.phase === PHASE.idle) {
      if (hitRect(x, y, 14, H - 84, 88, 44)) {
        this.game.switchScene('village');
        return;
      }
      const act = this._actionRect(W, H);
      if (hitRect(x, y, act.x, act.y, act.w, act.h)) { this._openBaitPicker(); return; }
      const bk = this._bucketHit(W, H);
      if (hitRect(x, y, bk.x, bk.y, bk.w, bk.h)) { this._openBucket(); return; }
      return;
    }

    if (this.phase === PHASE.waiting) {
      if (hitRect(x, y, 14, H - 84, 88, 44)) {
        this.game.showToast('先点「收竿」，收完竿再回村');
        return;
      }
      const act = this._actionRect(W, H);
      if (hitRect(x, y, act.x, act.y, act.w, act.h)) { this._reelIn(); return; }
      const bk = this._bucketHit(W, H);
      if (hitRect(x, y, bk.x, bk.y, bk.w, bk.h)) { this._openBucket(); return; }
      return;
    }

    if (this.phase === PHASE.caught) {
      if (this.landT <= 40) return;
      const B = this._caughtBtns(W, H);
      const room = state.bucketCount() < state.bucketCapacity();
      if (room && hitRect(x, y, B.keep.x, B.keep.y, B.keep.w, B.keep.h)) {
        const f = this.caughtFish;
        if (f && state.addToBucket(f)) {
          this.bucketSplash = 1;
          this.game.showToast(`收进${this._bucketName()}（${state.bucketCount()}/${state.bucketCapacity()}）`);
        }
        this._nextRound();
        return;
      }
      // 桶满：先去打开鱼桶卖掉几条，回来这张卡还在，就能收进去了
      if (!room && B.sell && hitRect(x, y, B.sell.x, B.sell.y, B.sell.w, B.sell.h)) {
        this._openBucket();
        return;
      }
      if (hitRect(x, y, B.release.x, B.release.y, B.release.w, B.release.h)) {
        this._releaseFish();
        return;
      }
      return;
    }

    if (this.phase === PHASE.broke) {
      if (this.landT <= 16) return;
      this._nextRound();
    }
  }

  _caughtBtns(W, H) {
    const ch = 256;
    const cw = Math.min(W - 32, 320);
    const cx = (W - cw) / 2, cy = (H - ch) / 2 - 30;
    const room = state.bucketCount() < state.bucketCapacity();
    if (room) {
      const kw = Math.round((cw - 52) * 0.62);
      return {
        card: { cx, cy, cw, ch },
        keep: { x: cx + 20, y: cy + ch - 66, w: kw, h: 46 },
        release: { x: cx + 20 + kw + 12, y: cy + ch - 66, w: cw - 52 - kw, h: 46 },
        room: true,
        sell: null,
      };
    }
    // 满桶：左边「去卖鱼」打开鱼桶卖掉几条，右边「放生」
    const sw = Math.round((cw - 52) * 0.62);
    return {
      card: { cx, cy, cw, ch },
      keep: null,
      sell: { x: cx + 20, y: cy + ch - 66, w: sw, h: 46 },
      release: { x: cx + 20 + sw + 12, y: cy + ch - 66, w: cw - 52 - sw, h: 46 },
      room: false,
    };
  }

  _releaseFish() {
    const f = this.caughtFish;
    const p = this.castPoint;
    if (f && p) {
      this.effects.ring(p.x, p.y + 3, { size: 14, life: 36 });
      this.effects.burst(p.x, p.y, 8, {
        colors: ['#ffffff', '#cfefff'], angle: -Math.PI / 2, spread: 1.8,
        speed: 3, size: 2.8, life: 30, g: 0.26, shape: 'drop',
      });
      this.effects.text(p.x, p.y - 26, '放生了', { color: '#bfe8ff', size: 14 });
      this.game.showToast(`把 ${f.name} 放回河里了`);
    }
    this._nextRound();
  }

  _onBreak() {
    this.phase = PHASE.broke;
    this.landT = 0;
    this.holding = false;
    const ch = this.char;
    const h = ch.height * ch.scale;
    const f = this.castPoint;
    this.effects.burst(ch.x + ch.facing * h * 0.4, ch.y - h * 0.95, 9, {
      colors: ['#4a9a4a', '#3f8a3a', '#8a5a2a'], angle: -Math.PI / 2, spread: 2.4,
      speed: 3.2, size: 3, life: 36, g: 0.2, shape: 'square', vr: 0.5,
    });
    if (f) {
      this.effects.burst(f.x, f.y, 10, {
        colors: ['#ffffff', '#cfefff'], angle: -Math.PI / 2, spread: 2.0,
        speed: 3, size: 2.6, life: 30, g: 0.26, shape: 'drop',
      });
      this.effects.ring(f.x, f.y + 3, { size: 12, life: 30 });
    }
    state.save.equipped.rod = null;
    state.save.equipped.line = null;
    state.dirty();
    this.game.showToast('竿断了！鱼跑了…');
  }

  _onCaught() {
    this.phase = PHASE.caught;
    this.landT = 0;
    this.holding = false;
    this.caughtFish = this.fish;
    this.char.pose = 'hold';
    this.char.poseT = 0;
    this.char.poseDur = 0;
    this.char.lean = 0;
    const f = this.castPoint;
    if (f) {
      this.effects.ring(f.x, f.y + 3, { size: 14, life: 36 });
      this.effects.burst(f.x, f.y, 12, {
        colors: ['#ffffff', '#cfefff'], angle: -Math.PI / 2, spread: 1.8,
        speed: 3.2, size: 2.8, life: 30, g: 0.26, shape: 'drop',
      });
    }
    state.recordFish(this.fish);
    this.game.showToast(`钓到 ${this.fish.name} ${this.fish.weight}斤！`);
  }

  /* ---------------- 渲染 ---------------- */
  render(ctx, W, H) {
    this._drawBg(ctx, W, H);
    const h = this.char.height * this.char.scale;
    const f = this.castPoint;

    if (f && (this.phase === PHASE.bite || this.phase === PHASE.fight)) this._drawFishShadow(ctx, f);

    if (this.phase === PHASE.casting && f) {
      this._drawCastAnim(ctx, f, h);
    } else if ((this.phase === PHASE.waiting || this.phase === PHASE.bite || this.phase === PHASE.fight) && f) {
      this._drawRod(ctx, h);
      this._drawLine(ctx, h, f);
      const dip = this.phase === PHASE.bite ? 1 : this.phase === PHASE.fight ? 0.5 : 0;
      this._drawFloat(ctx, f, dip);
    } else if (this.phase === PHASE.reel && f) {
      this._drawRod(ctx, h);
      this._drawReelLine(ctx, h, f);
    } else if (this.phase === PHASE.caught && f) {
      this._drawRod(ctx, h);
      this._drawLine(ctx, h, f);
    }

    this.char.draw(ctx);
    this._drawBankBucket(ctx, W, H);

    if (this.phase === PHASE.caught && f) this._drawCatchAnim(ctx, f, h);

    this.effects.draw(ctx);

    const map = getMap(state.currentMap);

    if (this.phase === PHASE.idle) {
      let hint = '点水面选位置抛竿';
      if (!state.save.equipped.rod) hint = '还没有鱼竿，回村做一根';
      else if (this.rebait) hint = '正在挂饵…';
      else if (this.pendingCast) hint = '过去抛竿…';
      else if (this.bait === 'none') hint = this._hasAnyBait() ? '钩空了，点右下「换饵」再抛竿' : '没饵了：回村挖蚯蚓或去商店买';
      const title = `${map.name} · ${hint}`;
      ctx.font = 'bold 13px sans-serif';
      const tw = Math.min(W - 24, ctx.measureText(title).width + 28);
      drawPill(ctx, (W - tw) / 2, 56, tw, 28, title, { bg: 'rgba(20,30,20,0.58)', fontSize: 13 });

      drawButton(ctx, 14, H - 84, 88, 44, '回村', { fill: '#6a6a6a', fontSize: 14 });
      if (!this.rebait) this._drawBaitButton(ctx, W, H);
    } else {
      switch (this.phase) {
        case PHASE.casting:
          this._banner(ctx, W, '抛竿！');
          break;
        case PHASE.waiting:
          this._banner(ctx, W, '等鱼上钩… 点「收竿」可换位置');
          break;
        case PHASE.bite:
          if (f) this._drawBiteBubble(ctx, f);
          this._banner(ctx, W, '咬钩了！快点屏幕提竿', '#ffd86b');
          break;
        case PHASE.fight:
          this._renderFight(ctx, W, H);
          break;
        case PHASE.caught:
          if (this.landT > 40) this._renderCaught(ctx, W, H);
          else this._banner(ctx, W, '上鱼啦！');
          break;
        case PHASE.broke:
          if (this.landT > 16) this._renderBroke(ctx, W, H);
          break;
        case PHASE.reel:
          this._banner(ctx, W, '收竿…');
          break;
        default:
          break;
      }
      if (this.phase === PHASE.waiting) {
        drawButton(ctx, 14, H - 84, 88, 44, '回村', { fill: '#6a6a6a', fontSize: 14 });
        const r = this._actionRect(W, H);
        drawButton(ctx, r.x, r.y, r.w, r.h, '收竿', { fill: '#8a5a2a', fontSize: 15 });
      }
    }

    drawTopBar(ctx, state, W);

    if (this.baitOpen) this._renderBaitPicker(ctx, W, H);
    if (this.bucketOpen) this._renderBucket(ctx, W, H);
  }

  _drawBg(ctx, W, H) {
    const img = assets.get('bg_river');
    if (img) drawCover(ctx, img, W, H, BG_ASPECT);
    else {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#8fc9e8');
      g.addColorStop(0.45, '#7fc0d8');
      g.addColorStop(1, '#6ab04a');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    drawTopShade(ctx, W);
  }

  _banner(ctx, W, text, color = '#ffffff') {
    ctx.font = 'bold 14px sans-serif';
    const w = ctx.measureText(text).width + 34;
    drawPill(ctx, (W - w) / 2, 58, w, 32, text, { bg: 'rgba(20,30,20,0.6)', color, fontSize: 14 });
  }

  _drawBaitButton(ctx, W, H) {
    const r = this._actionRect(W, H);
    const hasBait = this.bait && this.bait !== 'none';
    drawButton(ctx, r.x, r.y, r.w, r.h, `换饵 · ${this._baitLabel()}`, {
      fill: hasBait ? '#5a7d3a' : '#6a7a8a', fontSize: 13,
    });
  }

  /* ---------- 鱼竿 / 鱼线 / 浮漂 ---------- */
  _rodGeom(h) {
    const ch = this.char;
    const hx = ch.x + ch.facing * h * 0.24;
    const hy = ch.y - h * 0.48;
    const f = this.castPoint || { x: hx + 30, y: hy - 170 };
    const dx = f.x - hx, dy = f.y - hy;
    const dist = Math.hypot(dx, dy) || 1;
    const L = Math.max(h * 1.05, Math.min(h * 1.75, dist * 0.58));
    const tx = hx + (dx / dist) * L;
    const ty = hy + (dy / dist) * L;
    let bend = L * 0.05;
    if (this.phase === PHASE.fight) bend = L * (0.08 + this.tension * 0.42 + (this.surge > 0 ? 0.12 : 0));
    else if (this.phase === PHASE.bite) bend = L * 0.12;
    else if (this.phase === PHASE.reel) bend = L * 0.07;
    const cx = (hx + tx) / 2;
    const cy = (hy + ty) / 2 + bend;
    return { hx, hy, tx, ty, cx, cy };
  }

  _drawRod(ctx, h) {
    const g = this._rodGeom(h);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#3f7a30';
    ctx.lineWidth = Math.max(3, h * 0.055);
    ctx.beginPath();
    ctx.moveTo(g.hx, g.hy);
    ctx.quadraticCurveTo(g.cx, g.cy, g.tx, g.ty);
    ctx.stroke();
    ctx.strokeStyle = '#8ed25a';
    ctx.lineWidth = Math.max(1.2, h * 0.024);
    ctx.beginPath();
    ctx.moveTo(g.hx, g.hy - 1);
    ctx.quadraticCurveTo(g.cx, g.cy - 1, g.tx, g.ty - 1);
    ctx.stroke();
    ctx.restore();
  }

  _drawLine(ctx, h, f) {
    const g = this._rodGeom(h);
    const ex = f.x, ey = f.y - 6;
    let sag = 12, jx = 0, jy = 0;
    if (this.phase === PHASE.bite) {
      sag = 4;
      jx = (Math.random() - 0.5) * 1.6;
    } else if (this.phase === PHASE.fight) {
      sag = 2;
      const j = this.tension * 2.2 + (this.surge > 0 ? 1.4 : 0);
      jx = (Math.random() - 0.5) * j;
      jy = (Math.random() - 0.5) * j;
    }
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.82)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(g.tx, g.ty);
    ctx.quadraticCurveTo((g.tx + ex) / 2 + jx, (g.ty + ey) / 2 + sag * 2 + jy, ex, ey);
    ctx.stroke();
    ctx.restore();
  }

  /** 收竿：浮漂被拖回竿尖附近，竿梢微弯 */
  _drawReelLine(ctx, h, f) {
    const g = this._rodGeom(h);
    const t = 1 - Math.pow(1 - Math.min(1, this.reelT), 1.8);
    const ch = this.char;
    const endX = ch.x + ch.facing * h * 0.2;
    const endY = ch.y - h * 0.5;
    const px = f.x + (endX - f.x) * t;
    const py = f.y + (endY - f.y) * t - Math.sin(t * Math.PI) * 20;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.82)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(g.tx, g.ty);
    ctx.quadraticCurveTo((g.tx + px) / 2, Math.max(g.ty, py) + 6, px, py);
    ctx.stroke();
    ctx.restore();
    this._drawFloatAt(ctx, px, py, 0);

    if (this.t % 6 === 0 && t < 0.9) this.effects.ring(f.x, f.y + 3, { size: 6, life: 22 });
  }

  _drawFloatAt(ctx, x, y, dip) {
    ctx.save();
    ctx.fillStyle = '#ff5a4a';
    ctx.beginPath();
    ctx.arc(x, y - 4 + dip, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x - 1.5, y - 14 + dip, 3, 10);
    ctx.restore();
  }

  _drawFloat(ctx, f, mode) {
    let dip = Math.sin(this.t * 0.12) * 1.5;
    let x = f.x;
    if (mode === 1) {
      dip = 7 + Math.sin(this.t * 0.7) * 2.5;
    } else if (mode === 0.5) {
      dip = 2 + Math.sin(this.t * 0.9) * this.tension * 3;
      x += Math.sin(this.t * 1.1) * this.tension * 2;
    }
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(x, f.y + 4, 15 + Math.sin(this.t * 0.2) * 3, 5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    this._drawFloatAt(ctx, x, f.y, dip);
  }

  _drawCastAnim(ctx, f, h) {
    const g = this._rodGeom(h);
    this._drawRod(ctx, h);
    const t = Math.min(1, this.castT);
    const ease = 1 - Math.pow(1 - t, 2);
    const fx = g.tx + (f.x - g.tx) * ease;
    const fy = g.ty + (f.y - 8 - g.ty) * ease - Math.sin(t * Math.PI) * h * 1.0;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.82)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(g.tx, g.ty);
    ctx.quadraticCurveTo((g.tx + fx) / 2, Math.min(g.ty, fy) - 8, fx, fy);
    ctx.stroke();
    ctx.restore();
    this._drawFloatAt(ctx, fx, fy, 0);
  }

  _drawFishShape(ctx, x, y, len, color, rot, alpha = 1, flip = false) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.rotate(rot);
    if (flip) ctx.scale(-1, 1);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(0, 0, len * 0.5, len * 0.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-len * 0.42, 0);
    ctx.lineTo(-len * 0.72, -len * 0.22);
    ctx.lineTo(-len * 0.72, len * 0.22);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#1a1a1a';
    ctx.beginPath();
    ctx.arc(len * 0.3, -len * 0.04, Math.max(1.5, len * 0.045), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    ctx.ellipse(len * 0.05, -len * 0.08, len * 0.24, len * 0.05, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** 桶里的活鱼：有背鳍、胸鳍、摆尾、眼睛高光和鳃线 */
  _drawLiveFish(ctx, x, y, len, color, dir, wig) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(dir, 1);

    // 摆动的尾鳍
    const tail = Math.sin(wig) * 0.6;
    ctx.save();
    ctx.translate(-len * 0.4, 0);
    ctx.rotate(tail);
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.moveTo(len * 0.06, 0);
    ctx.lineTo(-len * 0.32, -len * 0.24);
    ctx.quadraticCurveTo(-len * 0.22, 0, -len * 0.32, len * 0.24);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    ctx.beginPath();
    ctx.moveTo(len * 0.02, 0);
    ctx.lineTo(-len * 0.24, -len * 0.1);
    ctx.lineTo(-len * 0.24, len * 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 背鳍 / 腹鳍
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.beginPath();
    ctx.moveTo(-len * 0.16, -len * 0.16);
    ctx.quadraticCurveTo(0, -len * 0.38, len * 0.16, -len * 0.17);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-len * 0.12, len * 0.15);
    ctx.quadraticCurveTo(-len * 0.04, len * 0.32, len * 0.08, len * 0.17);
    ctx.closePath();
    ctx.fill();

    // 鱼身
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(0, 0, len * 0.5, len * 0.21, 0, 0, Math.PI * 2);
    ctx.fill();
    // 背部深一点
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.beginPath();
    ctx.ellipse(0, -len * 0.07, len * 0.44, len * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();
    // 肚皮浅一点
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath();
    ctx.ellipse(len * 0.02, len * 0.09, len * 0.38, len * 0.085, 0, 0, Math.PI * 2);
    ctx.fill();

    // 胸鳍（划水时轻轻扇动）
    ctx.save();
    ctx.translate(len * 0.12, len * 0.1);
    ctx.rotate(0.5 + Math.sin(wig * 1.4) * 0.3);
    ctx.fillStyle = 'rgba(255,255,255,0.42)';
    ctx.beginPath();
    ctx.ellipse(len * 0.08, len * 0.07, len * 0.1, len * 0.045, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 鳃线
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = Math.max(1, len * 0.022);
    ctx.beginPath();
    ctx.arc(len * 0.2, 0, len * 0.16, -0.6, 0.6);
    ctx.stroke();

    // 眼睛
    const er = Math.max(1.8, len * 0.07);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(len * 0.33, -len * 0.045, er, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1c1c1c';
    ctx.beginPath();
    ctx.arc(len * 0.345, -len * 0.045, er * 0.58, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.arc(len * 0.332, -len * 0.062, er * 0.24, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _drawFishShadow(ctx, f) {
    const surge = this.surge > 0;
    const offX = Math.sin(this.t * (surge ? 0.5 : 0.15)) * (surge ? 20 : 8);
    const offY = 40 + Math.cos(this.t * 0.2) * 4;
    const len = 40 + (this.fish ? this.fish.weight * 4 : 0);
    const color = this.fish ? this.fish.color : '#2a3a3a';
    this._drawFishShape(ctx, f.x + offX, f.y + offY, len, color, Math.sin(this.t * 0.2) * 0.15, 0.38, false);
  }

  _drawBiteBubble(ctx, f) {
    const bob = Math.sin(this.t * 0.5) * 2;
    const bx = f.x, by = f.y - 48 + bob;
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.96)';
    ctx.beginPath();
    ctx.arc(bx, by, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(bx - 5, by + 12);
    ctx.lineTo(bx + 5, by + 12);
    ctx.lineTo(bx, by + 22);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#e8524a';
    ctx.font = 'bold 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('!', bx, by + 1);
    ctx.restore();
  }

  _drawCatchAnim(ctx, f, h) {
    const ch = this.char;
    const t = Math.min(1, this.landT / 42);
    const sx = f.x, sy = f.y - 4;
    const ex = ch.x + ch.facing * h * 0.55;
    const ey = ch.y - h * 1.05;
    const ease = 1 - Math.pow(1 - t, 1.6);
    const x = sx + (ex - sx) * ease;
    const y = sy + (ey - sy) * ease - Math.sin(t * Math.PI) * h * 1.5;
    const len = 30 + this.fish.weight * 6;
    const rot = -0.4 + t * Math.PI * 0.9;
    this._drawFishShape(ctx, x, y, len, this.fish.color, rot, 1, ch.facing < 0);
    if (this.landT % 3 === 0 && t < 0.9) {
      this.effects.spawn(x, y + len * 0.15, {
        vx: (Math.random() - 0.5) * 1.6, vy: 0.4, g: 0.22,
        life: 26, size: 2.4, color: '#cfefff', shape: 'drop', vr: 0.2,
      });
    }
  }

  /* ---------- 岸边的鱼桶 ---------- */
  _drawBankBucket(ctx, W, H) {
    const r = this._bucketHit(W, H);
    const cx = r.x + r.w / 2;
    const top = r.y + 14;
    const n = state.bucketCount();
    const list = state.save.bucket || [];
    const t = this.t;

    ctx.save();
    // 影子
    ctx.fillStyle = 'rgba(20,30,20,0.28)';
    ctx.beginPath();
    ctx.ellipse(cx, r.y + r.h - 4, 30, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    // 桶身（上宽下窄）
    const grad = ctx.createLinearGradient(0, top, 0, top + 42);
    grad.addColorStop(0, '#3f7fa8');
    grad.addColorStop(1, '#2a5f83');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(cx - 27, top);
    ctx.lineTo(cx + 27, top);
    ctx.lineTo(cx + 21, top + 42);
    ctx.lineTo(cx - 21, top + 42);
    ctx.closePath();
    ctx.fill();
    // 桶口
    ctx.fillStyle = '#1f4d6b';
    ctx.beginPath();
    ctx.ellipse(cx, top, 27, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    // 水
    const wg = ctx.createLinearGradient(0, top - 5, 0, top + 6);
    wg.addColorStop(0, '#9fd8ee');
    wg.addColorStop(1, '#4d9fc4');
    ctx.fillStyle = wg;
    ctx.beginPath();
    ctx.ellipse(cx, top, 23, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    // 桶里露出的鱼尾（最多 3 条，会摆动）
    for (let i = 0; i < Math.min(n, 3); i++) {
      const f = list[i];
      const fx = cx - 12 + i * 12;
      const wig = Math.sin(t * 0.22 + i * 1.9) * 0.35;
      ctx.save();
      ctx.translate(fx, top + 1);
      ctx.rotate(wig);
      ctx.fillStyle = f.color || '#b8863a';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(-6, -8, -1, -13);
      ctx.quadraticCurveTo(3, -7, 6, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    // 桶沿高光
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(cx, top, 27, 8, 0, Math.PI * 1.05, Math.PI * 1.95);
    ctx.stroke();

    // 收鱼时的水花
    if (this.bucketSplash > 0.05) {
      const k = this.bucketSplash;
      ctx.strokeStyle = `rgba(255,255,255,${0.7 * k})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(cx, top - 2, 20 + (1 - k) * 26, 6 + (1 - k) * 9, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = `rgba(200,236,255,${0.85 * k})`;
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI * (0.25 + i * 0.125);
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * (14 + (1 - k) * 24), top - 4 + Math.sin(a) * (10 + (1 - k) * 16), 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 数量角标（往左夹一下，20/20 这种两位数的角标别顶出屏幕右边）
    const txt = `${n}/${state.bucketCapacity()}`;
    ctx.font = 'bold 11px sans-serif';
    const tw = ctx.measureText(txt).width;
    const bw = tw + 12;
    const bx = Math.min(cx + 10, W - bw - 6), by = r.y + 2;
    ctx.fillStyle = n > 0 ? 'rgba(255,214,107,0.95)' : 'rgba(20,30,20,0.62)';
    roundRect(ctx, bx, by, bw, 18, 9);
    ctx.fill();
    ctx.fillStyle = n > 0 ? '#4a2f00' : '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(txt, bx + bw / 2, by + 10);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.restore();
  }

  /* ---------- 换饵面板 ---------- */
  _renderBaitPicker(ctx, W, H) {
    const L = this._baitLayout(W, H);
    ctx.fillStyle = 'rgba(10,16,12,0.55)';
    ctx.fillRect(0, 0, W, H);
    drawCard(ctx, L.x, L.y, L.w, L.h);

    ctx.fillStyle = '#3a2a14';
    ctx.font = 'bold 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('换饵料', W / 2, L.y + 30);
    ctx.font = '12px sans-serif';
    ctx.fillStyle = '#8a7a5a';
    ctx.fillText(`钩上现在是：${this._baitLabel()}`, W / 2, L.y + 52);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    for (const it of L.items) {
      const isCur = it.key === this.bait;
      const count = it.key === 'none' ? null : ((state.save.inventory.bait || {})[it.key] || 0);
      const usable = it.key === 'none' || count > 0 || isCur;
      ctx.fillStyle = isCur ? '#e8f3d8' : (usable ? '#f4eedf' : '#e7e0d0');
      roundRect(ctx, it.x, it.y, it.w, it.h, 12);
      ctx.fill();
      ctx.strokeStyle = isCur ? '#5a8a3a' : 'rgba(140,120,90,0.35)';
      ctx.lineWidth = isCur ? 2 : 1;
      roundRect(ctx, it.x, it.y, it.w, it.h, 12);
      ctx.stroke();

      // 饵料小图标
      const ix = it.x + 26, iy = it.y + it.h / 2;
      ctx.save();
      if (it.key === 'earthworm') {
        ctx.strokeStyle = usable ? '#e58497' : '#b9b1ac';
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(ix - 11, iy + 4);
        ctx.bezierCurveTo(ix - 5, iy - 10, ix + 4, iy + 9, ix + 12, iy - 4);
        ctx.stroke();
      } else if (it.key === 'grass') {
        ctx.strokeStyle = usable ? '#6fae3e' : '#b3b8aa';
        ctx.lineWidth = 3.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(ix - 4, iy + 9);
        ctx.quadraticCurveTo(ix - 10, iy - 4, ix - 2, iy - 10);
        ctx.moveTo(ix + 1, iy + 9);
        ctx.quadraticCurveTo(ix + 9, iy - 2, ix + 8, iy - 9);
        ctx.stroke();
      } else {
        ctx.strokeStyle = '#8a949c';
        ctx.lineWidth = 2.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(ix, iy - 9);
        ctx.lineTo(ix, iy + 2);
        ctx.arc(ix - 4, iy + 2, 4, 0, Math.PI);
        ctx.stroke();
      }
      ctx.restore();

      ctx.font = 'bold 15px sans-serif';
      ctx.fillStyle = usable ? '#3a2a14' : '#a39a8a';
      ctx.textBaseline = 'middle';
      ctx.fillText(it.name, it.x + 50, iy - 1);
      ctx.font = '12px sans-serif';
      ctx.fillStyle = '#8a7a5a';
      ctx.fillText(it.key === 'none' ? '空钩，难钓到大鱼' : `剩 ${count} 条`, it.x + 50, iy + 16);

      if (isCur) {
        ctx.font = 'bold 12px sans-serif';
        ctx.fillStyle = '#4f8232';
        ctx.textAlign = 'right';
        ctx.fillText('钩上', it.x + it.w - 14, iy);
        ctx.textAlign = 'left';
      } else if (!usable) {
        ctx.font = 'bold 12px sans-serif';
        ctx.fillStyle = '#a39a8a';
        ctx.textAlign = 'right';
        ctx.fillText('用完了', it.x + it.w - 14, iy);
        ctx.textAlign = 'left';
      }
      ctx.textBaseline = 'alphabetic';
    }

    drawButton(ctx, L.close.x, L.close.y, L.close.w, L.close.h, '取消', { fill: '#7a7a7a', fontSize: 14 });
  }

  /* ---------- 鱼桶 / 鱼护面板 ---------- */
  _renderBucket(ctx, W, H) {
    const L = this._bucketLayout(W, H);
    const list = state.save.bucket || [];
    const n = list.length, cap = state.bucketCapacity();
    const total = state.bucketTotal();

    ctx.fillStyle = 'rgba(10,16,12,0.55)';
    ctx.fillRect(0, 0, W, H);
    drawCard(ctx, L.x, L.y, L.w, L.h);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#3a2a14';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText(`${this._bucketName()} · ${n}/${cap}`, W / 2, L.y + 30);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    // 水槽
    const T = L.tank;
    ctx.save();
    roundRect(ctx, T.x, T.y, T.w, T.h, 16);
    ctx.clip();
    const g = ctx.createLinearGradient(0, T.y, 0, T.y + T.h);
    g.addColorStop(0, '#a9dcee');
    g.addColorStop(0.55, '#5fb0d2');
    g.addColorStop(1, '#2f7fa6');
    ctx.fillStyle = g;
    ctx.fillRect(T.x, T.y, T.w, T.h);
    // 水底沙石
    ctx.fillStyle = 'rgba(226,206,150,0.55)';
    ctx.beginPath();
    ctx.ellipse(T.x + T.w * 0.3, T.y + T.h + 6, T.w * 0.5, 26, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(180,148,96,0.5)';
    ctx.beginPath();
    ctx.ellipse(T.x + T.w * 0.78, T.y + T.h + 10, T.w * 0.4, 22, 0, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = 'rgba(120,104,84,0.45)';
      ctx.beginPath();
      ctx.ellipse(T.x + 24 + i * 38, T.y + T.h - 8 - (i % 2) * 4, 8, 4, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // 水面波光
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      const yy = T.y + 14 + i * 16;
      const off = Math.sin(this.t * 0.03 + i * 1.7) * 14;
      ctx.beginPath();
      ctx.moveTo(T.x + 16 + off, yy);
      ctx.quadraticCurveTo(T.x + T.w * 0.3 + off, yy - 5, T.x + T.w * 0.5 + off, yy);
      ctx.stroke();
    }

    if (n === 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('桶里空空的，先钓几条鱼', T.x + T.w / 2, T.y + T.h / 2);
      ctx.font = '12px sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.fillText('钓上来的鱼先收进桶里养着，活着卖价不打折', T.x + T.w / 2, T.y + T.h / 2 + 24);
      ctx.textAlign = 'left';
    } else {
      // 桶里的活鱼：按体型从小到大排成若干排，各自游动，避免全挤在一起
      // 6 / 12 / 20 条容量都能画全：条数越多排数越多、鱼越小
      const show = list.slice(0, 20).sort((a, b) => a.weight - b.weight);
      const cnt = show.length;
      const rows = cnt <= 3 ? 1 : cnt <= 8 ? 2 : cnt <= 15 ? 3 : 4;
      const cols = Math.ceil(cnt / rows);
      const density = cnt <= 9 ? 1 : cnt <= 12 ? 0.84 : cnt <= 16 ? 0.72 : 0.62;
      for (let i = 0; i < cnt; i++) {
        const f = show[i];
        const seed = (i + 1) * 1.73;
        const baseLen = clamp(22 + f.weight * 4.2 + (f.pricePerJin || 0) * 0.4, 26, 88);
        const len = Math.max(16, baseLen * density);
        const col = i % cols, row = Math.floor(i / cols);
        const cx0 = T.x + T.w * ((col + 0.5) / cols) + Math.sin(seed * 2.3) * T.w * 0.05 * density;
        const cy0 = T.y + T.h * (0.27 + 0.5 * ((row + 0.5) / rows)) + Math.cos(seed * 1.7) * T.h * 0.04 * density;
        const px = clamp(cx0 + Math.sin(this.t * 0.028 + seed * 2.1) * T.w * 0.11 * density, T.x + len * 0.56, T.x + T.w - len * 0.56);
        const py = clamp(cy0 + Math.sin(this.t * 0.05 + seed) * 6 * density, T.y + len * 0.28, T.y + T.h - len * 0.26);
        const dir = Math.cos(this.t * 0.028 + seed * 2.1) >= 0 ? 1 : -1;
        // 鱼身下的小阴影
        ctx.fillStyle = 'rgba(10,40,60,0.16)';
        ctx.beginPath();
        ctx.ellipse(px, py + len * 0.24, len * 0.4, len * 0.08, 0, 0, Math.PI * 2);
        ctx.fill();
        this._drawLiveFish(ctx, px, py, len, f.color || '#b8863a', dir, this.t * 0.34 + seed * 3);
      }
      // 气泡
      for (let k = 0; k < 6; k++) {
        const seed = k * 1.37 + 0.4;
        const ph = frac((this.t * 0.0045 + seed) % 1);
        const bx = T.x + T.w * frac(seed * 0.71 + 0.08);
        const by = T.y + T.h - 6 - ph * (T.h - 14);
        ctx.strokeStyle = `rgba(255,255,255,${0.55 * (1 - ph)})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(bx + Math.sin(this.t * 0.06 + k) * 3, by, 2.2 + (k % 3), 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();

    // 槽框
    ctx.strokeStyle = 'rgba(60,90,110,0.55)';
    ctx.lineWidth = 2;
    roundRect(ctx, T.x, T.y, T.w, T.h, 16);
    ctx.stroke();

    // 统计：条数 · 总重 / 最重 / 售价
    const big = list.reduce((m, f) => (!m || f.weight > m.weight ? f : m), null);
    const totalWeight = state.bucketTotalWeight();
    ctx.fillStyle = '#3a2a14';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    const stat = n > 0 ? `共 ${n} 条 · 总重 ${totalWeight.toFixed(1)} 斤` : '共 0 条';
    ctx.fillText(stat, W / 2, T.y + T.h + 30);
    if (n > 0) {
      ctx.fillStyle = '#6b5a3a';
      ctx.font = '12px sans-serif';
      ctx.fillText(`最重：${big.name} ${big.weight} 斤`, W / 2, T.y + T.h + 52);
    }
    ctx.fillStyle = n > 0 ? '#b8863a' : '#9a8f7a';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText(n > 0 ? `活着卖，预计 ¥${total.toFixed(1)}` : '—', W / 2, T.y + T.h + 78);
    ctx.textAlign = 'left';

    drawButton(ctx, L.sell.x, L.sell.y, L.sell.w, L.sell.h, n > 0 ? `全部卖掉 +¥${total.toFixed(1)}` : '全部卖掉', {
      fill: '#2f8f5b', fontSize: 14, disabled: n === 0,
    });
    drawButton(ctx, L.close.x, L.close.y, L.close.w, L.close.h, '继续钓', { fill: '#6a6a6a', fontSize: 14 });
  }

  _renderFight(ctx, W, H) {
    const cw = Math.min(W - 32, 340), ch = 178;
    const cx = (W - cw) / 2, cy = 56;
    drawCard(ctx, cx, cy, cw, ch);
    const lx = cx + 16;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#3a2a14';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText(`遛鱼中 · ${this.fish.name} ${this.fish.weight}斤`, W / 2, cy + 26);
    ctx.textAlign = 'left';

    // 张力条
    ctx.fillStyle = '#3a2a14';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText('张力', lx, cy + 58);
    const bx = cx + 58, by = cy + 44, bw = cw - 74, bh = 18;
    ctx.fillStyle = '#ddd2bd';
    roundRect(ctx, bx, by, bw, bh, 9);
    ctx.fill();
    ctx.fillStyle = 'rgba(110,200,120,0.32)';
    roundRect(ctx, bx + bw * 0.22, by, bw * 0.64, bh, 9);
    ctx.fill();
    const tr = this.tension;
    ctx.fillStyle = tr > 0.86 ? '#e05252' : '#4caf50';
    if (tr > 0) {
      roundRect(ctx, bx, by, Math.max(8, bw * tr), bh, 9);
      ctx.fill();
    }
    ctx.fillStyle = '#c0392b';
    ctx.fillRect(bx + bw * 0.9 - 1, by - 3, 2, bh + 6);

    // 收线进度
    ctx.fillStyle = '#3a2a14';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText('收线', lx, cy + 96);
    const px = cx + 58, py = cy + 82, pw = cw - 74, ph = 14;
    ctx.fillStyle = '#ddd2bd';
    roundRect(ctx, px, py, pw, ph, 7);
    ctx.fill();
    ctx.fillStyle = '#f0a53a';
    if (this.progress > 0) {
      roundRect(ctx, px, py, Math.max(6, pw * this.progress), ph, 7);
      ctx.fill();
    }

    ctx.fillStyle = '#6b5a3a';
    ctx.font = '12px sans-serif';
    ctx.fillText(`鱼拉力 ${this.fishPull.toFixed(1)} 斤 · 装备 ${this.gearPull.toFixed(1)} 斤`, lx, cy + 122);

    let stTxt = this.holding ? '收线中…' : '放线中…';
    let stColor = '#2f8f5b';
    if (this.surge > 0) { stTxt = '⚠ 鱼在猛冲，松手！'; stColor = '#c0392b'; }
    else if (this.tension > 0.86) { stTxt = '张力过高，松手！'; stColor = '#c0392b'; }
    ctx.fillStyle = stColor;
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText(stTxt, lx, cy + 148);

    ctx.fillStyle = '#8a7a5a';
    ctx.font = '12px sans-serif';
    ctx.fillText('按住屏幕收线，松开放线', lx, cy + 168);
  }

  _renderCaught(ctx, W, H) {
    const f = this.caughtFish;
    const B = this._caughtBtns(W, H);
    const { cx, cy, cw, ch } = B.card;
    drawCard(ctx, cx, cy, cw, ch);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#c0392b';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText('钓上来了！', W / 2, cy + 44);
    ctx.fillStyle = '#3a2a14';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText(`${f.name}  ${f.weight}斤`, W / 2, cy + 84);
    ctx.fillStyle = '#6b5a3a';
    ctx.font = '14px sans-serif';
    ctx.fillText(`值 ¥${f.value.toFixed(1)}`, W / 2, cy + 112);

    const n = state.bucketCount(), cap = state.bucketCapacity();
    ctx.font = '13px sans-serif';
    if (B.room) {
      ctx.fillStyle = '#5a6a4a';
      ctx.fillText(`${this._bucketName()} ${n}/${cap}：收进桶里养着，点岸边鱼桶可卖`, W / 2, cy + 144);
    } else {
      ctx.fillStyle = '#c0392b';
      ctx.fillText(`${this._bucketName()}满了（${n}/${cap}），先卖掉几条或放生`, W / 2, cy + 144);
      ctx.fillStyle = '#8a7a5a';
      ctx.font = '12px sans-serif';
      ctx.fillText('点「去卖鱼」打开鱼桶，卖完回来这张卡还在', W / 2, cy + 166);
    }
    ctx.textAlign = 'left';

    if (B.room) {
      drawButton(ctx, B.keep.x, B.keep.y, B.keep.w, B.keep.h, '收进鱼桶', { fill: '#2f8f5b', fontSize: 15 });
      drawButton(ctx, B.release.x, B.release.y, B.release.w, B.release.h, '放生', { fill: '#7a8a6a', fontSize: 14 });
    } else {
      drawButton(ctx, B.sell.x, B.sell.y, B.sell.w, B.sell.h, '去卖鱼', { fill: '#2f8f5b', fontSize: 15 });
      drawButton(ctx, B.release.x, B.release.y, B.release.w, B.release.h, '放生', { fill: '#7a8a6a', fontSize: 14 });
    }
  }

  _renderBroke(ctx, W, H) {
    const cw = Math.min(W - 32, 320), ch = 230;
    const cx = (W - cw) / 2, cy = (H - ch) / 2 - 30;
    drawCard(ctx, cx, cy, cw, ch);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#c0392b';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText('啪！竿断了', W / 2, cy + 52);
    ctx.fillStyle = '#3a2a14';
    ctx.font = '14px sans-serif';
    ctx.fillText(`鱼的拉力 ${this.fishPull.toFixed(1)} 斤`, W / 2, cy + 92);
    ctx.fillText(`装备拉力只有 ${this.gearPull.toFixed(1)} 斤`, W / 2, cy + 116);
    ctx.fillStyle = '#6b5a3a';
    ctx.font = '13px sans-serif';
    ctx.fillText('换根结实的竿再来', W / 2, cy + 146);
    ctx.textAlign = 'left';
    drawButton(ctx, cx + 20, cy + ch - 62, cw - 40, 44, '知道了', { fill: '#6a6a6a', fontSize: 14 });
  }
}
