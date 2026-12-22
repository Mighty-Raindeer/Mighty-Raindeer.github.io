// Technique comparison: 2D dose, DVH and 3D delivery, all driven by one calculated dose (planner.js).
import { SITES, TECHS, buildGrid, dvh } from './planner.js';
import { FULL, colour, crisp, drawDoseSlice, field, sample } from './slice.js';
import { createArcView } from './arc3d.js';

const $ = id => document.getElementById(id);
const COLOR = { '3dcrt': '#4aa8ff', imrt: '#ffa726', vmat: '#66d17a' };

// ── Plans ────────────────────────────────────────────────────────────────────
const grids = {}, plans = {}, waiting = {};
const grid = site => grids[site] ??= buildGrid(site);
const worker = new Worker(new URL('./planner-worker.js', import.meta.url), { type: 'module' });
worker.onmessage = ({ data }) => { plans[data.site + data.tech] = data.plan; refresh(); };
worker.onerror = () => { $('plan-status').textContent = 'The dose calculation could not start in this browser.'; };
function want(site, tech) { const k = site + tech; if (!plans[k] && !waiting[k]) { waiting[k] = true; worker.postMessage({ site, tech }); } return plans[k]; }

const state = { tech: '3dcrt', site: 'prostate', gantry: 360, hover: null };
const compare = () => state.tech === 'compare';

/** Dose per voxel for the beams delivered so far. */
let running = { key: '', upto: 0, dose: null };
function delivered(p) {
    if (state.gantry >= 360) return p.total;
    const key = state.site + p.tech, count = p.beams.filter(b => b.deg <= state.gantry).length;
    if (running.key !== key || running.upto > count) running = { key, upto: 0, dose: new Float32Array(p.total.length) };
    for (; running.upto < count; running.upto++) { const d = p.parts[running.upto]; for (let i = 0; i < d.length; i++) running.dose[i] += d[i]; }
    return running.dose;
}

// ── 2D dose ──────────────────────────────────────────────────────────────────
const wash = document.createElement('canvas');
const drawDose = (canvas, p, dose, options) => drawDoseSlice(canvas, wash, grid(state.site), p && dose, options);
function readDose(e) { // hover readout
    const c = $('dose-canvas'), p = plans[state.site + state.tech], out = $('dose-readout'); if (!p || !c._map) return;
    const r = c.getBoundingClientRect(), [x, y] = c._map(e.clientX - r.left, e.clientY - r.top), g = grid(state.site), S = g.S;
    if (!g.body(x, y)) { out.textContent = 'Hover the slice to read the dose'; return; }
    const d = sample(g, field(g, delivered(p)), x, y), s = [S.ptv, ...S.oars].filter(s => s.inside(x, y)).map(s => s.label).join(' + ') || 'Normal tissue';
    out.textContent = `${s}: ${(d * 100).toFixed(0)}% of prescription, ${(d * S.rx).toFixed(1)} Gy`;
}

// ── DVH ──────────────────────────────────────────────────────────────────────
const DASH = [[], [8, 4], [2, 4]];
let crosshair = null;
function drawDVH() {
    const b = crisp($('dvh-canvas')); if (!b) return; const [c, W, H] = b, g = grid(state.site), S = g.S, L = 46, R = 14, T = 12, B = 40, X = d => L + d / FULL * (W - L - R), Y = v => T + (1 - v) * (H - T - B);
    c.font = '11px system-ui, sans-serif'; c.lineWidth = 1; c.fillStyle = '#9bb8cd';
    for (let d = 0; d <= 1.101; d += 0.1) { c.strokeStyle = 'rgba(142,213,255,.09)'; c.beginPath(); c.moveTo(X(d), Y(0)); c.lineTo(X(d), Y(1)); c.stroke(); if (Math.round(d * 10) % 2 === 0) { c.textAlign = 'center'; c.fillText(Math.round(d * 100) + '%', X(d), Y(0) + 15); } }
    for (let v = 0; v <= 1; v += 0.25) { c.strokeStyle = 'rgba(142,213,255,.09)'; c.beginPath(); c.moveTo(X(0), Y(v)); c.lineTo(X(FULL), Y(v)); c.stroke(); c.textAlign = 'right'; c.fillText(v * 100 + '%', L - 6, Y(v) + 4); }
    c.textAlign = 'center'; c.fillText(`Dose (% of ${S.rx} Gy). Vertical axis: volume receiving at least that dose`, L + (W - L - R) / 2, H - 7);
    const rows = [];
    for (const t of ['3dcrt', 'imrt', 'vmat']) {
        const p = want(state.site, t); if (!p) continue;
        S.dvh.forEach(([, name, keys], k) => {
            const h = (p.dvh ??= [])[k] ??= dvh(g, p.total, keys); rows.push([t, name, k, h]);
            c.globalAlpha = compare() || t === state.tech ? 1 : 0.28; c.strokeStyle = COLOR[t]; c.lineWidth = k ? 1.9 : 2.6; c.setLineDash(DASH[k]); c.beginPath();
            h.v.forEach((v, i) => { if (i * 0.01 <= FULL) i ? c.lineTo(X(i * 0.01), Y(v)) : c.moveTo(X(0), Y(v)); }); c.stroke();
        });
    }
    c.setLineDash([]); c.globalAlpha = 1;
    const at = crosshair === null ? null : Math.max(0, Math.min(FULL, (crosshair - L) / (W - L - R) * FULL));
    if (at !== null) { c.strokeStyle = 'rgba(237,248,255,.6)'; c.beginPath(); c.moveTo(X(at), Y(0)); c.lineTo(X(at), Y(1)); c.stroke(); }
    const cell = (t, k) => { const r = rows.find(r => r[0] === t && r[2] === k); if (!r) return '…'; const h = r[3]; return at !== null ? `${(h.at(at) * 100).toFixed(0)}%` : k === 0 ? `D95 ${(h.D(0.95) * 100).toFixed(0)}%, max ${(h.max * 100).toFixed(0)}%` : `mean ${(h.mean * S.rx).toFixed(0)} Gy, max ${(h.max * S.rx).toFixed(0)} Gy`; };
    $('dvh-table').innerHTML = `<caption>${at !== null ? `Volume receiving at least ${(at * S.rx).toFixed(0)} Gy (${(at * 100).toFixed(0)}%)` : 'Plan summary. Hover the chart to read volumes at any dose.'}</caption><tr><th></th>${S.dvh.map(d => `<th>${d[1]}</th>`).join('')}</tr>` +
        ['3dcrt', 'imrt', 'vmat'].map(t => `<tr><th style="color:${COLOR[t]}">${TECHS[t].name}</th>${S.dvh.map((_, k) => `<td>${cell(t, k)}</td>`).join('')}</tr>`).join('');
    $('dvh-legend').innerHTML = S.dvh.map((d, k) => `<span><svg width="30" height="8"><path d="M0 4H30" stroke="#edf8ff" stroke-width="2.4" stroke-dasharray="${DASH[k].join(' ')}"/></svg>${d[1]}</span>`).join('');
}

