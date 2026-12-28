// FLOWSIM terrain core: synthetic demonstration DEM, land cover, derived terrain products.
// All grid data is ILLUSTRATIVE (synthetic). Nothing here is a measured survey.

export const W = 60, H = 40, N = W * H, CELL = 50, CA = CELL * CELL; // 50 m cells, 6.0 km2

export const CITIES = {
  nyabugogo: { name: 'Nyabugogo catchment, Kigali', seed: 7 },
  gikondo:   { name: 'Gikondo industrial zone, Kigali', seed: 19 },
  musanze:   { name: 'Musanze CBD', seed: 31 },
};

export const LC = {
  0: { n: 'Wetland / water', short: 'Water', c: '#3f5a4a', cn: 85, inf: 0,  imp: 0.00, rc: 0.10 },
  1: { n: 'Vegetation',      short: 'Veg',   c: '#536B45', cn: 70, inf: 30, imp: 0.10, rc: 0.20 },
  2: { n: 'Bare / soil',     short: 'Soil',  c: '#8A7A5A', cn: 80, inf: 12, imp: 0.03, rc: 0.35 },
  3: { n: 'Built-up',        short: 'Built', c: '#B9AC93', cn: 98, inf: 0,  imp: 0.85, rc: 0.85 },
  4: { n: 'Road',            short: 'Road',  c: '#4A4F47', cn: 98, inf: 0,  imp: 0.95, rc: 0.90 },
};

// Hash-based deterministic noise
export function hash(x, y, s) {
  let n = Math.imul(x + 1013 * s, 374761393) ^ Math.imul(y + 7919 * s, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

const cache = {};
// Generate the base terrain for a city. Deterministic for a given seed.
export function generate(city) {
  if (cache[city]) return cache[city];
  const s = CITIES[city].seed;
  const elev = new Float32Array(N), lc = new Uint8Array(N), imp = new Float32Array(N),
        bld = new Uint8Array(N), infil = new Float32Array(N), cn = new Float32Array(N);
  const inl = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    let e = 1500 - 0.55 * y + 28 * Math.sin(x * 0.17 + s) * Math.cos(y * 0.21) + 10 * Math.sin(x * 0.45 + y * 0.3 + s);
    e -= 7 * Math.exp(-((x - 30) ** 2 + (y - 14) ** 2) / 70); // shallow basin upslope
    e -= 9 * Math.exp(-((y - 31) ** 2) / 10);                 // river channel
    elev[i] = e;
    const cx = (x - 30) / 20, cy = (y - 16) / 11, inCity = cx * cx + cy * cy < 1;
    let t;
    if (y >= 29 && y <= 33) t = 0;
    else if (inCity) { if (x % 8 === 0 || y % 6 === 0) t = 4; else t = hash(x, y, s) > 0.28 ? 3 : 1; }
    else t = hash(x, y, s) > 0.35 ? 1 : 2;
    lc[i] = t; imp[i] = LC[t].imp; bld[i] = t === 3 ? 1 : 0; infil[i] = LC[t].inf; cn[i] = LC[t].cn;
  }
  for (let y = 0; y < 29; y++) for (let x = 0; x < W; x++) if (x % 8 === 0 && y % 6 === 0 && lc[y * W + x] === 4) inl.push(y * W + x);
  const base = { city, elev, lc, imp, bld, infil, cn, inl, river: [] };
  for (let y = 29; y <= 33; y++) for (let x = 0; x < W; x++) base.river.push(y * W + x);
  base.derived = derive(base);
  return (cache[city] = base);
}

// Neighbour offsets (D8)
const D8 = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const D8D = [1, Math.SQRT2, 1, Math.SQRT2, 1, Math.SQRT2, 1, Math.SQRT2];

// Derived terrain products: slope, aspect, D8 flow direction, flow accumulation, sinks, longest path
export function derive(b) {
  const { elev } = b;
  const slope = new Float32Array(N), aspect = new Float32Array(N), fdir = new Int8Array(N).fill(-1);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const xl = Math.max(0, x - 1), xr = Math.min(W - 1, x + 1), yu = Math.max(0, y - 1), yd = Math.min(H - 1, y + 1);
    const dzdx = (elev[y * W + xr] - elev[y * W + xl]) / ((xr - xl) * CELL);
    const dzdy = (elev[yd * W + x] - elev[yu * W + x]) / ((yd - yu) * CELL);
    slope[i] = Math.atan(Math.hypot(dzdx, dzdy)) * 180 / Math.PI;
    let a = Math.atan2(-dzdy, dzdx) * 180 / Math.PI; a = (90 - a + 360) % 360;
    aspect[i] = slope[i] < 0.01 ? -1 : a;
    // steepest descent
    let best = 0, bj = -1;
    for (let k = 0; k < 8; k++) {
      const nx = x + D8[k][0], ny = y + D8[k][1];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const sl = (elev[i] - elev[ny * W + nx]) / (D8D[k] * CELL);
      if (sl > best) { best = sl; bj = k; }
    }
    if (bj >= 0) fdir[i] = bj;
  }
  // flow accumulation: process high to low
  const order = Array.from({ length: N }, (_, i) => i).sort((p, q) => elev[q] - elev[p]);
  const acc = new Float32Array(N).fill(1);
  for (const i of order) {
    const k = fdir[i]; if (k < 0) continue;
    const x = i % W, y = (i / W) | 0;
    const j = (y + D8[k][1]) * W + (x + D8[k][0]);
    acc[j] += acc[i];
  }
  // sinks: interior cells with no downhill neighbour (closed depressions)
  const sink = new Uint8Array(N);
  for (let i = 0; i < N; i++) { const x = i % W, y = (i / W) | 0; if (fdir[i] < 0 && x > 0 && y > 0 && x < W - 1 && y < H - 1) sink[i] = 1; }
  // outlet cells: flow leaves the domain
  const outlet = new Uint8Array(N);
  for (let i = 0; i < N; i++) { const x = i % W, y = (i / W) | 0; if (fdir[i] >= 0) { const k = fdir[i]; const nx = x + D8[k][0], ny = y + D8[k][1]; if (nx < 0 || ny < 0 || nx >= W || ny >= H) outlet[i] = 1; } }
  // longest downstream flow path length (m) from each cell, computed via memoised recursion
  const pathLen = new Float32Array(N).fill(-1);
  const flowLen = (i) => {
    if (pathLen[i] >= 0) return pathLen[i];
    const k = fdir[i]; if (k < 0) return (pathLen[i] = 0);
    const x = i % W, y = (i / W) | 0, nx = x + D8[k][0], ny = y + D8[k][1];
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) return (pathLen[i] = D8D[k] * CELL);
    return (pathLen[i] = D8D[k] * CELL + flowLen(ny * W + nx));
  };
  for (const i of order.slice().reverse()) flowLen(i);
  let maxAcc = 0; for (let i = 0; i < N; i++) if (acc[i] > maxAcc) maxAcc = acc[i];
  let minE = Infinity, maxE = -Infinity; for (let i = 0; i < N; i++) { minE = Math.min(minE, elev[i]); maxE = Math.max(maxE, elev[i]); }
  return { slope, aspect, fdir, acc, sink, outlet, pathLen, maxAcc, minE, maxE, order };
}

