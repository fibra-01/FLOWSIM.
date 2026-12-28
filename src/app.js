// FLOWSIM app shell: routing, shared run state, and section views.
import { W, H, N, CA, CELL, CITIES, LC, generate, RISK_CLASSES, depthClass, mean } from './model/terrain.js';
import { SHAPES, rainSeries, seriesStats, idfIntensity, IDF, IDF_T, IDF_D, parseRainCSV, validateRain, profile, DT_MIN } from './model/rain.js';
import { Sim, runFull, summarize } from './model/sim.js';
import { drawBase, drawDepth, depthCSS, lineChart, barChart, legendHTML, terrainImage, PAL } from './ui/draw.js';

const $ = id => document.getElementById(id);
const f2 = v => (Number.isFinite(v) ? v.toFixed(2) : '–');
const f1 = v => (Number.isFinite(v) ? v.toFixed(1) : '–');
const pct = v => (100 * v).toFixed(1) + '%';

/* ---------- shared state ---------- */
const DEFAULT = { city: 'nyabugogo', shape: 'design', peak: 80, durH: 4, climate: 0, inletMult: 1, perm: 0, basin: false, custom: null };
const S = { P: { ...DEFAULT }, run: null, scen: [], csv: null, csvReport: null, view: 'overview', frames: null, ai: null, workspaceTab: 'map' };

function execute(P, label) {
  const frames = [];
  const sim = new Sim(P);
  while (sim.step()) if (sim.k % 3 === 0) frames.push(Float32Array.from(sim.h));
  const sum = summarize(sim);
  const run = { P: { ...P }, sim, sum, label: label || defaultLabel(P), frames };
  S.run = run;
  return run;
}
function defaultLabel(P) {
  const sh = { design: 'Design storm', convective: 'Convective burst', historical: 'Historical sample', custom: 'Imported series' }[P.shape] || 'Custom';
  return `${sh} · ${P.peak} mm/h · ${P.durH} h`;
}
const cityName = c => CITIES[c].name;

/* ---------- nav ---------- */
const NAV = [
  ['overview', 'Overview', 'Overview'], ['explorer', 'City Explorer', 'Explorer'], ['rain', 'Rainfall Lab', 'Rain'],
  ['drain', 'Drainage Lab', 'Drain'], ['sim', 'Flood Simulator', 'Flood'], ['risk', 'Risk Intelligence', 'Risk'],
  ['env', 'Environmental Analysis', 'Env'], ['eng', 'Engineering Workspace', 'Work'], ['mit', 'Mitigation Planner', 'Mitig'],
  ['compare', 'Scenario Comparison', 'Compare'], ['ai', 'AI Engineering Assistant', 'Assist'], ['reports', 'Reports', 'Rep'],
  ['projects', 'Projects', 'Proj'], ['data', 'Data Center', 'Data'], ['settings', 'Settings', 'Set'],
];
const TITLES = Object.fromEntries(NAV.map(([k, t]) => [k, t]));

function buildNav() {
  $('nav').innerHTML = NAV.map(([k, t], i) => `<a data-v="${k}"><span class="ix">${String(i + 1).padStart(2, '0')}</span>${t}</a>`).join('');
  $('nav').querySelectorAll('a').forEach(a => a.onclick = () => go(a.dataset.v));
}
function go(v) { location.hash = v; }
function currentView() { return (location.hash || '#overview').slice(1) || 'overview'; }
window.addEventListener('hashchange', () => render());

function ensureRun() { if (!S.run) execute(S.P); }

function render() {
  const v = TITLES[currentView()] ? currentView() : 'overview';
  S.view = v;
  ensureRun();
  document.querySelectorAll('.nav a').forEach(a => a.classList.toggle('on', a.dataset.v === v));
  $('crumb').textContent = v === 'eng' || v === 'explorer' ? 'FLOWSIM · ' + (v === 'eng' ? 'Engineering Workspace' : 'Explorer') : 'FLOWSIM · Analysis';
  $('ttl').textContent = TITLES[v];
  $('status').innerHTML = `<span class="dot"></span>${S.run.label} · max depth ${f2(S.run.sum.maxD)} m`;
  const main = $('view');
  main.className = 'wrap';
  const body = VIEWS[v]();
  main.innerHTML = body.html;
  main.dataset.theme = body.dark ? 'dark' : 'light';
  document.body.style.background = body.dark ? PAL.graphite : PAL.offwhite;
  $('topbar').style.background = body.dark ? PAL.graphite : PAL.offwhite;
  $('topbar').style.color = body.dark ? PAL.off : PAL.ink;
  $('ttl').style.color = body.dark ? PAL.off : PAL.ink;
  if (body.after) body.after();
}

/* ---------- common ---------- */
function kpi(label, value, unit, note, cls = '') {
  return `<div class="card kpi ${cls}"><div class="l">${label}</div><div class="v">${value}<small>${unit}</small></div><div class="n">${note}</div></div>`;
}
function scenarioInputs(id = '') {
  const P = S.P;
  const rng = (k, label, min, max, step, unit) => `<div class="field"><div class="h"><span>${label}</span><b id="v_${k}">${P[k]}${unit}</b></div><input type="range" data-k="${k}" data-unit="${unit}" min="${min}" max="${max}" step="${step}" value="${P[k]}"></div>`;
  return `
    <div class="field"><div class="h"><span>Study area</span></div><select data-k="city">${Object.keys(CITIES).map(c => `<option value="${c}" ${P.city === c ? 'selected' : ''}>${cityName(c)}</option>`).join('')}</select></div>
    <div class="field"><div class="h"><span>Rainfall shape</span></div><select data-k="shape">${Object.entries(SHAPES).filter(([k]) => k !== 'custom' || S.csv).map(([k, s]) => `<option value="${k}" ${P.shape === k ? 'selected' : ''}>${s.n}</option>`).join('')}</select></div>
    ${rng('peak', 'Peak intensity', 10, 150, 1, ' mm/h')}
    ${rng('durH', 'Storm duration', 1, 8, 0.5, ' h')}
    ${rng('climate', 'Climate intensity change', -10, 30, 1, '%')}
    ${rng('inletMult', 'Drain inlet capacity', 0.5, 3, 0.1, '×')}
    ${rng('perm', 'Impervious reduction (retrofit)', 0, 50, 1, '%')}
    <label class="chk"><input type="checkbox" data-k="basin" ${P.basin ? 'checked' : ''}> Add detention pond upslope</label>`;
}
function bindInputs(root, onChange) {
  root.querySelectorAll('[data-k]').forEach(el => {
    const k = el.dataset.k, ev = el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input';
    el.addEventListener(ev, () => {
      let val = el.type === 'checkbox' ? el.checked : el.tagName === 'SELECT' ? el.value : parseFloat(el.value);
      if (k === 'shape' && val === 'custom' && !S.csv) return;
      S.P = { ...S.P, [k]: val };
      if (k === 'city') S.P.custom = null;
      const vv = document.getElementById('v_' + k); if (vv) vv.textContent = el.value + (el.dataset.unit || '');
      onChange && onChange(k, ev);
    });
  });
}
const msgs = P => validateRain(P).map(m => `<div class="msg ${m.level}">${m.msg}</div>`).join('');

