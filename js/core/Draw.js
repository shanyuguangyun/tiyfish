/**
 * 绘图工具集 - 纯 Canvas 2D 绘制
 * 约定：所有绘制函数结束后恢复 textAlign/textBaseline，避免污染后续文字
 */

export function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** 绘制按钮 */
export function drawButton(ctx, x, y, w, h, text, { fill = '#3b6ea5', textColor = '#fff', disabled = false, fontSize = 14 } = {}) {
  const c = disabled ? '#9aa5ad' : fill;
  roundRect(ctx, x, y, w, h, 8);
  ctx.fillStyle = c;
  ctx.fill();
  ctx.fillStyle = textColor;
  ctx.font = `${fontSize}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + w / 2, y + h / 2 + 1);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

/** 判断点是否在矩形内（触摸命中） */
export function hitRect(px, py, x, y, w, h) {
  return px >= x && px <= x + w && py >= y && py <= y + h;
}

/**
 * cover 铺满：按高度铺满、水平居中，底部对齐（保证地面不被裁掉）
 * @param {number} aspect 图片宽高比 w/h
 */
export function coverRect(aspect, W, H) {
  let dw = H * aspect;
  let dh = H;
  const scale = Math.max(W / dw, 1);
  dw *= scale;
  dh *= scale;
  return { dx: (W - dw) / 2, dy: H - dh, dw, dh };
}

/** 绘制铺满的背景图，返回其矩形（便于按比例定位） */
export function drawCover(ctx, img, W, H, aspect) {
  const r = coverRect(aspect || (img.width / img.height), W, H);
  if (img) ctx.drawImage(img, r.dx, r.dy, r.dw, r.dh);
  return r;
}

/** 顶部压暗渐变，保证状态栏文字可读 */
export function drawTopShade(ctx, W) {
  const g = ctx.createLinearGradient(0, 0, 0, 74);
  g.addColorStop(0, 'rgba(0,0,0,0.32)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, 74);
}

/** 半透明圆角标签（用于场景内提示文字） */
export function drawPill(ctx, x, y, w, h, text, { bg = 'rgba(20,30,20,0.6)', color = '#fff', fontSize = 13, bold = true } = {}) {
  roundRect(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.fillStyle = color;
  ctx.font = `${bold ? 'bold ' : ''}${fontSize}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + w / 2, y + h / 2 + 1);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

/** 半透明信息卡（居中） */
export function drawCard(ctx, x, y, w, h, r = 16) {
  ctx.fillStyle = 'rgba(250,246,236,0.97)';
  roundRect(ctx, x, y, w, h, r);
  ctx.fill();
  ctx.strokeStyle = 'rgba(90,70,40,0.25)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

/** 顶部信息栏：钱、体力（自动避让，不重叠） */
export function drawTopBar(ctx, state, W) {
  const H_BAR = 46;
  ctx.fillStyle = 'rgba(20,30,20,0.55)';
  ctx.fillRect(0, 0, W, H_BAR);

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  // 钱
  ctx.fillStyle = '#ffd86b';
  ctx.font = 'bold 15px sans-serif';
  ctx.fillText(`¥${state.money.toFixed(1)}`, 14, H_BAR / 2);

  // 体力条（右侧）
  const bw = Math.min(120, W * 0.32);
  const bx = W - 14 - bw;
  const by = H_BAR / 2 - 10;
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  roundRect(ctx, bx, by, bw, 20, 6);
  ctx.fill();
  const ratio = Math.max(0, Math.min(1, state.stamina / state.maxStamina));
  ctx.fillStyle = ratio > 0.3 ? '#58c86b' : '#e05252';
  if (ratio > 0) {
    roundRect(ctx, bx + 2, by + 2, Math.max(2, (bw - 4) * ratio), 16, 4);
    ctx.fill();
  }
  ctx.fillStyle = '#fff';
  ctx.font = '11px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`体力 ${Math.round(state.stamina)}/${state.maxStamina}`, bx + bw / 2, H_BAR / 2);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

/** 弹出提示 toast（居中，自动换行） */
export function drawToast(ctx, msg, W, H) {
  if (!msg) return;
  const maxW = Math.min(W - 60, 280);
  ctx.font = '14px sans-serif';
  // 简单换行
  const lines = [];
  let cur = '';
  for (const ch of String(msg)) {
    if (ctx.measureText(cur + ch).width > maxW - 28) {
      lines.push(cur);
      cur = ch;
    } else {
      cur += ch;
    }
  }
  if (cur) lines.push(cur);
  const lineH = 20;
  const boxH = lines.length * lineH + 22;
  const boxW = maxW;
  const bx = (W - boxW) / 2;
  const by = H / 2 - boxH / 2;

  ctx.fillStyle = 'rgba(0,0,0,0.78)';
  roundRect(ctx, bx, by, boxW, boxH, 10);
  ctx.fill();

  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach((ln, i) => {
    ctx.fillText(ln, W / 2, by + 18 + i * lineH);
  });
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}
