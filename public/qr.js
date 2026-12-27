// A small QR code maker, so the display address never leaves the browser.
// Bytes only, error correction L, versions 1 to 6: up to 134 characters.
const VERSIONS = [[19, 7, 1], [34, 10, 1], [55, 15, 1], [80, 20, 1], [108, 26, 1], [68, 18, 2]]; // data and check bytes per block, blocks

const EXP = [];
const LOG = [];
for (let i = 0, x = 1; i < 255; i++, x = (x << 1) ^ (x > 127 ? 0x11d : 0)) [EXP[i], LOG[x]] = [x, i];
const mul = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

function checkBytes(data, count) {
  let poly = [1];
  for (let i = 0; i < count; i++) poly = [...poly, 0].map((c, j) => c ^ mul(poly[j - 1] ?? 0, EXP[i]));
  const rest = [...data, ...Array(count).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const lead = rest[i];
    poly.forEach((c, j) => (rest[i + j] ^= mul(c, lead)));
  }
  return rest.slice(data.length);
}

const MASKS = [
  (x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3,
  (x, y) => ((x / 3 | 0) + (y / 2 | 0)) % 2, (x, y) => ((x * y) % 2) + ((x * y) % 3),
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2,
];

/** How hard a pattern is to read, by the four rules of the standard. */
function penalty(grid) {
  const size = grid.length;
  let score = 0;
  let dark = 0;
  for (const lines of [grid, grid.map((_, x) => grid.map((row) => row[x]))])
    for (const line of lines) {
      const text = line.map(Number).join("");
      for (const run of text.match(/0{5,}|1{5,}/g) || []) score += run.length - 2;
      for (let i = 0; i + 11 <= size; i++) if (["10111010000", "00001011101"].includes(text.slice(i, i + 11))) score += 40;
    }
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      dark += grid[y][x];
      if (x && y && grid[y][x] === grid[y - 1][x] && grid[y][x] === grid[y][x - 1] && grid[y][x] === grid[y - 1][x - 1]) score += 3;
    }
  return score + Math.floor(Math.abs((dark * 20) / size ** 2 - 10)) * 10;
}

/** Rows of 0 and 1, or null when the text is too long. */
export function qr(text) {
  const bytes = new TextEncoder().encode(text);
  const version = VERSIONS.findIndex(([data, , blocks]) => bytes.length + 2 <= data * blocks) + 1;
  if (!version) return null;
  const [perBlock, checks, blocks] = VERSIONS[version - 1];
  const size = 17 + version * 4;

  // Mode, length and text, shifted by half a byte, then filler.
  const half = [4, bytes.length >> 4, bytes.length & 15, ...[...bytes].flatMap((b) => [b >> 4, b & 15]), 0];
  const data = [];
  for (let i = 0; i < half.length; i += 2) data.push((half[i] << 4) | half[i + 1]);
  for (let i = 0; data.length < perBlock * blocks; i++) data.push(i % 2 ? 17 : 236);
  const parts = Array.from({ length: blocks }, (_, i) => data.slice(i * perBlock, (i + 1) * perBlock));
  const extra = parts.map((part) => checkBytes(part, checks));
  const stream = [parts, extra].flatMap((set) => set[0].flatMap((_, i) => set.map((part) => part[i])));

  const grid = Array.from({ length: size }, () => Array(size).fill(0));
  const fixed = grid.map((row) => [...row]);
  const put = (x, y, on) => {
    if (x >= 0 && y >= 0 && x < size && y < size) [grid[y][x], fixed[y][x]] = [on ? 1 : 0, 1];
  };
  for (let i = 0; i < size; i++) put(6, i, i % 2 === 0), put(i, 6, i % 2 === 0);
  const square = (cx, cy, radius, light) => {
    for (let dy = -radius; dy <= radius; dy++)
      for (let dx = -radius; dx <= radius; dx++) put(cx + dx, cy + dy, !light.includes(Math.max(Math.abs(dx), Math.abs(dy))));
  };
  for (const [x, y] of [[3, 3], [size - 4, 3], [3, size - 4]]) square(x, y, 4, [2, 4]);
  if (version > 1) square(size - 7, size - 7, 2, [1]);
  const format = (target, mask) => {
    let rest = (8 | mask) << 10;
    for (let i = 14; i > 9; i--) if (rest >> i) rest ^= 0x537 << (i - 10);
    const bits = (((8 | mask) << 10) | rest) ^ 0x5412;
    for (let i = 0; i < 15; i++) {
      const on = (bits >> i) & 1;
      target(8, i < 6 ? i : i < 8 ? i + 1 : size - 15 + i, on);
      target(i < 8 ? size - 1 - i : i === 8 ? 7 : 14 - i, 8, on);
    }
    target(8, size - 8, 1);
  };
  format(put, 0); // only keeps the place, the real mask comes below

  let bit = 0;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right = 5;
    for (let i = 0; i < size; i++)
      for (const x of [right, right - 1]) {
        const y = ((right + 1) & 2) === 0 ? size - 1 - i : i;
        if (!fixed[y][x]) grid[y][x] = ((stream[bit >> 3] ?? 0) >> (7 - (bit++ & 7))) & 1;
      }
  }
  const candidates = MASKS.map((mask, n) => {
    const out = grid.map((row, y) => row.map((v, x) => (fixed[y][x] ? v : v ^ (mask(x, y) === 0 ? 1 : 0))));
    format((x, y, on) => (out[y][x] = on), n);
    return out;
  });
  return candidates.map((g) => [penalty(g), g]).reduce((a, b) => (b[0] < a[0] ? b : a))[1];
}

/** The same as an SVG, always dark on white with the free edge that cameras need. */
export function qrSvg(text) {
  const grid = qr(text);
  if (!grid) return null;
  const size = grid.length + 8;
  const path = grid.flatMap((row, y) => row.map((on, x) => (on ? `M${x + 4} ${y + 4}h1v1h-1z` : ""))).join("");
  return `<svg viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path fill="#000" d="${path}"/></svg>`;
}
