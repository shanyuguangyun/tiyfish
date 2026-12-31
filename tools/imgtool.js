/**
 * 纯 Node 图片工具（无外部依赖）
 * 用法：
 *   node tools/imgtool.js resize <in.png> <out.png> <w> <h>
 */
const fs = require('fs');
const zlib = require('zlib');

function readPng(file) {
  const buf = fs.readFileSync(file);
  let off = 8, ihdr = null, idat = [], plte = null;
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.slice(off + 8, off + 8 + len);
    if (type === 'IHDR') ihdr = { w: data.readUInt32BE(0), h: data.readUInt32BE(4), bitDepth: data[8], colorType: data[9], interlace: data[12] };
    if (type === 'PLTE') plte = data;
    if (type === 'IDAT') idat.push(data);
    if (type === 'IEND') break;
    off += 12 + len;
  }
  if (ihdr.interlace) throw new Error('interlaced PNG not supported');
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const ct = ihdr.colorType;
  const channels = ct === 6 ? 4 : ct === 2 ? 3 : ct === 0 ? 1 : ct === 4 ? 2 : ct === 3 ? 1 : 0;
  if (!channels) throw new Error('unsupported colorType ' + ct);
  const bpp = channels; // 8-bit assumed
  const stride = ihdr.w * bpp;
  const px = Buffer.alloc(ihdr.w * ihdr.h * 4);
  let prevRow = Buffer.alloc(stride);
  for (let y = 0; y < ihdr.h; y++) {
    const rowOff = y * (stride + 1);
    const filter = raw[rowOff];
    const row = Buffer.from(raw.slice(rowOff + 1, rowOff + 1 + stride));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? row[x - bpp] : 0;
      const b = y > 0 ? prevRow[x] : 0;
      const c = (x >= bpp && y > 0) ? prevRow[x - bpp] : 0;
      let v = row[x];
      if (filter === 1) v = (v + a) & 255;
      else if (filter === 2) v = (v + b) & 255;
      else if (filter === 3) v = (v + ((a + b) >> 1)) & 255;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        const pr = (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
        v = (v + pr) & 255;
      }
      row[x] = v;
    }
    for (let x = 0; x < ihdr.w; x++) {
      const si = x * bpp;
      const di = (y * ihdr.w + x) * 4;
      if (ct === 6) { px[di] = row[si]; px[di + 1] = row[si + 1]; px[di + 2] = row[si + 2]; px[di + 3] = row[si + 3]; }
      else if (ct === 2) { px[di] = row[si]; px[di + 1] = row[si + 1]; px[di + 2] = row[si + 2]; px[di + 3] = 255; }
      else if (ct === 0) { px[di] = px[di + 1] = px[di + 2] = row[si]; px[di + 3] = 255; }
      else if (ct === 4) { px[di] = px[di + 1] = px[di + 2] = row[si]; px[di + 3] = row[si + 1]; }
      else if (ct === 3) { const i = row[si] * 3; px[di] = plte[i]; px[di + 1] = plte[i + 1]; px[di + 2] = plte[i + 2]; px[di + 3] = 255; }
    }
    prevRow = row;
  }
  return { w: ihdr.w, h: ihdr.h, px };
}

function crc32(buf) {
  let c, table = crc32.table;
  if (!table) {
    table = crc32.table = [];
    for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c; }
  }
  c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = table[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function writePng(file, w, h, px) {
  const stride = w * 4;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 0;
    px.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const t = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.concat([t, data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(crcBuf) >>> 0);
    return Buffer.concat([len, t, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  fs.writeFileSync(file, Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]));
}

/** 面积平均缩放（比最近邻平滑，适合插画底图） */
function resize(inFile, outFile, tw, th) {
  const { w, h, px } = readPng(inFile);
  const out = Buffer.alloc(tw * th * 4);
  const sx = w / tw, sy = h / th;
  for (let y = 0; y < th; y++) {
    const y0 = Math.floor(y * sy), y1 = Math.min(h, Math.max(y0 + 1, Math.floor((y + 1) * sy)));
    for (let x = 0; x < tw; x++) {
      const x0 = Math.floor(x * sx), x1 = Math.min(w, Math.max(x0 + 1, Math.floor((x + 1) * sx)));
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * w + xx) * 4;
          r += px[i]; g += px[i + 1]; b += px[i + 2]; a += px[i + 3]; n++;
        }
      }
      const di = (y * tw + x) * 4;
      out[di] = Math.round(r / n); out[di + 1] = Math.round(g / n); out[di + 2] = Math.round(b / n); out[di + 3] = Math.round(a / n);
    }
  }
  writePng(outFile, tw, th, out);
  console.log(`resized ${inFile} (${w}x${h}) -> ${outFile} (${tw}x${th})`);
}

function crop(inFile, outFile, fx0, fy0, fx1, fy1, ow) {
  const { w, h, px } = readPng(inFile);
  const x0 = Math.round(fx0 * w), y0 = Math.round(fy0 * h), x1 = Math.round(fx1 * w), y1 = Math.round(fy1 * h);
  const cw = x1 - x0, ch = y1 - y0;
  const oh = Math.round(ow * ch / cw);
  const out = Buffer.alloc(ow * oh * 4);
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    const sx = x0 + Math.min(cw - 1, Math.floor(x * cw / ow));
    const sy = y0 + Math.min(ch - 1, Math.floor(y * ch / oh));
    const si = (sy * w + sx) * 4, di = (y * ow + x) * 4;
    out[di] = px[si]; out[di + 1] = px[si + 1]; out[di + 2] = px[si + 2]; out[di + 3] = px[si + 3];
  }
  writePng(outFile, ow, oh, out);
  console.log('cropped', inFile, '->', outFile, ow + 'x' + oh, 'from', x0, y0, x1, y1);
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'resize') resize(args[0], args[1], +args[2], +args[3]);
else if (cmd === 'crop') crop(args[0], args[1], +args[2], +args[3], +args[4], +args[5], +args[6]);
else { console.log('usage: node tools/imgtool.js resize in.png out.png w h | crop in.png out.png fx0 fy0 fx1 fy1 outW'); }
