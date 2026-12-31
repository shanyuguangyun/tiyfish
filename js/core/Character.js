/**
 * 主角 - 2D 四向可走动角色（贴图 + 程序化动画）
 * 坐标 (x, y) 为脚底落点，支持任意方向二维移动（斜着走也可以）
 * 朝向：dir = up / down / left / right
 *   - 向上走用背面贴图 char_cat_back，向下/左右用正面贴图
 *   - 左右转身用平滑翻面（faceX），换轴/前后转身用短暂挤压（turnT）
 * 姿态：idle / walk / chop（挥砍）/ dig（挖土）/ cast（抛竿）/ fight（遛鱼）/ hold（收鱼）/ bait（蹲下换饵，poseArg=饵料）
 */
import { assets } from './Assets.js';

export class Character {
  constructor(x, y) {
    this.x = x;
    this.y = y;
    this.targetX = null;
    this.targetY = null;
    this.dir = 'down';       // up / down / left / right
    this.facing = 1;         // 1 朝右，-1 朝左（平滑翻转目标）
    this.faceX = 1;          // 平滑翻转当前值
    this.turnT = 1;          // 转身挤压动画进度 0→1
    this.speed = 1.55;       // 每帧移动像素（慢一点，有散步感）
    this.moving = false;
    this.walkT = 0;          // 步态相位
    this.idleT = 0;
    this.stepDust = 0;
    this.height = 64;        // 绘制高度（像素），由场景设置
    this.scale = 1;          // 纵深缩放（场景按 y 计算）
    this.pose = 'idle';
    this.poseT = 0;
    this.poseDur = 0;
    this.poseArg = '';       // 姿态附加参数（换饵时：earthworm / grass / none）
    this.lean = 0;           // 遛鱼时身体后仰
    this.alpha = 1;
    this.visible = true;
    this.dust = [];
  }

  moveTo(tx, ty) {
    if (ty === undefined || ty === null) ty = this.y;
    this.targetX = tx;
    this.targetY = ty;
    this.moving = true;
  }

  stop() {
    this.targetX = null;
    this.targetY = null;
    this.moving = false;
  }

  get arrived() {
    return this.targetX === null;
  }

  setPose(name, dur = 0, arg = '') {
    this.pose = name;
    this.poseT = 0;
    this.poseDur = dur;
    this.poseArg = arg || '';
  }

  clearPose() {
    this.pose = 'idle';
    this.poseT = 0;
    this.poseDur = 0;
    this.poseArg = '';
    this.lean = 0;
  }

  /** 强制朝向（例如抛竿时面向水面） */
  setDir(d) {
    if (this.dir === d) return;
    const wasH = this.dir === 'left' || this.dir === 'right';
    const isH = d === 'left' || d === 'right';
    if (wasH !== isH || this.dir === 'up' || d === 'up') this.turnT = 0;
    this.dir = d;
    if (d === 'left') this.facing = -1;
    else if (d === 'right') this.facing = 1;
  }

  /** 根据移动向量决定朝向 */
  _faceTowards(dx, dy) {
    const adx = Math.abs(dx), ady = Math.abs(dy);
    let d;
    if (adx > ady * 0.85) d = dx > 0 ? 'right' : 'left';
    else if (dy > 0) d = 'down';
    else if (dy < 0) d = 'up';
    else d = this.dir;
    this.setDir(d);
  }

  update() {
    this.idleT += 0.04;
    if (this.targetX !== null) {
      const tx = this.targetX;
      const ty = this.targetY === null ? this.y : this.targetY;
      const dx = tx - this.x;
      const dy = ty - this.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= this.speed) {
        this.x = tx;
        this.y = ty;
        this.stop();
      } else {
        this._faceTowards(dx, dy);
        this.x += (dx / dist) * this.speed;
        this.y += (dy / dist) * this.speed;
        this.walkT += 0.135;
        this.moving = true;
        this.stepDust -= 1;
        if (this.stepDust <= 0) {
          this.stepDust = 15;
          this._puff();
        }
      }
    } else {
      this.moving = false;
    }

    // 翻转平滑 + 转身挤压恢复
    this.faceX += (this.facing - this.faceX) * 0.26;
    if (Math.abs(this.facing - this.faceX) < 0.04) this.faceX = this.facing;
    if (this.turnT < 1) this.turnT = Math.min(1, this.turnT + 0.15);

