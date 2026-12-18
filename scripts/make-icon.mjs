// Generates build/icon.png (512x512): a golden hex island with a red-roofed house.
import { writeFileSync, mkdirSync } from 'fs';
import { deflateSync } from 'zlib';

const S = 512;
const SS = 3; // supersampling
const img = new Float32Array(S * S * 4);

const hexDist = (x, y, r) => {
  // pointy-top hexagon "radius" metric
  const ax = Math.abs(x), ay = Math.abs(y);
  return Math.max(ay, ax * Math.sqrt(3) / 2 + ay / 2) / r;
};
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function shade(x, y) {
  // centred coords -1..1
  const d = hexDist(x, y, 0.92);
  if (d > 1) return null;
  let c;
  if (d > 0.9) c = [0.55, 0.33, 0.1]; // wooden rim
  else if (d > 0.83) c = [0.95, 0.74, 0.28]; // gold band
  else {
    // sea
    c = mix([0.25, 0.75, 0.8], [0.07, 0.4, 0.62], Math.min(1, d / 0.83));
    const id = hexDist(x, y - 0.02, 0.6);
    if (id < 1) {
      c = id > 0.86 ? [0.93, 0.83, 0.58] : mix([0.55, 0.8, 0.32], [0.33, 0.6, 0.22], (y + 0.6) / 1.2);
      // mountain
      const mx = x + 0.2, my = y + 0.12;
      if (my < 0.1 && my > -0.32 && Math.abs(mx) < (my + 0.32) * 0.75) c = my < -0.2 ? [0.97, 0.97, 1] : [0.55, 0.58, 0.63];
      // house body
      if (x > 0.02 && x < 0.32 && y > 0.02 && y < 0.24) c = [0.96, 0.92, 0.82];
      // roof
      const rx = x - 0.17;
      if (y <= 0.02 && y > -0.16 && Math.abs(rx) < (y + 0.16) * 1.15) c = [0.85, 0.26, 0.2];
      // door
      if (x > 0.14 && x < 0.2 && y > 0.12 && y < 0.24) c = [0.42, 0.26, 0.12];
      // trees
      for (const [tx, ty] of [[-0.35, 0.22], [-0.22, 0.3], [0.38, -0.2]]) {
        const dy = y - ty;
        if (dy < 0.05 && dy > -0.12 && Math.abs(x - tx) < (dy + 0.12) * 0.5) c = [0.16, 0.42, 0.18];
      }
    }
  }
  return c;
}

for (let py = 0; py < S; py++) {
  for (let px = 0; px < S; px++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < SS; sy++) {
      for (let sx = 0; sx < SS; sx++) {
        const x = ((px + (sx + 0.5) / SS) / S) * 2 - 1;
        const y = ((py + (sy + 0.5) / SS) / S) * 2 - 1;
        const c = shade(x, y);
        if (c) { r += c[0]; g += c[1]; b += c[2]; a += 1; }
      }
    }
    const n = SS * SS;
    const i = (py * S + px) * 4;
    img[i] = a ? r / a : 0; img[i + 1] = a ? g / a : 0; img[i + 2] = a ? b / a : 0; img[i + 3] = a / n;
  }
}

// PNG encode
const raw = Buffer.alloc((S * 4 + 1) * S);
for (let y = 0; y < S; y++) {
  raw[y * (S * 4 + 1)] = 0;
  for (let x = 0; x < S * 4; x++) raw[y * (S * 4 + 1) + 1 + x] = Math.round(Math.min(1, Math.max(0, img[y * S * 4 + x])) * 255);
}
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(S, 0);
ihdr.writeUInt32BE(S, 4);
ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
mkdirSync('build', { recursive: true });
writeFileSync('build/icon.png', png);
console.log('build/icon.png written', png.length, 'bytes');
