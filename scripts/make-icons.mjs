// Erzeugt die App-Icons (PNG) beim Build – ohne zusätzliche Abhängigkeiten.
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function inPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function inRoundRect(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

// Gibt für einen Punkt (0–1) die Farbe zurück
function shade(u, v, maskable) {
  const BG = [29, 78, 216, 255];
  let c = [0, 0, 0, 0];
  if (maskable || inRoundRect(u, v, 0, 0, 1, 1, 0.22)) c = BG;
  const pad = maskable ? 0.3 : 0.22;
  const x0 = pad + 0.06, y0 = pad, x1 = 1 - pad - 0.06, y1 = 1 - pad;
  const fold = (x1 - x0) * 0.28;
  if (inPoly(u, v, [[x0, y0], [x1 - fold, y0], [x1, y0 + fold], [x1, y1], [x0, y1]])) c = [255, 255, 255, 255];
  if (inPoly(u, v, [[x1 - fold, y0], [x1 - fold, y0 + fold], [x1, y0 + fold]])) c = [191, 219, 254, 255];
  const lw = 0.022;
  [0.38, 0.5, 0.62, 0.74].forEach((f, i) => {
    const y = y0 + (y1 - y0) * f;
    const xe = x1 - (x1 - x0) * (i < 3 ? 0.14 : 0.4);
    if (inRoundRect(u, v, x0 + (x1 - x0) * 0.14, y - lw, xe, y + lw, lw)) c = [148, 163, 184, 255];
  });
  const ys = y0 + (y1 - y0) * 0.56;
  if (inRoundRect(u, v, pad - 0.02, ys - lw * 2, 1 - pad + 0.02, ys + lw * 2, lw * 2)) c = [34, 211, 238, 255];
  return c;
}

function render(size, maskable) {
  const ss = 4;
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const acc = [0, 0, 0, 0];
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const c = shade((x + (sx + 0.5) / ss) / size, (y + (sy + 0.5) / ss) / size, maskable);
          const a = c[3] / 255;
          acc[0] += c[0] * a;
          acc[1] += c[1] * a;
          acc[2] += c[2] * a;
          acc[3] += c[3];
        }
      }
      const n = ss * ss;
      const alpha = acc[3] / n;
      const o = (y * size + x) * 4;
      const div = alpha > 0 ? (acc[3] / 255) : 1;
      buf[o] = Math.round(acc[0] / div);
      buf[o + 1] = Math.round(acc[1] / div);
      buf[o + 2] = Math.round(acc[2] / div);
      buf[o + 3] = Math.round(alpha);
    }
  }
  return png(size, buf);
}

const out = [
  ["public/icons/icon-192.png", 192, false],
  ["public/icons/icon-512.png", 512, false],
  ["public/icons/icon-maskable-512.png", 512, true],
  ["public/icons/apple-touch-icon.png", 180, true],
  ["app/icon.png", 192, false],
];
for (const [file, size, maskable] of out) {
  const dest = join(root, file);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, render(size, maskable));
}
console.log(`[make-icons] ${out.length} Icons erzeugt.`);