    for (let i = this.dust.length - 1; i >= 0; i--) {
      const d = this.dust[i];
      d.x += d.vx;
      d.y += d.vy;
      d.vy *= 0.94;
      d.size += 0.08;
      if (--d.life <= 0) this.dust.splice(i, 1);
    }
    if (this.poseDur > 0) {
      this.poseT += 1;
      if (this.poseT >= this.poseDur) this.clearPose();
    }
  }

  _puff() {
    const h = this.height * this.scale;
    this.dust.push({
      x: this.x - this.facing * h * 0.12 + (Math.random() - 0.5) * 4,
      y: this.y - 1,
      vx: -this.facing * (0.1 + Math.random() * 0.25),
      vy: -0.08 - Math.random() * 0.12,
      life: 18, max: 18,
      size: Math.max(1.8, h * 0.042),
    });
  }

  draw(ctx) {
    if (!this.visible) return;
    const h = this.height * this.scale;
    const w = h;
    const back = this.dir === 'up' && this.pose !== 'chop' && this.pose !== 'dig' && this.pose !== 'bait';
    const img = back ? (assets.get('char_cat_back') || assets.get('char_cat')) : assets.get('char_cat');

    // 脚下投影
    ctx.save();
    ctx.globalAlpha = 0.22 * this.alpha;
    ctx.fillStyle = '#2a3a18';
    ctx.beginPath();
    ctx.ellipse(this.x, this.y - 1, w * 0.27, Math.max(2, h * 0.06), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 走路扬尘
    ctx.save();
    for (const d of this.dust) {
      ctx.globalAlpha = (d.life / d.max) * 0.42 * this.alpha;
      ctx.fillStyle = '#e8dcc0';
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 姿态参数
    let bob = 0, angle = 0, sx = 1, sy = 1;
    if (this.pose === 'chop') {
      const k = (this.poseT % 28) / 28;
      if (k < 0.5) {
        const p = k / 0.5;
        angle = -this.facing * 0.10 * p;
        bob = h * 0.02 * p;
      } else if (k < 0.66) {
        const p = (k - 0.5) / 0.16;
        angle = this.facing * 0.16 * p;
      } else {
        const p = (k - 0.66) / 0.34;
        angle = this.facing * 0.16 * (1 - p);
      }
    } else if (this.pose === 'dig') {
      const s = Math.sin(this.poseT * 0.42);
      sy = 0.9 - Math.abs(s) * 0.03;
      angle = this.facing * 0.10;
      bob = Math.abs(s) * h * 0.015;
    } else if (this.pose === 'cast') {
      angle = -this.facing * 0.08;
      bob = h * 0.01;
    } else if (this.pose === 'hold') {
      bob = Math.abs(Math.sin(this.poseT * 0.3)) * h * 0.03;
    } else if (this.pose === 'bait') {
      // 蹲下换饵：整个身子压到八成多，手在饵盒上拨弄
      const s = Math.sin(this.poseT * 0.26);
      sy = 0.81 - Math.abs(s) * 0.03;
      bob = Math.abs(s) * h * 0.024;
      angle = this.facing * 0.08;
    } else if (this.moving) {
      const s = Math.sin(this.walkT);
      bob = Math.abs(s) * h * 0.06;
      angle = s * 0.055;
      sy = 1 - Math.abs(s) * 0.045;
      sx = 1 + Math.abs(s) * 0.025;
    } else {
      bob = Math.sin(this.idleT) * h * 0.012;
      sy = 1 + Math.sin(this.idleT * 0.7) * 0.008;
    }
    if (this.pose === 'fight') {
      angle += -this.facing * this.lean * 0.26;
      bob += Math.sin(this.poseT * 0.9) * this.lean * h * 0.012;
    }

    // 转身挤压：0 → 0.4 → 1
    let turnSq = 1;
    if (this.turnT < 1) {
      const e = 1 - Math.pow(1 - this.turnT, 2);
      turnSq = 0.38 + 0.62 * e;
    }
    const scaleX = this.faceX * sx * turnSq;

    ctx.save();
    ctx.globalAlpha = this.alpha;
    ctx.translate(this.x, this.y - bob);
    ctx.rotate(angle);
    ctx.scale(scaleX, sy);
    if (img) ctx.drawImage(img, -w / 2, -h, w, h);
    else this._drawFallback(ctx, h);
    ctx.restore();

    // 手持工具
    if (this.pose === 'chop') this._drawAxe(ctx, h);
    else if (this.pose === 'dig') this._drawShovel(ctx, h);
    else if (this.pose === 'bait') this._drawBaitGear(ctx, h);
  }

  /** 换饵动作：脚边一只打开的饵盒，手里捏着要换上的饵（或从钩上摘下的旧饵） */
  _drawBaitGear(ctx, h) {
    const f = this.facing >= 0 ? 1 : -1;
    const bx = this.x + f * h * 0.36;
    const by = this.y - h * 0.015;
    const wob = Math.sin(this.poseT * 0.3);
    const target = this.poseArg || 'earthworm';
    const hx = this.x + f * h * 0.2;
    const hy = this.y - h * 0.4;
    ctx.save();
    // 饵盒（铁皮盒，盖子敞开；装草饵的盒子是绿的）
    ctx.fillStyle = 'rgba(40,30,20,0.25)';
    ctx.beginPath();
    ctx.ellipse(bx, by + 1, h * 0.17, h * 0.05, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = target === 'grass' ? '#3f7a4a' : '#b8452f';
    ctx.beginPath();
    ctx.ellipse(bx, by - h * 0.045, h * 0.16, h * 0.075, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#6b4a2c';
    ctx.beginPath();
    ctx.ellipse(bx, by - h * 0.062, h * 0.125, h * 0.052, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath();
    ctx.ellipse(bx - h * 0.05, by - h * 0.085, h * 0.045, h * 0.018, 0, 0, Math.PI * 2);
    ctx.fill();

    if (target === 'earthworm') {
      // 盒里露出的几条蚯蚓
      ctx.strokeStyle = '#e58497';
      ctx.lineWidth = Math.max(1.2, h * 0.03);
      ctx.lineCap = 'round';
      for (let i = 0; i < 2; i++) {
        const wx = bx + (i - 0.5) * h * 0.1;
        ctx.beginPath();
        ctx.moveTo(wx - h * 0.03, by - h * 0.062);
        ctx.quadraticCurveTo(wx, by - h * 0.105, wx + h * 0.035, by - h * 0.068);
        ctx.stroke();
      }
    } else if (target === 'grass') {
      // 盒里露出的草叶
      ctx.strokeStyle = '#6fae3e';
      ctx.lineWidth = Math.max(1.2, h * 0.03);
      ctx.lineCap = 'round';
      for (let i = 0; i < 4; i++) {
        const gx = bx + (i - 1.5) * h * 0.05;
        ctx.beginPath();
        ctx.moveTo(gx, by - h * 0.07);
        ctx.lineTo(gx + (i - 1.5) * h * 0.03, by - h * 0.17 - (i % 2) * h * 0.025);
        ctx.stroke();
      }
      // 手里捏着的一小撮草饵，往钩上缠
      ctx.strokeStyle = '#5f9e34';
      ctx.lineWidth = Math.max(2, h * 0.045);
      ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(hx, hy + h * 0.02);
        ctx.quadraticCurveTo(
          hx + f * h * (0.06 + i * 0.03), hy - h * (0.04 + i * 0.02) + wob * h * 0.012,
          hx + f * h * (0.1 + i * 0.035), hy - h * (0.1 + i * 0.03) + wob * h * 0.02,
        );
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(200,235,150,0.55)';
      ctx.lineWidth = Math.max(0.8, h * 0.016);
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      ctx.lineTo(hx + f * h * 0.09, hy - h * 0.1);
      ctx.stroke();
    } else if (target === 'none') {
      // 摘饵：手里捏着露出来的空钩，旧蚯蚓被捋下来掉在盒边
      ctx.strokeStyle = '#9aa4ac';
      ctx.lineWidth = Math.max(1.6, h * 0.035);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      ctx.lineTo(hx + f * h * 0.03, hy - h * 0.09);
      ctx.arc(hx + f * h * 0.015, hy - h * 0.09, h * 0.03, 0, Math.PI * 0.95, f < 0);
      ctx.stroke();
      const drop = Math.min(1, this.poseT / 22);
      const dx = hx + f * h * 0.09 + drop * h * 0.07;
      const dy = hy + drop * h * 0.3;
      ctx.strokeStyle = '#e58497';
      ctx.lineWidth = Math.max(2, h * 0.048);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(dx, dy);
      ctx.quadraticCurveTo(dx + f * h * 0.04, dy + h * 0.07, dx - f * h * 0.01, dy + h * 0.12);
      ctx.stroke();
    } else {
      // 蚯蚓：穿饵时一伸一缩
      ctx.strokeStyle = '#e58497';
      ctx.lineWidth = Math.max(2.2, h * 0.055);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      for (let i = 1; i <= 6; i++) {
        const p = i / 6;
        const px = hx + f * h * 0.11 * p + Math.sin(p * 5 + this.poseT * 0.5) * h * 0.03 * p;
        const py = hy - h * 0.1 * p + Math.cos(p * 4 + this.poseT * 0.42) * h * 0.03 * p * (0.4 + wob * 0.3);
        ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,220,226,0.55)';
      ctx.lineWidth = Math.max(0.8, h * 0.018);
      ctx.beginPath();
      ctx.moveTo(hx, hy - 1);
      ctx.lineTo(hx + f * h * 0.1, hy - h * 0.09);
      ctx.stroke();
    }
    ctx.restore();
  }

  _handPoint(h) {
    return { x: this.x + this.facing * h * 0.30, y: this.y - h * 0.42 };
  }

  _drawAxe(ctx, h) {
    const k = (this.poseT % 28) / 28;
    let a;
    if (k < 0.5) a = -2.5 + (k / 0.5) * 1.5;
    else if (k < 0.66) a = -1.0 + ((k - 0.5) / 0.16) * 2.6;
    else a = 1.6 - ((k - 0.66) / 0.34) * 4.1;
    const ang = this.facing > 0 ? a : Math.PI - a;
    const p = this._handPoint(h);
    const len = h * 0.62;
    const ex = p.x + Math.cos(ang) * len;
    const ey = p.y + Math.sin(ang) * len;
    ctx.save();
    ctx.strokeStyle = '#8a5a2a';
    ctx.lineWidth = Math.max(2.5, h * 0.055);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.translate(ex, ey);
    ctx.rotate(ang + Math.PI / 2);
    ctx.fillStyle = '#c9d2d8';
    ctx.beginPath();
    ctx.moveTo(-h * 0.09, -h * 0.02);
    ctx.lineTo(h * 0.09, -h * 0.02);
    ctx.lineTo(h * 0.11, h * 0.12);
    ctx.lineTo(-h * 0.02, h * 0.10);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(70,80,90,0.7)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }

  _drawShovel(ctx, h) {
    const s = Math.sin(this.poseT * 0.42);
    const ang = this.facing > 0 ? (1.05 + s * 0.35) : (Math.PI - 1.05 - s * 0.35);
    const p = this._handPoint(h);
    const len = h * 0.55;
    const ex = p.x + Math.cos(ang) * len;
    const ey = p.y + Math.sin(ang) * len;
    ctx.save();
    ctx.strokeStyle = '#9a6a3a';
    ctx.lineWidth = Math.max(2.5, h * 0.05);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.translate(ex, ey);
    ctx.rotate(ang - Math.PI / 2);
    ctx.fillStyle = '#b8c2c8';
    ctx.beginPath();
    ctx.moveTo(-h * 0.07, 0);
    ctx.lineTo(h * 0.07, 0);
    ctx.lineTo(h * 0.05, h * 0.14);
    ctx.lineTo(-h * 0.05, h * 0.14);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  _drawFallback(ctx, h) {
    const s = h / 64;
    ctx.fillStyle = '#f3f3f3';
    ctx.fillRect(-10 * s, -30 * s, 20 * s, 18 * s);
    ctx.fillStyle = '#3a6ea5';
    ctx.fillRect(-9 * s, -14 * s, 18 * s, 8 * s);
    ctx.fillStyle = '#e8a45c';
    ctx.beginPath();
    ctx.arc(0, -40 * s, 14 * s, 0, Math.PI * 2);
    ctx.fill();
  }
}
