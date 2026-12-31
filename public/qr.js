/* A small QR code encoder (byte mode, error correction M), so a payment QR is made on the phone:
   nothing about who pays whom is sent to a QR service, and it works offline. */
const ECC = [10,16,26,18,24,16,18,22,22,26,30,22,22,24,24,28,28,26,26,26,26,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28];
const BLOCKS = [1,1,1,2,2,4,4,4,5,5,5,8,9,9,10,10,11,13,14,16,17,17,18,20,21,23,25,26,28,29,31,33,35,37,38,40,43,45,47,49];
const MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => ((x / 3 | 0) + (y / 2 | 0)) % 2,
  (x, y) => x * y % 2 + x * y % 3, (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2];

function mul(a, b) {               // in GF(256)
  let z = 0;
  for (let i = 7; i >= 0; i--) z = ((z << 1) ^ ((z >>> 7) * 0x11d)) ^ (((b >>> i) & 1) * a);
  return z;
}
function divisor(degree) {
  const d = Array(degree).fill(0); d[degree - 1] = 1;
  for (let i = 0, root = 1; i < degree; i++, root = mul(root, 2)) {
    for (let j = 0; j < degree; j++) d[j] = mul(d[j], root) ^ (d[j + 1] || 0);
  }
  return d;
}
function remainder(data, div) {
  const r = div.map(() => 0);
  for (const b of data) { const f = b ^ r.shift(); r.push(0); div.forEach((c, i) => { r[i] ^= mul(c, f); }); }
  return r;
}
/* How many bytes (data and correction) fit in a version. */
function capacity(v) {
  let n = (16 * v + 128) * v + 64;
  if (v >= 2) { const a = (v / 7 | 0) + 2; n -= (25 * a - 10) * a - 55; if (v >= 7) n -= 36; }
  return n >> 3;
}

/* Lost points for patterns that are hard to scan; the mask with the fewest wins. */
function penalty(m) {
  const n = m.length; let score = 0, dark = 0;
  for (const g of [m, m[0].map((_, x) => m.map((row) => row[x]))]) for (const row of g) {
    const s = row.map(Number).join('');
    for (const run of s.match(/0{5,}|1{5,}/g) || []) score += run.length - 2;
    for (let i = 0; i + 11 <= n; i++) { const w = s.slice(i, i + 11); if (w === '10111010000' || w === '00001011101') score += 40; }
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    dark += m[y][x];
    if (x && y && m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) score += 3;
  }
  return score + Math.floor(Math.abs(dark * 20 / (n * n) - 10)) * 10;
}

/* The QR code for a text: rows of 1 (dark) and 0 (light), without the white border it needs around it. */
export function qr(text) {
  const bytes = [...new TextEncoder().encode(text)];
  let v = 1, room;
  for (; ; v++) {
    if (v > 40) throw new Error('Too long for a QR code');
    room = capacity(v) - ECC[v - 1] * BLOCKS[v - 1];
    if (bytes.length + (v < 10 ? 2 : 3) <= room) break;
  }
  // Mode (4 bits), length (8 or 16 bits), the bytes, a 4-bit end mark, then padding.
  const bits = ['0100', bytes.length.toString(2).padStart(v < 10 ? 8 : 16, '0'), ...bytes.map((b) => b.toString(2).padStart(8, '0')), '0000'].join('');
  const data = bits.match(/.{8}/g).map((b) => parseInt(b, 2));
  for (let p = 0xec; data.length < room; p ^= 0xec ^ 0x11) data.push(p);

  // Split into blocks, add correction bytes, and interleave.
  const nb = BLOCKS[v - 1], total = capacity(v), short = nb - total % nb, len = (total / nb | 0) - ECC[v - 1], div = divisor(ECC[v - 1]);
  const blocks = [];
  for (let i = 0, k = 0; i < nb; i++) { const d = data.slice(k, k += len + (i >= short)); blocks.push([d, remainder(d, div)]); }
  const out = [];
  for (const part of [0, 1]) for (let i = 0; i < (part ? ECC[v - 1] : len + 1); i++) for (const b of blocks) if (i < b[part].length) out.push(b[part][i]);

  const n = v * 4 + 17, m = Array.from({ length: n }, () => Array(n).fill(0)), fixed = m.map((r) => r.slice());
  const set = (x, y, on) => { if (x >= 0 && y >= 0 && x < n && y < n) { m[y][x] = +!!on; fixed[y][x] = 1; } };
  for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    const d = Math.max(Math.abs(dx), Math.abs(dy)); set(cx + dx, cy + dy, d !== 2 && d !== 4);
  }
  if (v > 1) {
    const na = (v / 7 | 0) + 2, step = v === 32 ? 26 : ((v * 4 + na * 2 + 1) / (na * 2 - 2) | 0) * 2, at = [6];
    for (let p = n - 7; at.length < na; p -= step) at.splice(1, 0, p);
    at.forEach((cx, i) => at.forEach((cy, j) => {
      if ((!i && !j) || (!i && j === na - 1) || (i === na - 1 && !j)) return;   // the finder corners
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }));
  }
  if (v >= 7) {
    let r = v; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
    const b = v << 12 | r;
    for (let i = 0; i < 18; i++) { const a = n - 11 + i % 3, c = i / 3 | 0; set(a, c, b >>> i & 1); set(c, a, b >>> i & 1); }
  }
  const format = (mask) => {       // level M is 00, so the data is the mask alone
    let r = mask; for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const b = (mask << 10 | r) ^ 0x5412, bit = (i) => b >>> i & 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i));
    set(8, n - 8, 1);
  };
  format(0);                       // reserves its place before the data goes in
  let i = 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let k = 0; k < n; k++) for (const x of [right, right - 1]) {
      const y = (right + 1) & 2 ? k : n - 1 - k;
      if (!fixed[y][x] && i < out.length * 8) { m[y][x] = out[i >>> 3] >>> (7 - (i & 7)) & 1; i++; }
    }
  }
  const flip = (mask) => { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fixed[y][x] && MASKS[mask](x, y) === 0) m[y][x] ^= 1; };
  let best = 0, low = Infinity;
  for (let k = 0; k < 8; k++) { flip(k); format(k); const s = penalty(m); if (s < low) { low = s; best = k; } flip(k); }
  flip(best); format(best);
  return m;
}