// ── 3D delivery ──────────────────────────────────────────────────────────────
let scene3d = null;
function build3D() {
    const view = createArcView({ stageEl: $('beam-stage'), wash }); if (!view) return null; const { stage } = view;
    stage.onTick(dt => {
        if (compare()) return;
        let g = state.gantry >= 360 ? (state.hold = (state.hold || 0) + dt) > 1.6 ? 0 : 360 : state.gantry + dt * 42;
        if (g < 360) state.hold = 0; setGantry(Math.min(360, g));
    });
    return { stage, update: p => view.update({ site: state.site, grid: grid(state.site), plan: p, gantry: state.gantry, color: p && COLOR[p.tech] }) };
}

// ── Page wiring ──────────────────────────────────────────────────────────────
const PARAMS = {
    '3dcrt': [['Treatment time', '5–10 min', 20, 'var(--col-3d)'], ['Total MU', '~250 MU', 15, 'var(--col-3d)'], ['Beams/arcs', '4 beams', 28, 'var(--col-3d)'], ['OAR sparing', 'Limited', 30, '#f44336']],
    imrt: [['Treatment time', '12–20 min', 75, 'var(--col-imrt)'], ['Total MU', '~900 MU', 70, 'var(--col-imrt)'], ['Beams/arcs', '7 beams', 50, 'var(--col-imrt)'], ['OAR sparing', 'Excellent', 90, '#4caf50']],
    vmat: [['Treatment time', '2–4 min', 12, 'var(--col-vmat)'], ['Total MU', '~450 MU', 35, 'var(--col-vmat)'], ['Beams/arcs', '1–2 arcs', 100, 'var(--col-vmat)'], ['OAR sparing', 'Excellent', 93, '#4caf50']]
};
function setGantry(v) {
    state.gantry = v; $('arc-slider').value = v; $('arc-val').textContent = v >= 360 ? 'All beams' : Math.round(v) + '°';
    const p = plans[state.site + state.tech]; if (p) drawDose($('dose-canvas'), p, delivered(p)); scene3d?.update(p);
}
function refresh() {
    if (compare()) for (const t of ['3dcrt', 'imrt', 'vmat']) { const p = want(state.site, t); drawDose($('dose-' + t), p, p?.total, { labels: false }); }
    else { const p = want(state.site, state.tech); if (!p) { drawDose($('dose-canvas')); scene3d?.update(null); } else setGantry(state.gantry); }
    drawDVH();
    $('plan-status').textContent = ['3dcrt', 'imrt', 'vmat'].every(t => plans[state.site + t]) ? '' : 'Optimising plans…';
}
document.querySelectorAll('.tab-btn').forEach(btn => btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b === btn));
    state.tech = btn.dataset.tech;
    $('main-vis').style.display = compare() ? 'none' : ''; $('compare-vis').style.display = compare() ? '' : 'none';
    document.querySelectorAll('.detail').forEach(d => d.classList.toggle('active', d.id === 'detail-' + state.tech));
    if (!compare()) $('param-bars').innerHTML = PARAMS[state.tech].map(([l, v, w, c]) => `<div class="bar-item"><span>${l}</span><div class="bar-bg"><div class="bar-fill" style="width:${w}%;background:${c}"></div></div><span class="bar-val">${v}</span></div>`).join('');
    state.gantry = 360; state.hold = 0; refresh();
}));
$('arc-slider').addEventListener('input', e => { scene3d?.stage.play(false); setGantry(+e.target.value); });
$('site-sel').addEventListener('change', e => { state.site = e.target.value; $('dvh-site-label').textContent = e.target.selectedOptions[0].textContent; state.gantry = 360; refresh(); });
$('dose-canvas').addEventListener('pointermove', readDose);
$('dvh-canvas').addEventListener('pointermove', e => { crosshair = e.offsetX; drawDVH(); });
$('dvh-canvas').addEventListener('pointerleave', () => { crosshair = null; drawDVH(); });
{ // colour bar, on the same scale as the dose wash
    const c = $('legend-canvas'), g = c.getContext('2d'); c.width = 460; for (let i = 0; i < 460; i++) { const [r, q, b] = colour(i / 460 * FULL); g.fillStyle = `rgb(${r},${q},${b})`; g.fillRect(i, 0, 1, c.height); }
}
let timer; addEventListener('resize', () => { clearTimeout(timer); timer = setTimeout(refresh, 80); });
scene3d = build3D();
document.querySelector('.tab-btn.active').click();
