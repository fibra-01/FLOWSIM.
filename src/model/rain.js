// Rainfall: design storms, historical/imported series, IDF curves, validation.
// Time step is fixed at 5 min. Peak intensity is ALWAYS the maximum of the series that is routed,
// so the peak, duration and total depth shown across the app are derived from one series.

export const DT_MIN = 5;

export const SHAPES = {
  design:     { n: 'Design storm (Chicago-type, illustrative)', kind: 'design' },
  convective: { n: 'Convective burst (short, intense)', kind: 'convective' },
  historical: { n: 'Historical sample shape (synthetic)', kind: 'historical' },
  custom:     { n: 'Imported series (CSV)', kind: 'custom' },
};

// Shape profile in [0,1] at n bins (sampled at bin centres), normalised so its maximum is 1.
export function profile(shape, n) {
  const f = [];
  for (let k = 0; k < n; k++) {
    const t = (k + 0.5) / n;
    let v;
    if (shape === 'design') { const r = 0.35; v = t < r ? Math.pow(t / r, 1.5) : Math.pow((1 - t) / (1 - r), 1.2); }
    else if (shape === 'convective') { v = (t > 0.45 && t < 0.6) ? 1 : 0.12; }
    else { const pat = [0.1, 0.2, 0.45, 0.9, 1, 0.6, 0.3, 0.15, 0.1, 0.05]; const p = t * (pat.length - 1), a = Math.floor(p), b = Math.min(pat.length - 1, a + 1); v = pat[a] + (pat[b] - pat[a]) * (p - a); }
    f.push(v);
  }
  const m = Math.max(...f);
  return f.map(v => v / m);
}

// Build an intensity series (mm/h) from parameters.
// P.peak = peak intensity (mm/h) EXACTLY, P.durH = storm duration (h), P.climate = % intensity change.
export function rainSeries(P) {
  if (P.shape === 'custom' && P.custom && P.custom.length) {
    return P.custom.map(v => v * (1 + (P.climate || 0) / 100));
  }
  const n = Math.max(1, Math.round(P.durH * 60 / DT_MIN));
  const f = profile(P.shape, n);
  return f.map(v => P.peak * v * (1 + (P.climate || 0) / 100));
}

export const seriesStats = (s, dtMin = DT_MIN) => {
  const peak = Math.max(0, ...s);
  const depth = s.reduce((a, v) => a + v, 0) * dtMin / 60; // mm
  const dur = s.length * dtMin / 60;                        // h
  const peakIdx = s.indexOf(peak);
  return { peak, depth, dur, peakTimeMin: peakIdx * dtMin + dtMin / 2, n: s.length };
};

// Illustrative IDF: i = a * T^b / (d + c)^e   (mm/h, d in minutes, T in years).
// Coefficients are PLACEHOLDERS for a generic tropical-highland city; replace with local IDF data.
export const IDF = { a: 1100, b: 0.2, c: 12, e: 0.8, label: 'Illustrative IDF (placeholder coefficients, not a local fit)' };
export function idfIntensity(T, dMin) { return IDF.a * Math.pow(T, IDF.b) / Math.pow(dMin + IDF.c, IDF.e); }
export const IDF_T = [2, 5, 10, 25, 50, 100];
export const IDF_D = [5, 10, 15, 30, 60, 120, 240];

// Parse uploaded CSV: expects two columns (minutes or time step, mm/h). Returns {series, errors, warnings}
export function parseRainCSV(text) {
  const errors = [], warnings = [], vals = [];
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (!lines.length) return { series: [], errors: ['File is empty.'], warnings };
  let start = 0;
  if (/[a-z]/i.test(lines[0])) start = 1; // header
  for (let k = start; k < lines.length; k++) {
    const parts = lines[k].split(/[,;\t]/).map(p => p.trim());
    const v = parseFloat(parts[parts.length - 1]);
    if (!Number.isFinite(v)) { errors.push(`Line ${k + 1}: intensity "${parts[parts.length - 1]}" is not a number.`); continue; }
    if (v < 0) errors.push(`Line ${k + 1}: negative intensity (${v}) is not physical.`);
    if (v > 500) warnings.push(`Line ${k + 1}: ${v} mm/h exceeds the typical maximum for rain gauges; check units.`);
    vals.push(v);
  }
  if (vals.length < 3) errors.push('At least 3 time steps are required.');
  if (vals.length > 2000) warnings.push('Series longer than 2000 steps was truncated.');
  if (vals.length > 2000) vals.length = 2000;
  if (vals.every(v => v === 0)) warnings.push('Series is entirely zero: no rainfall to route.');
  if (vals.length && !errors.length) warnings.push(`Assumed a fixed ${DT_MIN}-min step. Resample upstream if your gauge uses another interval.`);
  return { series: errors.length ? [] : vals, errors, warnings };
}

// Validate a scenario's rainfall inputs; returns array of {level, msg}
export function validateRain(P) {
  const out = [];
  if (P.peak < 0 || P.peak > 300) out.push({ level: 'error', msg: 'Peak intensity must be 0–300 mm/h.' });
  if (P.peak > 150) out.push({ level: 'warn', msg: `Peak ${P.peak} mm/h is at the extreme end of observed sub-hourly rainfall.` });
  if (P.durH < 0.5 || P.durH > 12) out.push({ level: 'error', msg: 'Storm duration must be 0.5–12 h.' });
  if (P.shape === 'custom' && (!P.custom || !P.custom.length)) out.push({ level: 'error', msg: 'No imported series loaded: upload a CSV in the Data Center.' });
  return out;
}
