// Canvas and SVG drawing helpers. Palette only: graphite, moss, lime, clay, sand, off-white.
import { W, H, N, LC } from '../model/terrain.js';

export const PAL = { graphite: '#171C19', moss: '#536B45', lime: '#B7C98B', clay: '#C66A45', sand: '#E9E2D3', off: '#F6F4EE', ink: '#202821', dark: '#7A3320' };

const hex = h => [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16));
const lerp = (a, b, t) => a + (b - a) * t;
function ramp(stops, v) {
  if (v <= stops[0][0]) return stops[0][1];
  for (let k = 1; k < stops.length; k++) {
    if (v <= stops[k][0]) {
      const [v0, c0] = stops[k - 1], [v1, c1] = stops[k];
      const t = (v - v0) / (v1 - v0);
      return c0.map((c, i) => Math.round(lerp(c, c1[i], t)));
    }
  }
  return stops[stops.length - 1][1];
}
const DEPTH_RAMP = [
  [0, hex('#E9E2D3')],
  [0.05, hex('#D6DDB9')],
  [0.15, hex('#B7C98B')],
  [0.30, hex('#536B45')],
  [0.60, hex('#C66A45')],
  [1.2, hex('#7A3320')],
];
export const depthRGB = d => ramp(DEPTH_RAMP, d);
export const depthCSS = d => { const c = depthRGB(d); return `rgb(${c[0]},${c[1]},${c[2]})`; };

const TERRAIN_STOPS = [[0, hex('#4A4F47')], [0.5, hex('#8A7A5A')], [1, hex('#E9E2D3')]];