/* ---------- Overview ---------- */
const VIEWS = {};
VIEWS.overview = () => {
  const s = S.run.sum, P = S.run.P;
  const cityArea = (W * H * CA / 1e6).toFixed(1);
  return {
    html: `
    <div class="grid" style="grid-template-columns:minmax(0,1.6fr) minmax(0,1fr)">
      <div class="hero">
        <div class="eyebrow">Urban flood and drainage platform</div>
        <h2>${cityName(P.city)}</h2>
        <p>FLOWSIM routes design rainfall over a ${cityArea} km² model domain, tracks where water collects, and tests drainage and retention options against a baseline. The terrain, rainfall and drain data in this build are synthetic placeholders: use it to compare scenarios, not to make design decisions.</p>
        <div style="margin-top:18px;display:flex;gap:10px;flex-wrap:wrap">
          <button class="btn" data-go="explorer">Open City Explorer</button>
          <button class="btn ghost" style="color:#F6F4EE;border-color:#3A443C" data-go="eng">Engineering Workspace</button>
        </div>
      </div>
      <div class="card" style="display:flex;flex-direction:column;justify-content:space-between">
        <div><h3>Current run</h3><div class="sub">${S.run.label}</div></div>
        <div class="grid g2" style="gap:10px">
          ${kpi('Max depth', f2(s.maxD), 'm', 'Anywhere in domain', s.maxD > 0.3 ? 'warn' : '')}
          ${kpi('Flooded area', f2(s.area), 'km²', 'Depth > 0.05 m')}
          ${kpi('Rain depth', f1(s.total), 'mm', 'Storm total')}
          ${kpi('Buildings > 0.15 m', `${s.bldExp}`, `/ ${s.bldTot}`, 'Exposed built-up cells')}
        </div>
      </div>
    </div>
    <div class="grid g3" style="margin-top:16px">
      ${[['explorer', 'City Explorer', 'Terrain, animated rainfall and a flood preview for the current run.'],
        ['rain', 'Rainfall Lab', 'Shape a storm, import a gauge series, compare against intensity-duration-frequency values.'],
        ['drain', 'Drainage Lab', 'Pipe capacity (Manning), time of concentration and rational-method peak flow.'],
        ['sim', 'Flood Simulator', 'Depth at any time step, hydrograph, and mass balance for the current run.'],
        ['risk', 'Risk Intelligence', 'Depth classes, buildings and roads in each hazard band.'],
        ['compare', 'Scenario Comparison', 'Saved runs side by side against the baseline.']]
        .map(([k, t, d]) => `<div class="card" style="cursor:pointer" data-go="${k}"><h3>${t}</h3><div class="sub">${d}</div><span class="mono" style="color:#536B45">Open →</span></div>`).join('')}
    </div>`,
    dark: false,
    after: bindGo,
  };
};
function bindGo() { document.querySelectorAll('[data-go]').forEach(el => el.onclick = () => go(el.dataset.go)); }

/* ---------- City Explorer (visual intro + animated rain + flood preview) ---------- */
let anim = null;
VIEWS.explorer = () => {
  const P = S.P;
  return {
    dark: true,
    html: `
    <div class="grid" style="grid-template-columns:minmax(0,1fr) 300px;align-items:start">
      <div class="explorer">
        <div class="bar"><span><b>${cityName(P.city)}</b> &nbsp;·&nbsp; <span id="expPhase">Rain</span></span><span class="mono" id="expClock">t = 0 min</span></div>
        <div style="position:relative"><canvas id="expCv"></canvas></div>
        <div class="bar" style="border-top:1px solid #3A443C;border-bottom:0"><div class="seg" style="background:#262E28"><button data-mode="rain" class="on">Rain</button><button data-mode="flood">Flood preview</button><button data-mode="terrain">Terrain</button></div><span class="mut" style="color:#9BA596">Preview only. Terrain and rainfall are synthetic.</span></div>
      </div>
      <div class="stack">
        <div class="card"><h3>Study area</h3><div class="sub">Pick a catchment to explore. Each uses the same synthetic model with its own terrain seed.</div>
          <div class="stack" style="gap:8px">${Object.keys(CITIES).map(c => `<button class="btn ${c === P.city ? '' : 'ghost'}" data-city="${c}" style="text-align:left">${cityName(c)}</button>`).join('')}</div></div>
        <div class="card"><h3>Storm</h3><div class="sub">${S.run.label}</div>
          ${kpi('Max depth', f2(S.run.sum.maxD), 'm', 'Current run')}
          <div style="height:10px"></div>
          <button class="btn" id="expOpen" style="width:100%">Open in Engineering Workspace</button></div>
        <div class="card"><h3>Legend</h3>${legendHTML([[PAL.lime, 'Vegetation / shallow water'], [PAL.moss, 'Water 0.15–0.30 m'], [PAL.clay, 'Water 0.30–0.60 m (high)'], [PAL.dark, 'Water > 0.60 m (extreme)'], [PAL.sand, 'Built-up / bare']])}</div>
      </div>
    </div>`,
    after: () => {
      document.querySelectorAll('[data-city]').forEach(b => b.onclick = () => { S.P = { ...S.P, city: b.dataset.city, custom: null }; S.run = null; ensureRun(); render(); });
      document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { expMode = b.dataset.mode; document.querySelectorAll('[data-mode]').forEach(x => x.classList.toggle('on', x === b)); });
      $('expOpen').onclick = () => go('eng');
      startExplorer();
    },
  };
};
let expMode = 'rain';
function startExplorer() {
  cancelAnimationFrame(anim);
  const cv = $('expCv'); if (!cv) return;
  const run = S.run, base = generate(run.P.city), cell = 16;
  cv.width = W * cell; cv.height = H * cell;
  const g = cv.getContext('2d');
  const terr = terrainImage(base, cell);
  const frames = run.frames, nF = frames.length, series = run.sim.series;
  const total = nF * 3;
  const t0 = performance.now();
  const dur = 14000; // ms loop
  const parts = Array.from({ length: 260 }, () => ({ x: Math.random() * cv.width, y: Math.random() * cv.height, v: 0.5 + Math.random() * 0.8 }));
  const draw = now => {
    if (!$('expCv')) return;
    const p = ((now - t0) % dur) / dur;
    const k = Math.min(nF - 1, Math.floor(p * nF));
    g.drawImage(terr, 0, 0);
    const intensity = series[Math.min(series.length - 1, Math.floor(p * series.length))] || 0;
    if (expMode === 'flood' || expMode === 'rain') {
      const dep = frames[k];
      if (expMode === 'flood') {
        const arr = new Float32Array(N); for (let i = 0; i < N; i++) arr[i] = dep[i];
        drawDepth(g, arr, cell, { minD: 0.02, alpha: 0.88 });
      } else if (k > 0) {
        const arr = new Float32Array(N); for (let i = 0; i < N; i++) arr[i] = dep[i];
        drawDepth(g, arr, cell, { minD: 0.02, alpha: 0.55 });
      }
    }
    if (expMode === 'rain') {
      g.fillStyle = 'rgba(246,244,238,0.75)';
      const n = Math.round(parts.length * Math.min(1, intensity / 60));
      for (let q = 0; q < n; q++) { const pr = parts[q]; pr.y += 5 * pr.v; pr.x -= 1.2 * pr.v; if (pr.y > cv.height) { pr.y = -10; pr.x = Math.random() * cv.width + 40; } if (pr.x < 0) pr.x += cv.width; g.fillRect(pr.x, pr.y, 1.6, 7 * pr.v); }
    }
    const mm = Math.round(p * run.sim.hist.length * DT_MIN);
    const ph = $('expPhase'), ck = $('expClock');
    if (ph) ph.textContent = expMode === 'rain' ? `Rain · ${intensity.toFixed(0)} mm/h` : expMode === 'flood' ? `Flood depth · max ${f2(frames[k].reduce((a, b) => Math.max(a, b), 0))} m` : 'Terrain';
    if (ck) ck.textContent = `t = ${mm} min`;
    anim = requestAnimationFrame(draw);
  };
  anim = requestAnimationFrame(draw);
}

