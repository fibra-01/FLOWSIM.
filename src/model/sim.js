// 2D surface-water routing (simplified, illustrative). Not a validated hydraulic solver.
// Method: cell-based storage with rainfall excess (Horton-style infiltration on pervious cells),
// inlet capture on drain cells, and an explicit steepest-descent water-surface exchange with a
// fixed flux limit for stability. Intended for comparing scenarios, not for design sign-off.
import { W, H, N, CA, CELL, generate } from './terrain.js';
import { rainSeries, DT_MIN } from './rain.js';

export class Sim {
  constructor(P) {
    this.P = { ...P };
    this.base = generate(P.city);
    this.elev = this.base.elev.slice();
    if (P.basin) {
      // Detention basin: excavate a shallow 1.5 m pond upslope of the channel (storage scenario)
      for (let y = 10; y <= 18; y++) for (let x = 26; x <= 34; x++) if (Math.hypot(x - 30, y - 14) <= 4.5) this.elev[y * W + x] -= 1.5;
    }
    this.series = rainSeries(this.P);
    this.h = new Float32Array(N); this.maxH = new Float32Array(N); this.tMax = new Float32Array(N);
    this.k = 0; this.rain = 0; this.drained = 0; this.out = 0; this.hist = [];
    this.inletRate = 0.08 * (P.inletMult || 1) / CA; // m3/s-ish per cell, scaled to dt below
    this.effImp = new Float32Array(N);
    const perm = P.perm || 0;
    for (let i = 0; i < N; i++) this.effImp[i] = this.base.imp[i] * (1 - perm);
    this.WS = new Float32Array(N); this.dh = new Float32Array(N);
    this.frames = []; // optional snapshots for animation (depth grids)
  }
  get done() { return this.k >= this.series.length; }
  step() {
    if (this.done) return false;
    const r = this.series[this.k], dt = DT_MIN * 60, SUB = 3;
    const h = this.h, ei = this.effImp, inf = this.base.infil, el = this.elev, WS = this.WS, dh = this.dh;
    for (let s = 0; s < SUB; s++) {
      const rmm = r * (dt / SUB) / 3600; // mm this substep
      for (let i = 0; i < N; i++) {
        const add = (ei[i] * rmm + (1 - ei[i]) * Math.max(0, rmm - inf[i] * (dt / SUB) / 3600)) / 1000;
        h[i] += add; this.rain += add * CA;
      }
      for (const i of this.base.inl) { const d = Math.min(h[i], this.inletRate * dt / SUB); h[i] -= d; this.drained += d * CA; }
      for (let x = 0; x < W; x++) { const i = (H - 1) * W + x; this.out += h[i] * CA; h[i] = 0; } // domain outlet
      for (let i = 0; i < N; i++) WS[i] = el[i] + h[i];
      dh.fill(0);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = y * W + x, hi = h[i]; if (hi <= 0) continue; const w = WS[i];
        if (x > 0) this._pair(i, i - 1, w, hi, dh);
        if (x < W - 1) this._pair(i, i + 1, w, hi, dh);
        if (y > 0) this._pair(i, i - W, w, hi, dh);
        if (y < H - 1) this._pair(i, i + W, w, hi, dh);
      }
      for (let i = 0; i < N; i++) {
        h[i] = Math.max(0, h[i] + dh[i]);
        if (h[i] > this.maxH[i]) { this.maxH[i] = h[i]; this.tMax[i] = this.k * DT_MIN; }
      }
    }
    this.k++;
    let fl = 0, mx = 0; for (let i = 0; i < N; i++) { if (h[i] > 0.05) fl++; if (h[i] > mx) mx = h[i]; }
    this.hist.push({ t: this.k * DT_MIN, max: mx, area: fl * CA / 1e6, rainMmH: r, vol: this.volume() });
    return true;
  }
  _pair(i, j, w, hi, dh) {
    const df = w - this.WS[j];
    if (df > 0) { const q = Math.min(0.5 * df, 0.25 * hi); dh[i] -= q; dh[j] += q; }
  }
  volume() { let v = 0; for (let i = 0; i < N; i++) v += this.h[i]; return v * CA; } // m3 stored
}

export function runFull(P) { const s = new Sim(P); while (s.step()); return s; }

export function summarize(sim) {
  const b = sim.base; let maxD = 0, bldExp = 0, bldTot = 0, roadExp = 0, roadTot = 0, cellsFl = 0;
  const classes = [0, 0, 0, 0, 0];
  for (let i = 0; i < N; i++) {
    const d = sim.maxH[i]; if (d > maxD) maxD = d;
    if (d > 0.05) cellsFl++;
    if (b.bld[i]) { bldTot++; if (d > 0.15) bldExp++; }
    if (b.lc[i] === 4) { roadTot++; if (d > 0.15) roadExp++; }
    if (b.bld[i] || b.lc[i] === 4) { const c = d < 0.05 ? 0 : d < 0.15 ? 1 : d < 0.3 ? 2 : d < 0.6 ? 3 : 4; classes[c]++; }
  }
  const rs = sim.series;
  const total = rs.reduce((a, v) => a + v, 0) * DT_MIN / 60;
  return {
    maxD, area: cellsFl * CA / 1e6, bldExp, bldTot, roadExp, roadTot, drained: sim.drained, out: sim.out, rain: sim.rain,
    total, peakRain: Math.max(0, ...rs), classes,
    tpeak: sim.hist.length ? sim.hist.reduce((a, h, i, arr) => (h.max > arr[a].max ? i : a), 0) * DT_MIN : 0,
    massErr: sim.rain > 0 ? (sim.rain - sim.drained - sim.out - sim.volume()) / sim.rain : 0,
  };
}