// Draw a terrain base: hillshade from elevation, lime tint for vegetation, sand for built-up.
export function terrainImage(base, cell = 12) {
  const c = document.createElement('canvas'); c.width = W * cell; c.height = H * cell;
  const g = c.getContext('2d'); const img = g.createImageData(W * cell, H * cell); const d = img.data;
  const e = base.elev; let mn = Infinity, mx = -Infinity; for (let i = 0; i < N; i++) { mn = Math.min(mn, e[i]); mx = Math.max(mx, e[i]); }
  for (let py = 0; py < H * cell; py++) for (let px = 0; px < W * cell; px++) {
    const x = Math.floor(px / cell), y = Math.floor(py / cell), i = y * W + x;
    const xl = Math.max(0, x - 1), xr = Math.min(W - 1, x + 1), yu = Math.max(0, y - 1), yd = Math.min(H - 1, y + 1);
    const dx = e[y * W + xr] - e[y * W + xl], dy = e[yd * W + x] - e[yu * W + x];
    const nz = 1 / Math.hypot(dx * 2, dy * 2, 1);
    const shade = Math.max(0, (-dx * 0.7 - dy * 0.7) * nz * 2.2 + 0.8);
    const t = (e[i] - mn) / (mx - mn);
    let col = ramp(TERRAIN_STOPS, t);
    const lcv = base.lc[i];
    if (lcv === 1) col = [lerp(col[0], 0x53, 0.45), lerp(col[1], 0x6B, 0.45), lerp(col[2], 0x45, 0.45)].map(Math.round);
    if (lcv === 0) col = hex('#3F5A4A');
    if (lcv === 3) col = [lerp(col[0], 0xB9, 0.5), lerp(col[1], 0xAC, 0.5), lerp(col[2], 0x93, 0.5)].map(Math.round);
    if (lcv === 4) col = hex('#4A4F47');
    const k = (py * W * cell + px) * 4;
    d[k] = Math.min(255, col[0] * shade); d[k + 1] = Math.min(255, col[1] * shade); d[k + 2] = Math.min(255, col[2] * shade); d[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

// Draw the water depth overlay (alpha-blended over terrain image) on a canvas context.
export function drawDepth(g, depth, cell, { minD = 0.02, alpha = 0.92 } = {}) {
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const d = depth[y * W + x]; if (d < minD) continue;
    const c = depthRGB(d);
    g.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;
    g.fillRect(x * cell, y * cell, cell, cell);
  }
}

// Heatmap on a canvas (static grid) with an optional overlay for buildings / roads.
export function drawBase(cv, base, cell) {
  cv.width = W * cell; cv.height = H * cell;
  const g = cv.getContext('2d');
  g.drawImage(terrainImage(base, cell), 0, 0, cv.width, cv.height);
  for (let i = 0; i < N; i++) {
    if (base.bld[i]) { const x = i % W, y = (i / W) | 0; g.fillStyle = 'rgba(23,28,25,0.35)'; g.fillRect(x * cell + cell * 0.2, y * cell + cell * 0.2, cell * 0.6, cell * 0.6); }
  }
  return g;
}

// Sparkline-style SVG line chart. Returns SVG string.
export function lineChart({ w = 620, h = 200, series, xLabel = '', yLabel = '', yMax, xMax, marks = [] }) {
  const pad = { l: 46, r: 14, t: 12, b: 30 };
  const xm = xMax || Math.max(...series.flatMap(s => s.pts.map(p => p[0])), 1);
  const ym = yMax || Math.max(...series.flatMap(s => s.pts.map(p => p[1])), 1e-6) * 1.08;
  const X = v => pad.l + (v / xm) * (w - pad.l - pad.r), Y = v => h - pad.b - (v / ym) * (h - pad.t - pad.b);
  let s = `<svg viewBox="0 0 ${w} ${h}" width="100%" style="font-family:Inter,sans-serif">`;
  for (let k = 0; k <= 4; k++) {
    const v = (ym * k) / 4, y = Y(v);
    s += `<line x1="${pad.l}" x2="${w - pad.r}" y1="${y}" y2="${y}" stroke="currentColor" stroke-opacity=".12"/>`;
    s += `<text x="${pad.l - 6}" y="${y + 4}" font-size="10" text-anchor="end" fill="currentColor" fill-opacity=".6">${v >= 10 ? v.toFixed(0) : v.toFixed(2)}</text>`;
  }
  for (let k = 0; k <= 5; k++) {
    const v = (xm * k) / 5, x = X(v);
    s += `<text x="${x}" y="${h - 10}" font-size="10" text-anchor="middle" fill="currentColor" fill-opacity=".6">${v.toFixed(0)}</text>`;
  }
  s += `<text x="${w / 2}" y="${h - 0}" font-size="10" text-anchor="middle" fill="currentColor" fill-opacity=".7">${xLabel}</text>`;
  s += `<text x="10" y="${pad.t + 4}" font-size="10" fill="currentColor" fill-opacity=".7">${yLabel}</text>`;
  for (const se of series) {
    const d = se.pts.map((p, k) => `${k ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('');
    if (se.area) s += `<path d="${d}L${X(xm)},${Y(0)}L${X(0)},${Y(0)}Z" fill="${se.color}" fill-opacity=".18"/>`;
    s += `<path d="${d}" fill="none" stroke="${se.color}" stroke-width="${se.width || 2}" ${se.dash ? 'stroke-dasharray="5 4"' : ''}/>`;
  }
  for (const m of marks) s += `<line x1="${X(m.x)}" x2="${X(m.x)}" y1="${pad.t}" y2="${h - pad.b}" stroke="${m.color || PAL.clay}" stroke-dasharray="3 3"/><text x="${X(m.x) + 4}" y="${pad.t + 10}" font-size="10" fill="${m.color || PAL.clay}">${m.label}</text>`;
  s += `</svg>`;
  return s;
}

// Bar chart SVG
export function barChart({ w = 620, h = 220, labels, values, color = PAL.moss, unit = '', highlight = -1 }) {
  const pad = { l: 44, r: 10, t: 12, b: 48 };
  const m = Math.max(...values, 1e-9) * 1.12;
  const bw = (w - pad.l - pad.r) / values.length;
  let s = `<svg viewBox="0 0 ${w} ${h}" width="100%" style="font-family:Inter,sans-serif">`;
  for (let k = 0; k <= 4; k++) { const v = (m * k) / 4, y = h - pad.b - ((h - pad.t - pad.b) * k) / 4; s += `<line x1="${pad.l}" x2="${w - pad.r}" y1="${y}" y2="${y}" stroke="currentColor" stroke-opacity=".12"/><text x="${pad.l - 6}" y="${y + 4}" font-size="10" text-anchor="end" fill="currentColor" fill-opacity=".6">${v.toFixed(v < 10 ? 2 : 0)}</text>`; }
  values.forEach((v, k) => {
    const bh = ((h - pad.t - pad.b) * v) / m, x = pad.l + k * bw + bw * 0.18, y = h - pad.b - bh;
    s += `<rect x="${x}" y="${y}" width="${bw * 0.64}" height="${bh}" rx="3" fill="${k === highlight ? PAL.clay : color}"/>`;
    s += `<text x="${x + bw * 0.32}" y="${y - 4}" font-size="10" text-anchor="middle" fill="currentColor">${v.toFixed(v < 10 ? 2 : 0)}${unit}</text>`;
    s += `<text x="${x + bw * 0.32}" y="${h - pad.b + 14}" font-size="10" text-anchor="middle" fill="currentColor" fill-opacity=".75">${labels[k]}</text>`;
  });
  return s + `</svg>`;
}

export function legendHTML(items) {
  return `<div class="legend">${items.map(([c, t]) => `<span><i style="background:${c}"></i>${t}</span>`).join('')}</div>`;
}

export const LC_LIST = [0, 1, 2, 3, 4].map(k => ({ k, ...LC[k] }));