/* ---------- Rainfall Lab ---------- */
VIEWS.rain = () => {
  const P = S.P, ser = rainSeries(P), st = seriesStats(ser);
  const prof = ser.map((v, k) => [k * DT_MIN / 60, v]);
  const idfRows = IDF_T.map(T => [`${T}-yr`, ...IDF_D.map(d => idfIntensity(T, d).toFixed(1))]);
  return {
    html: `
    <div class="grid g-ws">
      <div class="card"><h3>Storm inputs</h3><div class="sub">The series is built from these inputs and routed in the simulator.</div>
        ${scenarioInputs()}
        ${msgs(P)}
        <button class="btn" id="rRun" style="width:100%">Route this storm</button>
        <div class="mut" style="margin-top:10px">Peak, duration and total depth are read from the same series that the simulator routes.</div>
      </div>
      <div class="stack">
        <div class="grid g4">
          ${kpi('Peak', f1(st.peak), 'mm/h', `at ${f1(st.peakTimeMin)} min`)}
          ${kpi('Total', f1(st.depth), 'mm', 'Storm depth')}
          ${kpi('Duration', f1(st.dur), 'h', `${st.n} steps × ${DT_MIN} min`)}
          ${kpi('Climate', (P.climate >= 0 ? '+' : '') + P.climate, '%', 'Intensity change applied')}
        </div>
        <div class="card"><h3>Hyetograph</h3><div class="sub">Rainfall intensity by time (mm/h), ${P.shape === 'custom' ? 'imported series' : SHAPES[P.shape].n}.</div>
          <div style="color:#202821">${lineChart({ series: [{ pts: prof, color: PAL.moss, area: true }], xLabel: 'time (h)', yLabel: 'mm/h', xMax: st.dur })}</div></div>
        <div class="grid g2">
          <div class="card"><h3>Import gauge series</h3><div class="sub">CSV with one intensity (mm/h) per 5-min step. Optional header. Time column is ignored if present.</div>
            <input type="file" id="csvFile" accept=".csv,.txt" class="inp">
            <div id="csvOut" style="margin-top:10px">${S.csvReport ? csvReportHTML(S.csvReport) : ''}</div></div>
          <div class="card"><h3>IDF reference (placeholder)</h3><div class="sub">${IDF.label}. Mean intensity (mm/h) for return period and duration (min).</div>
            <table><thead><tr><th>T</th>${IDF_D.map(d => `<th class="n">${d}m</th>`).join('')}</tr></thead><tbody>
              ${idfRows.map(r => `<tr>${r.map((c, k) => (k ? `<td class="n">${c}</td>` : `<td><b>${c}</b></td>`)).join('')}</tr>`).join('')}</tbody></table></div>
        </div>
      </div>
    </div>`,
    after: () => {
      bindInputs(document.getElementById('view'), () => { });
      $('rRun').onclick = () => { execute(S.P); render(); };
      const f = $('csvFile');
      f.onchange = async () => {
        const file = f.files[0]; if (!file) return;
        const rep = parseRainCSV(await file.text());
        S.csvReport = { name: file.name, ...rep };
        if (rep.series.length) { S.csv = rep.series; S.P = { ...S.P, shape: 'custom', custom: rep.series }; }
        render();
      };
    },
  };
};
function csvReportHTML(r) {
  const ok = r.series && r.series.length;
  return `<div class="mut">${r.name}: ${ok ? `${r.series.length} steps loaded` : 'not loaded'}</div>
    ${(r.errors || []).map(e => `<div class="msg error">${e}</div>`).join('')}
    ${(r.warnings || []).map(e => `<div class="msg warn">${e}</div>`).join('')}
    ${ok ? `<div class="msg ok">Set shape to "Imported series" to route it.</div>` : ''}`;
}

