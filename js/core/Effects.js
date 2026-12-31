/**
 * 轻量粒子 / 飘字系统（砍竹碎屑、落叶、泥土、水花、涟漪、提示文字）
 * 用法：effects.burst(x, y, 8, {...}); effects.ring(x, y, {...}); effects.text(x, y, '咔嚓！', {...});
 */
export class Effects {
  constructor() {
    this.parts = [];
    this.texts = [];
  }

  clear() {
    this.parts.length = 0;
    this.texts.length = 0;
  }

  spawn(x, y, o = {}) {
    const life = o.life || 40;
    this.parts.push({
      x, y,
      vx: o.vx || 0,
      vy: o.vy || 0,
      g: o.g === undefined ? 0.12 : o.g,
      drag: o.drag === undefined ? 0.99 : o.drag,
      life, max: life,
      size: o.size || 3,
      color: o.color || '#ffffff',
      shape: o.shape || 'circle',
      rot: o.rot || 0,
      vr: o.vr || 0,
      alpha: o.alpha === undefined ? 1 : o.alpha,
    });
  }

  /** 向某方向扇形喷射粒子 */
  burst(x, y, n, o = {}) {
    const baseAngle = o.angle === undefined ? -Math.PI / 2 : o.angle;
    const spread = o.spread === undefined ? Math.PI : o.spread;
    for (let i = 0; i < n; i++) {
      const a = baseAngle + (Math.random() - 0.5) * spread;
      const sp = (o.speed || 2) * (0.45 + Math.random() * 0.85);
      this.spawn(
        x + (Math.random() - 0.5) * (o.jitter || 6),
        y + (Math.random() - 0.5) * (o.jitter || 6),
        {
          vx: Math.cos(a) * sp + (o.vx || 0),
          vy: Math.sin(a) * sp + (o.vy || 0),
          g: o.g,
          drag: o.drag,
          life: (o.life || 40) * (0.7 + Math.random() * 0.6),
          size: (o.size || 3) * (0.6 + Math.random() * 0.8),
          color: Array.isArray(o.colors) ? o.colors[(Math.random() * o.colors.length) | 0] : (o.color || '#ffffff'),
          shape: o.shape || 'circle',
          vr: (Math.random() - 0.5) * (o.vr || 0.3),
          alpha: o.alpha,
        }
      );
    }
  }

  /** 水波纹 / 圆环扩散 */
  ring(x, y, o = {}) {
    this.spawn(x, y, {
      shape: 'ring',
      g: 0, drag: 1,
      life: o.life || 34,
      size: o.size || 8,
      color: o.color || 'rgba(255,255,255,0.9)',
    });
  }

  /** 飘字 */
  text(x, y, str, o = {}) {
    const life = o.life || 50;
    this.texts.push({
      x, y, str, life, max: life,
      color: o.color || '#ffffff',
      size: o.size || 16,
      vy: o.vy === undefined ? -0.9 : o.vy,
      vx: o.vx || 0,
    });
  }

  update() {
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.vy += p.g;
      p.vx *= p.drag;
      p.vy *= p.drag;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vr;
      if (--p.life <= 0) this.parts.splice(i, 1);
    }
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.x += t.vx;
      t.y += t.vy;
      t.vy *= 0.95;
      if (--t.life <= 0) this.texts.splice(i, 1);
    }
  }

  draw(ctx) {
    ctx.save();
    for (const p of this.parts) {
      const k = p.life / p.max;
      if (p.shape === 'ring') {
        const r = p.size * (1 + (1 - k) * 3.2);
        ctx.globalAlpha = k * 0.75 * p.alpha;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, r, r * 0.42, 0, 0, Math.PI * 2);
        ctx.stroke();
        continue;
      }
      ctx.globalAlpha = Math.max(0, Math.min(1, k * 1.2)) * p.alpha;
      ctx.fillStyle = p.color;
      if (p.shape === 'square') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 1.5);
        ctx.restore();
      } else if (p.shape === 'leaf') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.beginPath();
        ctx.ellipse(0, 0, p.size * 1.7, p.size * 0.62, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (p.shape === 'drop') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.beginPath();
        ctx.ellipse(0, 0, p.size * 0.7, p.size * 1.3, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    for (const t of this.texts) {
      const k = t.life / t.max;
      ctx.globalAlpha = Math.max(0, Math.min(1, k * 1.8));
      ctx.font = `bold ${t.size}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(50,35,10,0.55)';
      ctx.strokeText(t.str, t.x, t.y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.str, t.x, t.y);
    }
    ctx.restore();
  }
}
