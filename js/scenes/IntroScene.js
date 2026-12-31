/**
 * 开场场景 - 叙事引入
 * 流程：黑屏旁白（逐句淡入）→ 一家三口吃饭（插画底图）→ 吃完溜出去 → 进入选图
 */
import { drawButton, hitRect, roundRect, coverRect, drawCover, drawCard, drawPill } from '../core/Draw.js';
import { assets } from '../core/Assets.js';
import { Character } from '../core/Character.js';

const STAGE = { narrate: 'narrate', dinner: 'dinner', leave: 'leave' };

const LINES = [
  '你回到了儿时暑假的那天……',
  '蝉鸣、蒲扇、凉席，还有晒得发烫的院子。',
  '妈妈喊你吃饭了。',
];

const DINNER_DIALOGUE = [
  { who: '妈妈', text: '慢点吃，锅里还有。' },
  { who: '爸爸', text: '下午别去河边野，危险。' },
  { who: '你', text: '知道啦——' },
  { who: '', text: '你心里却想着：村口河里的鱼，是不是又肥了？' },
];

const BG_ASPECT = 9 / 16;

export class IntroScene {
  constructor(game) {
    this.game = game;
    this.stage = STAGE.narrate;
    this.lineIdx = 0;
    this.lineAlpha = 0;
    this.startT = 0;
    this.dialogueIdx = 0;
    this.t = 0;
    this.cat = new Character(120, 400);
  }

  enter() {
    this.stage = STAGE.narrate;
    this.lineIdx = 0;
    this.lineAlpha = 0;
    this.startT = Date.now();
    this.dialogueIdx = 0;
  }

  update() {
    this.t += 1;
    if (this.stage === STAGE.narrate) {
      const elapsed = Date.now() - this.startT;
      if (this.lineIdx < LINES.length) this.lineAlpha = Math.min(1, elapsed / 800);
    }
    if (this.stage === STAGE.leave) {
      // 小猫往前走
      if (!this.cat.targetX) {
        this.cat.height = Math.round(this.game.H * 0.078);
        this.cat.y = this.game.H * 0.84;
        this.cat.moveTo(this.game.W * 0.72);
      }
      this.cat.update();
    }
  }

  onTouchStart(x, y) {
    if (this.stage === STAGE.narrate) {
      this.lineIdx++;
      if (this.lineIdx >= LINES.length) {
        this.stage = STAGE.dinner;
        this.dialogueIdx = 0;
      }
      this.startT = Date.now();
      this.lineAlpha = 0;
    } else if (this.stage === STAGE.dinner) {
      this.dialogueIdx++;
      if (this.dialogueIdx >= DINNER_DIALOGUE.length) {
        this.stage = STAGE.leave;
        this.cat.targetX = null;
        this.cat.x = this.game.W * 0.3;
      }
    } else if (this.stage === STAGE.leave) {
      this.game.switchScene('map');
    }
  }

  onTouchEnd(x, y) {}

  render(ctx, W, H) {
    if (this.stage === STAGE.narrate) this._renderNarrate(ctx, W, H);
    else if (this.stage === STAGE.dinner) this._renderDinner(ctx, W, H);
    else this._renderLeave(ctx, W, H);
  }

  _renderNarrate(ctx, W, H) {
    ctx.fillStyle = '#0b0b0c';
    ctx.fillRect(0, 0, W, H);

    // 中间一点暖光
    const g = ctx.createRadialGradient(W / 2, H * 0.45, 10, W / 2, H * 0.45, W * 0.9);
    g.addColorStop(0, 'rgba(255,200,120,0.10)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    const line = LINES[this.lineIdx] || '';
    ctx.globalAlpha = this.lineAlpha;
    ctx.fillStyle = '#f5e6c8';
    ctx.font = 'bold 19px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(line, W / 2, H * 0.45);
    ctx.globalAlpha = 1;

    // 进度点
    const dots = LINES.length;
    for (let i = 0; i < dots; i++) {
      ctx.beginPath();
      ctx.arc(W / 2 - (dots - 1) * 8 + i * 16, H * 0.55, 3, 0, Math.PI * 2);
      ctx.fillStyle = i <= this.lineIdx ? 'rgba(245,230,200,0.85)' : 'rgba(245,230,200,0.25)';
      ctx.fill();
    }

    ctx.fillStyle = 'rgba(255,255,255,0.38)';
    ctx.font = '12px sans-serif';
    ctx.fillText('点击继续', W / 2, H * 0.62);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  _renderDinner(ctx, W, H) {
    const img = assets.get('bg_dinner');
    if (img) drawCover(ctx, img, W, H, BG_ASPECT);
    else {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#f5d8a0');
      g.addColorStop(1, '#e0b878');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    const d = DINNER_DIALOGUE[Math.min(this.dialogueIdx, DINNER_DIALOGUE.length - 1)] || { who: '', text: '' };
    const cw = Math.min(W - 28, 360), ch = 104;
    const cx = (W - cw) / 2, cy = H - ch - 42;
    drawCard(ctx, cx, cy, cw, ch, 14);

    if (d.who) {
      ctx.font = 'bold 12px sans-serif';
      const tw = ctx.measureText(d.who).width + 18;
      drawPill(ctx, cx + 14, cy - 12, tw, 22, d.who, { bg: 'rgba(196,110,60,0.95)', fontSize: 12 });
    }

    ctx.fillStyle = '#3a2a14';
    ctx.font = '15px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(d.text, cx + 16, cy + 50);
    ctx.textBaseline = 'alphabetic';

    ctx.fillStyle = 'rgba(90,70,40,0.5)';
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('点击继续', cx + cw - 16, cy + ch - 14);
    ctx.textAlign = 'left';
  }

  _renderLeave(ctx, W, H) {
    const img = assets.get('bg_village');
    if (img) drawCover(ctx, img, W, H, BG_ASPECT);
    else {
      ctx.fillStyle = '#c87840';
      ctx.fillRect(0, 0, W, H);
    }

    // 傍晚暖色叠加
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(255,130,40,0.48)');
    g.addColorStop(0.55, 'rgba(255,110,30,0.26)');
    g.addColorStop(1, 'rgba(60,25,0,0.42)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // 小猫往前走
    this.cat.draw(ctx);

    // 文案
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(40,20,0,0.55)';
    ctx.font = 'bold 18px sans-serif';
    const line = '吃完午饭，你悄悄溜出了门……';
    const tw = ctx.measureText(line).width + 40;
    roundRect(ctx, (W - tw) / 2, 78, tw, 44, 22);
    ctx.fill();
    ctx.fillStyle = '#fff5e0';
    ctx.textBaseline = 'middle';
    ctx.fillText(line, W / 2, 101);

    ctx.fillStyle = 'rgba(255,245,224,0.9)';
    ctx.font = '13px sans-serif';
    ctx.fillText('点击开始你的暑假', W / 2, 150);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }
}