/* ---------- Drainage Lab ---------- */
VIEWS.drain = () => {
  const base = generate(S.P.city), st = S.run.sum;
  const imp = mean(base.imp);
  return {
    html: `
    <div class="grid g2">
      <div class="card"><h3>Pipe capacity (Manning, full flow)</h3><div class="sub">Q = (1/n) A R^(2/3) S^(1/2). Enter a pipe to check whether it carries the design flow.</div>
        <div class="grid g2" style="gap:12px">
          <label class="field"><span>Diameter (mm)</span><input class="inp" id="mD" type="number" value="600"></label>
          <label class="field"><span>Slope (%)</span><input class="inp" id="mS" type="number" value="0.8" step="0.1"></label>
          <label class="field"><span>Manning n</span><input class="inp" id="mn" type="number" value="0.013" step="0.001"></label>
          <label class="field"><span>Design flow (m³/s)</span><input class="inp" id="mQ" type="number" value="0.8" step="0.05"></label>
        </div>
        <div id="pipeOut"></div></div>
      <div class="card"><h3>Rational-method peak flow</h3><div class="sub">Q = C · i · A / 360 (SI, i in mm/h, A in ha). C is the area-weighted runoff coefficient from land cover.</div>
        <div class="grid g2" style="gap:12px">
          <label class="field"><span>Catchment area (ha)</span><input class="inp" id="rA" type="number" value="${(W * H * CA / 1e4).toFixed(0)}"></label>
          <label class="field"><span>Return period (yr)</span><select id="rT">${IDF_T.map(t => `<option ${t === 10 ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
          <label class="field"><span>Time of concentration (min)</span><input class="inp" id="rTc" type="number" value="20"></label>
          <label class="field"><span>Runoff C (0–1)</span><input class="inp" id="rC" type="number" value="${(0.1 + 0.8 * imp).toFixed(2)}" step="0.01"></label>
        </div>
        <div id="rOut"></div>
        <div class="mut" style="margin-top:10px">Default C = 0.1 + 0.8 × mean impervious fraction of ${cityName(S.P.city)}. Rational method is for small catchments; the domain here is ${(W * H * CA / 1e6).toFixed(1)} km², so treat it as a screening value.</div></div>
    </div>
    <div class="grid g2" style="margin-top:16px">
      <div class="card"><h3>Time of concentration (Kirpich)</h3><div class="sub">tc = 0.0195 L^0.77 S^-0.385 (L in m, S in m/m). For a flow path.</div>
        <div class="grid g2" style="gap:12px">
          <label class="field"><span>Flow path length (m)</span><input class="inp" id="kL" type="number" value="1200"></label>
          <label class="field"><span>Average slope (%)</span><input class="inp" id="kS" type="number" value="2.5" step="0.1"></label></div>
        <div id="kOut"></div></div>
      <div class="card"><h3>Domain flow paths</h3><div class="sub">Longest downstream path from the synthetic DEM (D8 routing).</div>
        ${kpi('Longest flow path', (Math.max(...base.derived.pathLen) / 1000).toFixed(2), 'km', 'Across all cells')}
        <div style="height:10px"></div>
        ${kpi('Max upslope accumulation', (base.derived.maxAcc).toFixed(0), 'cells', `≈ ${(base.derived.maxAcc * CA / 1e6).toFixed(2)} km² contributing`)}
        <div style="height:10px"></div>
        ${kpi('Closed depressions', String(base.derived.sink.reduce((a, b) => a + b, 0)), 'cells', 'Sinks with no outlet')}</div>
    </div>`,
    after: () => {
      const upd = () => {
        const D = +$('mD').value / 1000, Sl = +$('mS').value / 100, n = +$('mn').value, Qd = +$('mQ').value;
        const Aa = Math.PI * D * D / 4, R = D / 4;
        const Q = (1 / n) * Aa * Math.pow(R, 2 / 3) * Math.sqrt(Sl), Vv = Q / Aa;
        $('pipeOut').innerHTML = `<table><tr><td>Capacity</td><td class="n"><b>${f2(Q)} m³/s</b></td></tr><tr><td>Velocity</td><td class="n">${f2(Vv)} m/s ${Vv < 0.6 ? '<span class="pill" style="background:#F4E0D7;color:#7A3320">below self-cleansing</span>' : Vv > 3 ? '<span class="pill" style="background:#F4E0D7;color:#7A3320">high</span>' : '<span class="pill" style="background:#E4EBD9">within 0.6–3 m/s</span>'}</td></tr><tr><td>Design flow</td><td class="n">${f2(Qd)} m³/s</td></tr><tr><td>Result</td><td class="n">${Q >= Qd ? '<span class="pill" style="background:#E4EBD9">Adequate</span>' : '<span class="pill" style="background:#F4E0D7;color:#7A3320">Under capacity by ' + f2(Qd - Q) + ' m³/s</span>'}</td></tr></table>`;
        const A = +$('rA').value, T = +$('rT').value, tc = +$('rTc').value, C = +$('rC').value;
        const i = idfIntensity(T, tc), Qr = C * i * A / 360;
        $('rOut').innerHTML = `<table><tr><td>Intensity i(${T}-yr, ${tc} min)</td><td class="n">${i.toFixed(1)} mm/h</td></tr><tr><td>Peak flow Q</td><td class="n"><b>${f2(Qr)} m³/s</b></td></tr></table>`;
        const L = +$('kL').value, S2 = +$('kS').value / 100;
        const tck = 0.0195 * Math.pow(L, 0.77) * Math.pow(S2, -0.385);
        $('kOut').innerHTML = `<table><tr><td>tc (Kirpich)</td><td class="n"><b>${tck.toFixed(1)} min</b></td></tr></table>`;
      };
      ['mD', 'mS', 'mn', 'mQ', 'rA', 'rT', 'rTc', 'rC', 'kL', 'kS'].forEach(id => $(id).addEventListener('input', upd));
      $('rT').addEventListener('change', upd);
      upd();
    },
  };
};

/* ---------- Engineering Workspace ---------- */
VIEWS.eng = () => {
  const P = S.P, run = S.run;
  return {
    dark: true,
    html: `
    <div class="grid g-ws">
      <div class="card dark">
        <h3 class="card-h">Model setup</h3><div class="sub">Edit inputs, then run. Results update the map, hydrograph and checks.</div>
        ${scenarioInputs()}
        <div id="engMsgs">${msgs(P)}</div>
        <div style="display:flex;gap:8px"><button class="btn" id="eRun" style="flex:1">Run model</button><button class="btn ghost" id="eSave" title="Keep this run for comparison">Save</button></div>
        <div class="mut" style="margin-top:10px">Saved runs appear in Scenario Comparison. Cells: ${CELL} m, domain ${W}×${H}, ${(W * H * CA / 1e6).toFixed(1)} km².</div>
      </div>
      <div class="stack">
        <div class="grid g4">
          ${kpi('Max depth', f2(run.sum.maxD), 'm', 'Domain maximum', run.sum.maxD > 0.3 ? 'warn' : '')}
          ${kpi('Flooded area', f2(run.sum.area), 'km²', 'Depth > 0.05 m')}
          ${kpi('Peak time', f1(run.sum.tpeak), 'min', 'Time of max depth')}
          ${kpi('Mass error', (run.sum.massErr * 100).toFixed(2), '%', 'Rain − outflow − drains − storage')}
        </div>
        <div class="card dark">
          <div class="tabs"><button class="on" data-tab="map">Depth map</button><button data-tab="hydro">Hydrograph</button></div>
          <div id="tabBody"></div>
        </div>
      </div>
      <div class="stack">
        <div class="card dark"><h3 class="card-h">Run</h3><div class="sub">${run.label}</div>
          <table class="dark-tbl" style="font-size:12.5px;color:#D7DDD2">
            <tr><td>Rain total</td><td class="n">${f1(run.sum.total)} mm</td></tr>
            <tr><td>Drained (inlets)</td><td class="n">${(run.sum.drained * 1000).toFixed(0)} m³</td></tr>
            <tr><td>Left at outlet</td><td class="n">${(run.sum.out * 1000).toFixed(0)} m³</td></tr>
            <tr><td>Buildings > 0.15 m</td><td class="n">${run.sum.bldExp} of ${run.sum.bldTot}</td></tr>
            <tr><td>Roads > 0.15 m</td><td class="n">${run.sum.roadExp} of ${run.sum.roadTot}</td></tr>
          </table></div>
        <div class="card dark"><h3 class="card-h">Depth scale</h3>${legendHTML([[PAL.sand, '< 0.05 m'], [PAL.lime, '0.05–0.15 m'], [PAL.moss, '0.15–0.30 m'], [PAL.clay, '0.30–0.60 m'], [PAL.dark, '> 0.60 m']])}</div>
      </div>
    </div>`,
    after: () => {
      bindInputs(document.getElementById('view'));
      $('eRun').onclick = () => { execute(S.P); render(); };
      $('eSave').onclick = () => { const r = S.run; S.scen.push({ id: Date.now(), name: r.label, P: r.P, sum: r.sum }); $('eSave').textContent = 'Saved ✓'; };
      document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { S.workspaceTab = b.dataset.tab; document.querySelectorAll('[data-tab]').forEach(x => x.classList.toggle('on', x === b)); drawTab(); });
      drawTab();
    },
  };
};
let mapState = { step: null };
function drawTab() {
  const body = $('tabBody'); if (!body) return;
  const run = S.run;
  if (S.workspaceTab === 'hydro') {
    const H_ = run.sim.hist;
    body.innerHTML = `<div class="sub" style="color:#9BA596">Domain maximum depth (m) and rainfall (mm/h) over time. Rainfall is shown against its own scale below.</div>
      <div style="color:#D7DDD2">${lineChart({ w: 760, h: 300, series: [{ pts: H_.map(h => [h.t, h.max]), color: PAL.clay, area: true }, { pts: H_.map(h => [h.t, h.vol / 1000]), color: PAL.lime, width: 1.5, dash: true }], xLabel: 'time (min)', yLabel: 'max depth (m) · storage (10³ m³, dashed)' })}</div>
      <div class="legend" style="color:#9BA596">${legendHTML([[PAL.clay, 'Domain max depth (m)'], [PAL.lime, 'Storage (10³ m³)']])}</div>`;
    return;
  }
  const cv = document.createElement('canvas');
  const cell = 14;
  const step = mapState.step ?? run.sim.series.length - 1;
  body.innerHTML = `<div class="mapbox"><canvas id="mapCv"></canvas></div>
    <div class="timeline"><button class="btn ghost" id="tPlay" style="border-color:#3A443C;color:#F6F4EE">Play</button><input type="range" id="tScr" min="0" max="${run.frames.length - 1}" value="${Math.min(run.frames.length - 1, Math.floor(step / 3))}"><span id="tLbl"></span></div>
    <div class="readout" id="readout">Hover the map to read cell values.</div>
    <div class="legend" style="color:#9BA596">Showing: <select id="tMode" style="width:auto;margin-left:6px"><option value="cur">Depth at time</option><option value="max">Maximum depth</option></select></div>`;
  const base = generate(run.P.city);
  const cv2 = $('mapCv'); drawBase(cv2, base, cell);
  const g = cv2.getContext('2d');
  const paint = (arr) => { drawBase(cv2, base, cell); drawDepth(cv2.getContext('2d'), arr, cell, { minD: 0.02, alpha: 0.9 }); };
  const idx = () => +$('tScr').value;
  let mode = 'cur';
  const update = () => {
    const k = idx(); const arr = mode === 'max' ? run.sim.maxH : run.frames[k];
    paint(arr);
    $('tLbl').textContent = mode === 'max' ? 'max over run' : `t = ${Math.min(run.sim.series.length * DT_MIN, (k + 1) * 3 * DT_MIN)} min`;
  };
  $('tScr').oninput = update;
  $('tMode').onchange = e => { mode = e.target.value; update(); };
  let playT = null;
  $('tPlay').onclick = () => {
    if (playT) { clearInterval(playT); playT = null; $('tPlay').textContent = 'Play'; return; }
    $('tPlay').textContent = 'Pause';
    playT = setInterval(() => { const sc = $('tScr'); if (!sc) return clearInterval(playT); sc.value = (+sc.value + 1) % run.frames.length; update(); }, 90);
  };
  cv2.onmousemove = e => {
    const r = cv2.getBoundingClientRect(); const x = Math.floor((e.clientX - r.left) / r.width * W), y = Math.floor((e.clientY - r.top) / r.height * H);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = y * W + x, lc = LC[base.lc[i]], d = mode === 'max' ? run.sim.maxH[i] : run.frames[idx()][i];
    $('readout').textContent = `cell ${x},${y} · elev ${base.elev[i].toFixed(1)} m · slope ${base.derived.slope[i].toFixed(1)}° · ${lc.n} · depth ${d.toFixed(2)} m · class ${['None', 'Low', 'Moderate', 'High', 'Extreme'][depthClass(d)]}`;
  };
  update();
}

/* ---------- Flood Simulator (analysis of current run) ---------- */
VIEWS.sim = () => {
  const run = S.run, s = run.sum, H_ = run.sim.hist;
  const mb = [['Rain on domain', s.rain * 1000], ['Inlet drainage', s.drained * 1000], ['Outflow at outlet', s.out * 1000], ['Stored at end', run.sim.volume() * 1000]];
  return {
    html: `
    <div class="grid g4">
      ${kpi('Max depth', f2(s.maxD), 'm', 'Domain maximum')}
      ${kpi('Flooded area', f2(s.area), 'km²', 'Depth > 0.05 m')}
      ${kpi('Storm rain', f1(s.total), 'mm', 'Total depth')}
      ${kpi('Time to peak', f1(s.tpeak), 'min', 'Max-depth time')}
    </div>
    <div class="grid g2" style="margin-top:16px">
      <div class="card"><h3>Hydrograph</h3><div class="sub">Domain maximum depth (m) and storage over the run, ${run.label}.</div>
        ${lineChart({ w: 620, h: 260, series: [{ pts: H_.map(h => [h.t, h.max]), color: PAL.clay, area: true }, { pts: H_.map(h => [h.t, h.area]), color: PAL.moss, width: 1.5, dash: true }], xLabel: 'min', yLabel: 'm  ·  flooded km² (dashed)' })}</div>
      <div class="card"><h3>Mass balance</h3><div class="sub">Volumes in thousands of m³ over the whole run. The difference is the numerical error check.</div>
        ${barChart({ labels: mb.map(m => m[0].split(' ')[0]), values: mb.map(m => m[1]), unit: '', color: PAL.moss })}
        <table style="margin-top:8px">${mb.map(m => `<tr><td>${m[0]}</td><td class="n">${m[1].toFixed(1)} ×10³ m³</td></tr>`).join('')}
          <tr class="hl"><td><b>Relative error</b></td><td class="n"><b>${(s.massErr * 100).toFixed(2)}%</b></td></tr></table></div>
    </div>
    <div class="card" style="margin-top:16px"><h3>Depth at maximum</h3><div class="sub">Maximum depth reached at each cell during the run. Same palette as the workspace.</div>
      <canvas id="simMax"></canvas>${legendHTML([[PAL.sand, '< 0.05 m'], [PAL.lime, '0.05–0.15 m'], [PAL.moss, '0.15–0.30 m'], [PAL.clay, '0.30–0.60 m'], [PAL.dark, '> 0.60 m']])}</div>`,
    after: () => { const b = generate(run.P.city); const cv = $('simMax'); drawBase(cv, b, 12); drawDepth(cv.getContext('2d'), run.sim.maxH, 12, { minD: 0.02, alpha: 0.9 }); cv.style.width = '100%'; cv.style.height = 'auto'; },
  };
};

/* ---------- Risk Intelligence ---------- */
VIEWS.risk = () => {
  const s = S.run.sum, cls = s.classes, tot = cls.reduce((a, b) => a + b, 0) || 1;
  return {
    html: `
    <div class="grid g4">
      ${kpi('Buildings exposed', `${s.bldExp}`, `/ ${s.bldTot}`, '> 0.15 m depth', s.bldExp ? 'warn' : '')}
      ${kpi('Roads exposed', `${s.roadExp}`, `/ ${s.roadTot}`, '> 0.15 m depth')}
      ${kpi('Built + road in High/Extreme', `${cls[3] + cls[4]}`, 'cells', `${pct((cls[3] + cls[4]) / tot)} of built/road`, cls[3] + cls[4] ? 'warn' : '')}
      ${kpi('Max depth', f2(s.maxD), 'm', 'Domain')}
    </div>
    <div class="grid g2" style="margin-top:16px">
      <div class="card"><h3>Hazard classes (built-up and road cells)</h3><div class="sub">Depth bands used across the workspace. Counts are cells on built-up and road land cover.</div>
        <table><thead><tr><th>Class</th><th>Depth</th><th class="n">Cells</th><th class="n">Share</th></tr></thead><tbody>
        ${RISK_CLASSES.map((r, k) => `<tr><td><span class="pill" style="background:${r.c};color:${k >= 2 && k !== 1 ? '#fff' : '#202821'}">${r.n}</span></td><td>${r.range}</td><td class="n">${cls[k]}</td><td class="n">${pct(cls[k] / tot)}</td></tr>`).join('')}</tbody></table></div>
      <div class="card"><h3>Exposure by class</h3><div class="sub">Cell counts by hazard class.</div>
        ${barChart({ labels: RISK_CLASSES.map(r => r.n), values: cls, color: PAL.moss, highlight: 3 })}</div>
    </div>
    <div class="card" style="margin-top:16px"><h3>Reading this page</h3><div class="sub">Risk is a screening result from one synthetic storm. A "High" cell means modelled depth between 0.30 and 0.60 m on built or road land, which is enough to stop traffic and damage contents. It is not an insurance or life-safety rating.</div></div>`,
  };
};

/* ---------- Environmental Analysis ---------- */
VIEWS.env = () => {
  const b = generate(S.P.city), tot = W * H;
  const rows = [0, 1, 2, 3, 4].map(k => { const n = [...b.lc].filter(v => v === k).length; const inf = LC[k].inf; return { k, n, share: n / tot, inf, cn: LC[k].cn, imp: LC[k].imp }; });
  const meanCN = mean(b.cn), meanImp = mean(b.imp), meanInf = mean(b.infil);
  return {
    html: `
    <div class="grid g4">
      ${kpi('Impervious', pct(meanImp), '', 'Area-weighted mean fraction')}
      ${kpi('Curve number (mean)', f1(meanCN), '', 'Land-cover derived, AMC II')}
      ${kpi('Infiltration capacity', f1(meanInf), 'mm/h', 'Pervious-area mean')}
      ${kpi('Vegetated / water', pct(rows[0].share + rows[1].share), '', 'Cover share')}
    </div>
    <div class="grid g2" style="margin-top:16px">
      <div class="card"><h3>Land cover</h3><div class="sub">Synthetic land-cover classes used by the model. Curve number and imperviousness are placeholders for local values.</div>
        <table><thead><tr><th>Class</th><th class="n">Share</th><th class="n">Imperv.</th><th class="n">CN</th><th class="n">Infilt. mm/h</th></tr></thead><tbody>
        ${rows.map(r => `<tr><td><span style="display:inline-block;width:10px;height:10px;background:${LC[r.k].c};border-radius:2px;margin-right:6px"></span>${LC[r.k].n}</td><td class="n">${pct(r.share)}</td><td class="n">${pct(r.imp)}</td><td class="n">${r.cn}</td><td class="n">${r.inf}</td></tr>`).join('')}</tbody></table></div>
      <div class="card"><h3>Terrain</h3><div class="sub">Synthetic DEM for ${cityName(S.P.city)}.</div>
        ${kpi('Elevation range', f1(b.derived.maxE - b.derived.minE), 'm', `${f1(b.derived.minE)} – ${f1(b.derived.maxE)} m`)}
        <div style="height:10px"></div>
        ${kpi('Mean slope', f1(mean(b.derived.slope)), '°', 'Central-difference slope')}</div>
    </div>`,
  };
};

/* ---------- Mitigation Planner ---------- */
const MITS = [
  { k: 'none', n: 'Baseline (as configured)', P: {} },
  { k: 'basin', n: 'Detention pond upslope', P: { basin: true } },
  { k: 'inlet', n: 'Double drain inlet capacity', P: { inletMult: 2 } },
  { k: 'perm', n: 'Retrofit 30% impervious reduction', P: { perm: 30 } },
  { k: 'all', n: 'Combined package', P: { basin: true, inletMult: 2, perm: 30 } },
];
VIEWS.mit = () => {
  const base = S.P;
  const rows = MITS.map(m => {
    const P = { ...base, ...m.P }; if (m.k === 'none') { }
    const r = m.k === 'none' && S.run && S.run.P.city === base.city ? S.run : null;
    return { m, P, r };
  });
  return {
    html: `
    <div class="doc" style="background:var(--white)">
      <div class="sub" style="font-size:13px;color:#6B6F62">Each option runs the current storm with one change, so the effect is comparable to the baseline. Click "Evaluate" to run all options; results are estimates from the screening model.</div>
      <div style="margin:12px 0"><button class="btn" id="mRun">Evaluate options</button></div>
      <div id="mOut"><table><thead><tr><th>Option</th><th class="n">Max depth (m)</th><th class="n">Δ max (m)</th><th class="n">Flooded (km²)</th><th class="n">Buildings &gt; 0.15 m</th></tr></thead>
        <tbody>${rows.map((x, k) => `<tr><td>${x.m.n}</td><td class="n" colspan="4"><span class="mut">not evaluated</span></td></tr>`).join('')}</tbody></table></div>
    </div>`,
    after: () => {
      $('mRun').onclick = () => {
        const out = MITS.map(m => ({ m, s: summarize(runFull({ ...base, ...m.P, custom: base.custom })) }));
        const b0 = out[0].s;
        $('mOut').innerHTML = `<table><thead><tr><th>Option</th><th class="n">Max depth (m)</th><th class="n">Δ max (m)</th><th class="n">Flooded (km²)</th><th class="n">Buildings &gt; 0.15 m</th></tr></thead><tbody>
          ${out.map((o, k) => `<tr class="${k === 0 ? 'hl' : ''}"><td>${o.m.n}</td><td class="n">${f2(o.s.maxD)}</td><td class="n">${k ? (o.s.maxD - b0.maxD >= 0 ? '+' : '') + f2(o.s.maxD - b0.maxD) : '–'}</td><td class="n">${f2(o.s.area)}</td><td class="n">${o.s.bldExp} / ${o.s.bldTot}</td></tr>`).join('')}</tbody></table>
          <div class="mut" style="margin-top:10px">Mitigation effects are model outputs for one synthetic storm. Confirm with a calibrated model before sizing any works.</div>`;
        S.mit = out;
      };
    },
  };
};

/* ---------- Scenario Comparison ---------- */
VIEWS.compare = () => {
  const list = S.scen;
  return {
    html: `
    <div class="card"><h3>Saved scenarios</h3><div class="sub">Runs saved from the Engineering Workspace. The current run is included for reference.</div>
      ${list.length ? `<table><thead><tr><th>Scenario</th><th class="n">Max depth (m)</th><th class="n">Flooded (km²)</th><th class="n">Rain (mm)</th><th class="n">Bldgs &gt; 0.15 m</th><th></th></tr></thead><tbody>
        ${list.map(s => `<tr><td>${s.name}</td><td class="n">${f2(s.sum.maxD)}</td><td class="n">${f2(s.sum.area)}</td><td class="n">${f1(s.sum.total)}</td><td class="n">${s.sum.bldExp}</td><td class="n"><button class="btn ghost" data-del="${s.id}">Remove</button></td></tr>`).join('')}</tbody></table>`
        : `<div class="mut">No saved scenarios yet. Run one in the Engineering Workspace and press Save.</div>`}
      <div style="margin-top:12px;display:flex;gap:8px"><button class="btn" data-go="eng">Add a scenario</button>${list.length ? '<button class="btn ghost" id="cClear">Clear all</button>' : ''}</div></div>
    ${list.length ? `<div class="card" style="margin-top:16px"><h3>Max depth by scenario</h3><div class="sub">Lower is better. The clay bar is the highest-depth scenario.</div>
      ${barChart({ labels: list.map((s, k) => 'S' + (k + 1)), values: list.map(s => s.sum.maxD), highlight: list.reduce((b, s, k, a) => (s.sum.maxD > a[b].sum.maxD ? k : b), 0) })}
      <div class="mut">${list.map((s, k) => `S${k + 1}: ${s.name}`).join(' · ')}</div></div>` : ''}`,
    after: () => {
      bindGo();
      document.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { S.scen = S.scen.filter(s => String(s.id) !== b.dataset.del); render(); });
      const c = $('cClear'); if (c) c.onclick = () => { S.scen = []; render(); };
    },
  };
};

/* ---------- AI Engineering Assistant (rule-based, no LLM) ---------- */
VIEWS.ai = () => {
  const s = S.run.sum, P = S.run.P;
  const QA = {
    'What is the worst-hit area?': () => `The deepest point reaches ${f2(s.maxD)} m. ${s.bldExp} of ${s.bldTot} built-up cells exceed 0.15 m, so exposure is concentrated in the built zone around the channel.`,
    'Will the drains cope?': () => `Inlets removed ${(s.drained * 1000).toFixed(0)} m³ during the run at ${P.inletMult}× capacity. ${s.out > 0.01 * s.rain ? `${(s.out * 1000).toFixed(0)} m³ still left through the outlet, so the system is not fully containing the storm.` : 'Little water left the domain, so the drains are doing most of the work.'}`,
    'What should I test next?': () => `Try the Mitigation Planner: a detention pond, doubled inlets and a 30% impervious retrofit. Compare the max depth change; the combined package is the quickest upper bound.`,
    'Is this result reliable?': () => `Mass error is ${(s.massErr * 100).toFixed(2)}%. Terrain, land cover and rainfall are synthetic placeholders, and the solver is a screening routine. Use it to rank options, not to size them.`,
  };
  return {
    html: `
    <div class="grid g2">
      <div class="card"><h3>Ask about the current run</h3><div class="sub">Answers are built from the run's numbers with fixed rules. No external AI model is used in this build, so it cannot answer questions outside the results.</div>
        <div class="stack" style="gap:8px">${Object.keys(QA).map(q => `<button class="btn ghost" data-q="${q}" style="text-align:left;color:#202821">${q}</button>`).join('')}</div></div>
      <div class="card"><h3>Answer</h3><div id="aOut" class="mut" style="font-size:14px;line-height:1.6;color:#202821">Pick a question.</div></div>
    </div>`,
    after: () => {
      document.querySelectorAll('[data-q]').forEach(b => b.onclick = () => { $('aOut').textContent = QA[b.dataset.q](); });
    },
  };
};

/* ---------- Reports ---------- */
VIEWS.reports = () => {
  const r = S.run, s = r.sum, P = r.P, st = seriesStats(r.sim.series);
  return {
    html: `
    <div class="noprint" style="margin-bottom:12px;display:flex;gap:8px"><button class="btn" id="pr">Print / save as PDF</button></div>
    <article class="doc">
      <div class="eyebrow" style="color:#536B45">FLOWSIM screening report</div>
      <h2 style="font-size:26px;margin-top:4px">${cityName(P.city)}: ${r.label}</h2>
      <p class="small">Generated ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}. Synthetic demonstration data.</p>
      <h2>1. Summary</h2>
      <p>The storm (${st.dur.toFixed(1)} h, ${f1(st.depth)} mm total, peak ${f1(st.peak)} mm/h) produced a maximum depth of ${f2(s.maxD)} m, flooding ${f2(s.area)} km² of the ${(W * H * CA / 1e6).toFixed(1)} km² domain. The depth peaked at ${f1(s.tpeak)} min.</p>
      <h2>2. Inputs</h2>
      <table><tr><td>Study area</td><td class="n">${cityName(P.city)}</td></tr><tr><td>Rainfall shape</td><td class="n">${SHAPES[P.shape].n}</td></tr><tr><td>Peak intensity</td><td class="n">${P.peak} mm/h</td></tr><tr><td>Duration</td><td class="n">${P.durH} h</td></tr><tr><td>Climate change applied</td><td class="n">${P.climate}%</td></tr><tr><td>Drain inlet capacity</td><td class="n">${P.inletMult}×</td></tr><tr><td>Impervious reduction</td><td class="n">${P.perm}%</td></tr><tr><td>Detention pond</td><td class="n">${P.basin ? 'Yes' : 'No'}</td></tr></table>
      <h2>3. Results</h2>
      <table><tr><td>Max depth</td><td class="n">${f2(s.maxD)} m</td></tr><tr><td>Flooded area (&gt; 0.05 m)</td><td class="n">${f2(s.area)} km²</td></tr><tr><td>Buildings &gt; 0.15 m</td><td class="n">${s.bldExp} of ${s.bldTot}</td></tr><tr><td>Roads &gt; 0.15 m</td><td class="n">${s.roadExp} of ${s.roadTot}</td></tr><tr><td>Drained by inlets</td><td class="n">${(s.drained * 1000).toFixed(0)} m³</td></tr><tr><td>Mass error</td><td class="n">${(s.massErr * 100).toFixed(2)}%</td></tr></table>
      <h2>4. Limitations</h2>
      <ul><li>Terrain, land cover, drainage layout and IDF coefficients are synthetic placeholders.</li><li>The routing model is a simplified 2D screening solver, not a validated hydraulic model.</li><li>Results are for comparing options. Do not use them for design, insurance or life-safety decisions without calibration to local data.</li></ul>
    </article>`,
    after: () => { $('pr').onclick = () => window.print(); },
  };
};

/* ---------- Projects ---------- */
VIEWS.projects = () => ({
  html: `<div class="grid g3">
    ${Object.entries(CITIES).map(([k, c]) => `<div class="card"><div class="eyebrow" style="color:#536B45">Study area</div><h3 style="font-size:16px;margin-top:4px">${c.name}</h3><div class="sub">Seed ${c.seed}. ${k === 'musanze' ? 'Demonstration area.' : 'Synthetic terrain and land cover.'}</div><button class="btn" data-open="${k}">Open in Explorer</button></div>`).join('')}
    <div class="card"><div class="eyebrow" style="color:#536B45">Saved scenarios</div><h3 style="font-size:16px;margin-top:4px">${S.scen.length} saved</h3><div class="sub">Scenarios saved in this session.</div><button class="btn ghost" data-go="compare">Open comparison</button></div>
  </div>`,
  after: () => {
    bindGo();
    document.querySelectorAll('[data-open]').forEach(b => b.onclick = () => { S.P = { ...S.P, city: b.dataset.open, custom: null }; S.run = null; ensureRun(); go('explorer'); });
  },
});

/* ---------- Data Center ---------- */
VIEWS.data = () => {
  const b = generate(S.P.city);
  return {
    html: `<div class="grid g2">
      <div class="card"><h3>Data sources</h3><div class="sub">Everything in this build is synthetic or a placeholder. Replace with measured data before any analysis is used for decisions.</div>
        <table><thead><tr><th>Layer</th><th>Source in this build</th><th>Status</th></tr></thead><tbody>
          <tr><td>Elevation (DEM)</td><td>Synthetic 50 m grid, ${W}×${H} cells</td><td><span class="pill" style="background:#F1ECD8">Placeholder</span></td></tr>
          <tr><td>Land cover</td><td>Synthetic classes (5)</td><td><span class="pill" style="background:#F1ECD8">Placeholder</span></td></tr>
          <tr><td>Rainfall</td><td>Design, convective and sample shapes; optional CSV import</td><td><span class="pill" style="background:#E4EBD9">Usable</span></td></tr>
          <tr><td>IDF curves</td><td>Generic coefficients</td><td><span class="pill" style="background:#F1ECD8">Placeholder</span></td></tr>
          <tr><td>Drain network</td><td>Inlet points on road grid; capacity multiplier</td><td><span class="pill" style="background:#F1ECD8">Placeholder</span></td></tr></tbody></table></div>
      <div class="card"><h3>Current grid</h3><div class="sub">${cityName(S.P.city)}</div>
        ${kpi('Cells', String(W * H), '', `${W} × ${H}, ${CELL} m`)}
        <div style="height:10px"></div>
        ${kpi('Drain inlets', String(b.inl.length), '', 'Points on road cells')}
        <div style="height:10px"></div>
        ${kpi('Channel cells', String(b.river.length), '', 'Watercourse, southern band')}</div>
    </div>`,
  };
};

/* ---------- Settings ---------- */
VIEWS.settings = () => ({
  html: `<div class="grid g2">
    <div class="card"><h3>Model settings</h3><div class="sub">Fixed in this build.</div>
      <table><tr><td>Time step</td><td class="n">${DT_MIN} min</td></tr><tr><td>Sub-steps per time step</td><td class="n">3</td></tr><tr><td>Cell size</td><td class="n">${CELL} m</td></tr><tr><td>Flux limiter</td><td class="n">0.25 × cell depth</td></tr><tr><td>Flood threshold</td><td class="n">0.05 m</td></tr></table></div>
    <div class="card"><h3>Display</h3><div class="sub">Depth colours: sand → lime → moss → clay. Graphite is used for the workspace; off-white for reports.</div>
      <button class="btn ghost" id="resetS">Reset inputs to defaults</button></div>
  </div>`,
  after: () => { $('resetS').onclick = () => { S.P = { ...DEFAULT }; S.run = null; ensureRun(); render(); }; },
});

/* ---------- boot ---------- */
export function boot() {
  buildNav();
  $('brandGo').onclick = () => go('overview');
  ensureRun();
  if (!location.hash) location.hash = 'overview';
  render();
}