// Upstream contributing set for a cell (catchment analysis)
export function upstreamOf(b, cell) {
  const fdir = b.derived.fdir, set = new Uint8Array(N), q = [cell]; set[cell] = 1;
  const inbound = inboundIndex(b);
  while (q.length) {
    const i = q.pop();
    for (const j of inbound[i]) if (!set[j]) { set[j] = 1; q.push(j); }
  }
  return set;
}
const inboundCache = {};
function inboundIndex(b) {
  if (inboundCache[b.city]) return inboundCache[b.city];
  const fdir = b.derived.fdir, inb = Array.from({ length: N }, () => []);
  for (let i = 0; i < N; i++) { const k = fdir[i]; if (k < 0) continue; const x = i % W, y = (i / W) | 0; const nx = x + D8[k][0], ny = y + D8[k][1]; if (nx >= 0 && ny >= 0 && nx < W && ny < H) inb[ny * W + nx].push(i); }
  return (inboundCache[b.city] = inb);
}

// Area-weighted mean of a per-cell array
export function mean(arr) { let s = 0; for (let i = 0; i < N; i++) s += arr[i]; return s / N; }

// Contour line segments for an interval (simple cell-edge crossing)
export function contourEdges(elev, interval) {
  const segs = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, v = Math.floor(elev[i] / interval);
    if (x < W - 1 && Math.floor(elev[i + 1] / interval) !== v) segs.push([x + 1, y, x + 1, y + 1]);
    if (y < H - 1 && Math.floor(elev[i + W] / interval) !== v) segs.push([x, y + 1, x + 1, y + 1]);
  }
  return segs;
}

export const RISK_CLASSES = [
  { n: 'None', range: '< 0.05 m', c: '#2A3129' },
  { n: 'Low', range: '0.05–0.15 m', c: '#B7C98B' },
  { n: 'Moderate', range: '0.15–0.30 m', c: '#536B45' },
  { n: 'High', range: '0.30–0.60 m', c: '#C66A45' },
  { n: 'Extreme', range: '> 0.60 m', c: '#7A3320' },
];
export function depthClass(d) { return d < 0.05 ? 0 : d < 0.15 ? 1 : d < 0.3 ? 2 : d < 0.6 ? 3 : 4; }
