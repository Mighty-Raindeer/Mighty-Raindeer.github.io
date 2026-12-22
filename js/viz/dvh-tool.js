// DVH analysis page: curves, a draggable dose/volume readout and the dose slice, for plans computed by planner.js.
import { SITES, TECHS, PITCH, buildGrid } from './planner.js';
import { SUB, analyse, constraints, metric } from './dvh-stats.js';
import { FULL, LUT, contour, crisp, drawStructures } from './slice.js';

const $ = id => document.getElementById(id);
const state = { site: 'prostate', a: 'imrt', b: '3dcrt', units: 'relative', key: 'rectum', dose: 50, length: 1, show: 'a' };
const reduced = matchMedia('(pointer: coarse)').matches;

// ── Plans, calculated in a worker ────────────────────────────────────────────
const grids = {}, plans = {}, asked = {};
const grid = site => grids[site] ??= buildGrid(site);
const worker = new Worker(new URL('./planner-worker.js', import.meta.url), { type: 'module' });
worker.onmessage = ({ data }) => { plans[data.site + data.tech] = analyse(grid(data.site), data.plan.total); refresh(); };
worker.onerror = () => { $('plan-status').textContent = 'The dose calculation could not start in this browser.'; };
function plan(tech) {
    if (tech === 'none') return null;
    const k = state.site + tech; if (!plans[k] && !asked[k]) { asked[k] = true; worker.postMessage({ site: state.site, tech }); }
    return plans[k] || null;
}
/** The plans on show, solid curves first. */
const shown = () => [['a', state.a, plan(state.a)], ['b', state.b, plan(state.b)]].filter(p => p[2]);
const chosen = p => p.list.find(s => s.key === state.key);
const lead = () => shown()[0]?.[2]; // the plan the handles follow
const cc = h => h.area * state.length;
const volume = (h, v) => state.units === 'relative' ? `${(v * 100).toFixed(1)}%` : `${(v * cc(h)).toFixed(2)} cc`;

// ── Curves ───────────────────────────────────────────────────────────────────
const nice = x => { const p = 10 ** Math.floor(Math.log10(x)); return [1, 2, 2.5, 5, 10].map(m => m * p).find(v => v >= x * 0.999); };
let plot = null, drag = null;
function drawCurves() {
    const canvas = $('dvh-canvas'), b = crisp(canvas); if (!b) return;
    const [c, W, H] = b, L = 52, R = 16, T = 14, B = 44, list = shown(), S = SITES[state.site];
    const top = Math.ceil(Math.max(S.rx * 1.1, ...list.flatMap(p => p[2].list.map(s => s.h.max))) / 5) * 5;
    const full = state.units === 'relative' ? 100 : Math.max(1e-6, ...list.flatMap(p => p[2].list.map(s => cc(s.h)))), yStep = nice(full / 5), yMax = state.units === 'relative' ? 100 : Math.ceil(full / yStep - 1e-9) * yStep;
    const X = d => L + d / top * (W - L - R), Y = v => T + (1 - v / yMax) * (H - T - B);
    plot = { L, R, T, B, W, H, top, yMax, X, Y };
    c.font = '12px system-ui, sans-serif'; c.lineWidth = 1;
    const xStep = W < 480 ? 20 : 10; c.textAlign = 'center';
    for (let d = 0; d <= top; d += xStep) { c.strokeStyle = 'rgba(142,213,255,.1)'; c.beginPath(); c.moveTo(X(d), T); c.lineTo(X(d), Y(0)); c.stroke(); c.fillStyle = '#9bb8cd'; c.fillText(d, X(d), Y(0) + 17); }
    c.textAlign = 'right';
    for (let i = 0; i * yStep <= yMax + 1e-9; i++) { const v = i * yStep; c.strokeStyle = 'rgba(142,213,255,.1)'; c.beginPath(); c.moveTo(L, Y(v)); c.lineTo(W - R, Y(v)); c.stroke(); c.fillStyle = '#9bb8cd'; c.fillText(+v.toFixed(2), L - 8, Y(v) + 4); }
    c.textAlign = 'center'; c.fillText('Dose (Gy)', (L + W - R) / 2, H - 8);
    c.save(); c.translate(13, (T + H - B) / 2); c.rotate(-Math.PI / 2); c.fillText(state.units === 'relative' ? 'Volume (%)' : 'Volume (cc)', 0, 0); c.restore();
    // Prescription
    c.setLineDash([2, 4]); c.strokeStyle = 'rgba(237,248,255,.45)'; c.beginPath(); c.moveTo(X(S.rx), T); c.lineTo(X(S.rx), Y(0)); c.stroke(); c.setLineDash([]);
    c.textAlign = 'right'; c.fillStyle = '#b9d1e1'; c.fillText(`Rx ${S.rx} Gy`, X(S.rx) - 5, T + (H - T - B) * 0.42);
    if (!list.length) { c.textAlign = 'center'; c.fillText('Optimising plans…', (L + W - R) / 2, (T + H - B) / 2); return; }

    for (const [slot, , p] of list) for (const s of p.list) {
        const on = s.key === state.key, k = state.units === 'relative' ? 100 : cc(s.h);
        c.strokeStyle = s.color; c.lineWidth = on ? 3 : 1.8; c.globalAlpha = on ? 1 : 0.7; c.setLineDash(slot === 'b' ? [7, 5] : []);
        c.beginPath(); c.moveTo(X(0), Y(k)); for (let d = 0.25; d <= top; d += 0.25) c.lineTo(X(d), Y(s.h.V(d) * k)); c.stroke();
    }
    c.setLineDash([]); c.globalAlpha = 1;
    // Readout lines and handles, meeting on the selected curve
    const s = chosen(lead()), v = s.h.V(state.dose), k = state.units === 'relative' ? 100 : cc(s.h), x = X(state.dose), y = Y(v * k);
    c.strokeStyle = '#edf8ff'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(x, T); c.lineTo(x, Y(0)); c.moveTo(L, y); c.lineTo(x, y); c.stroke();
    c.fillStyle = '#edf8ff'; for (const q of [[x, Y(0), -8, 11, 8, 11], [L, y, -11, -8, -11, 8]]) { c.beginPath(); c.moveTo(q[0], q[1]); c.lineTo(q[0] + q[2], q[1] + q[3]); c.lineTo(q[0] + q[4], q[1] + q[5]); c.fill(); }
    c.beginPath(); c.arc(x, y, 5.5, 0, 7); c.fillStyle = s.color; c.fill(); c.lineWidth = 2; c.stroke();
    const text = `${s.name}: V${+state.dose.toFixed(1)} Gy = ${volume(s.h, v)}`; c.font = '600 12px system-ui, sans-serif';
    const w = c.measureText(text).width + 14, tx = Math.max(L + 4, Math.min(W - R - w, x + 12)), ty = Math.max(T + 2, Math.min(Y(0) - 48, y - 32));
    c.fillStyle = 'rgba(7,17,31,.88)'; c.fillRect(tx, ty, w, 23); c.fillStyle = '#edf8ff'; c.textAlign = 'left'; c.fillText(text, tx + 7, ty + 16);
    canvas.setAttribute('aria-valuenow', state.dose.toFixed(1)); canvas.setAttribute('aria-valuemax', top); canvas.setAttribute('aria-valuetext', text);
}

// ── Slice ────────────────────────────────────────────────────────────────────
const wash = document.createElement('canvas');
let view = null;
function drawSlice() {
    const b = crisp($('slice-canvas')); if (!b) return;
    const [c, W, H] = b, g = grid(state.site), S = g.S, k = Math.min(W / (2 * S.body[0] + 2.4), H / (2 * S.body[1] + 3)), X = x => W / 2 + x * k, Y = y => H / 2 + 4 + y * k;
    view = { k, W, H };
    const other = state.show === 'a' ? 'b' : 'a', now = shown().find(p => p[0] === state.show) || shown()[0], ghost = shown().find(p => p[0] === other && p !== now);
    const body = () => { c.beginPath(); c.ellipse(X(0), Y(0), S.body[0] * k, S.body[1] * k, 0, 0, 7); };
    c.fillStyle = '#12263b'; body(); c.fill();
    if (now) {
        const p = now[2], im = new ImageData(p.w, p.h), px = new Uint32Array(im.data.buffer);
        for (let i = 0; i < px.length; i++) { const d = p.map[i]; if (d >= state.dose) px[i] = LUT[Math.min(299, d / p.rx * 200 | 0)] | 0xf0000000; } // NaN is never >= anything
        wash.width = p.w; wash.height = p.h; wash.getContext('2d').putImageData(im, 0, 0);
        // Sample (0,0) sits on the first voxel centre, so shift by half a sample
        c.save(); body(); c.clip(); c.imageSmoothingEnabled = false;
        c.drawImage(wash, X(-(g.nx - 1) / 2 * PITCH - PITCH / SUB / 2), Y(-(g.ny - 1) / 2 * PITCH - PITCH / SUB / 2), g.nx * PITCH * k, g.ny * PITCH * k); c.restore();
        const edge = (q, dashed, col) => {
            // Contour pieces arrive unjoined, so a dash is made by leaving out every third one along the line
            const gap = (a, e, d, f) => dashed && ((Math.round((Math.abs(d - a) > Math.abs(f - e) ? a + d : e + f) / 2 / PITCH - 0.5) % 3) + 3) % 3 === 0;
            c.strokeStyle = col; c.lineWidth = 1.8; c.beginPath();
            contour(g, (x, y) => { const v = q.map[Math.round((y / PITCH + (g.ny - 1) / 2) * SUB) * q.w + Math.round((x / PITCH + (g.nx - 1) / 2) * SUB)]; return v >= 0 ? v : 0; }, state.dose, (a, e, d, f) => { if (g.body(a * 1.01, e * 1.01) && !gap(a, e, d, f)) { c.moveTo(X(a), Y(e)); c.lineTo(X(d), Y(f)); } });
            c.stroke();
        };
        if (ghost) edge(ghost[2], true, '#ffffff');
        else edge(p, false, 'rgba(255,255,255,.7)');
    }
    c.strokeStyle = 'rgba(255,255,255,.5)'; c.lineWidth = 1.4; body(); c.stroke();
    drawStructures(c, g, W, H, X, Y, { strong: now ? chosen(now[2]).keys : null });
    if (!now) { $('slice-note').textContent = 'Optimising plans…'; return; }
    const s = chosen(now[2]), v = s.h.V(state.dose);
    $('slice-note').textContent = `${TECHS[now[1]].name}: ${(v * 100).toFixed(1)}% of ${s.name.toLowerCase() === 'ptv' ? 'the PTV' : 'the ' + s.name.toLowerCase()} is coloured, so it gets at least ${state.dose.toFixed(1)} Gy.` + (ghost ? ` Dashed white: the same dose in ${TECHS[ghost[1]].name}.` : '');
}

// ── Legend, statistics and constraints ───────────────────────────────────────
const both = f => shown().map(([, t, p]) => `<td>${f(p, t)}</td>`).join('');
const heads = () => shown().map(([slot, t]) => `<th scope="col">${TECHS[t].name}${shown().length > 1 ? (slot === 'a' ? ' (solid)' : ' (dashed)') : ''}</th>`).join('');
function drawLegend() {
    const p = lead(); if (!p) { $('dvh-legend').innerHTML = ''; return; }
    if ($('dvh-legend').dataset.for !== state.site) {
        $('dvh-legend').dataset.for = state.site; $('dvh-legend').innerHTML = '';
        for (const s of p.list) { const e = document.createElement('button'); e.type = 'button'; e.className = 'legend-item'; e.dataset.key = s.key; e.innerHTML = `<span class="legend-color" style="background:${s.color}"></span><span class="legend-label">${s.name}</span><span class="legend-value"></span>`; e.addEventListener('click', () => select(s.key)); $('dvh-legend').append(e); }
    }
    for (const e of $('dvh-legend').children) {
        e.setAttribute('aria-pressed', String(e.dataset.key === state.key));
        e.lastChild.textContent = shown().map(([, , q]) => { const h = q.list.find(s => s.key === e.dataset.key).h; return volume(h, h.V(state.dose)); }).join(' vs ');
    }
    $('legend-title').textContent = `Volume receiving at least ${state.dose.toFixed(1)} Gy`;
}
function drawTables() {
    const p = lead(); if (!p) return;
    const gy = x => `${x.toFixed(1)} Gy`;
    $('structure-stats-container').innerHTML = p.list.map(s => {
        const h = q => q.list.find(o => o.key === s.key).h, rows = [
            [`Volume in a ${state.length} cm slab`, q => `${cc(h(q)).toFixed(1)} cc`], ['Mean dose', q => gy(h(q).mean)], ['Maximum', q => gy(h(q).max)], ['D0.03cc', q => gy(h(q).Dcc(0.03, state.length))],
            ['D2', q => gy(h(q).D(0.02))], ['D95', q => gy(h(q).D(0.95))], ['D98', q => gy(h(q).D(0.98))], ['V20', q => `${(h(q).V(20) * 100).toFixed(1)}%`],
            ...(s.key === 'ptv' ? [['Conformity index (CI)', q => q.ci.toFixed(2)], ['Homogeneity index (HI)', q => q.hi.toFixed(3)]] : [])];
        return `<div class="structure-stats"><div class="structure-header"><span class="structure-name">${s.name}</span><div class="structure-color" style="background:${s.color}"></div></div><table><tr><th></th>${heads()}</tr>${rows.map(([n, f]) => `<tr><th scope="row">${n}</th>${both(f)}</tr>`).join('')}</table></div>`;
    }).join('');
    const lists = shown().map(q => constraints(q[2]));
    $('constraints-head').innerHTML = `<th>Structure</th><th>Constraint</th><th>Goal</th>${heads()}`;
    $('constraints-tbody').innerHTML = lists[0].map((r, i) => `<tr><td>${r.structure}</td><td>${r.name}</td><td>${r.op} ${+r.limit.toFixed(1)}${r.unit}</td>${lists.map(l => `<td>${l[i].value.toFixed(1)}${r.unit} <span class="constraint-status constraint-${l[i].status}">${l[i].status.toUpperCase()}</span></td>`).join('')}</tr>`).join('');
    $('constraint-note').hidden = state.site === 'prostate';
}

// ── Updating ─────────────────────────────────────────────────────────────────
let queued = false;
function moved() { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; drawCurves(); drawSlice(); drawLegend(); }); } }
function refresh() {
    const wait = [state.a, state.b].some(t => t !== 'none' && !plans[state.site + t]); $('plan-status').textContent = wait ? 'Optimising plans…' : '';
    const two = shown().length > 1; $('slice-plan').hidden = !two;
    if (two) document.querySelectorAll('#slice-plan button').forEach(b => { b.textContent = TECHS[state[b.dataset.slot]].name; b.setAttribute('aria-pressed', String(b.dataset.slot === state.show)); });
    drawTables(); moved();
}
function setDose(d) { state.dose = Math.max(0, Math.min(plot?.top ?? 90, d)); moved(); }
function setVolume(v) { const p = lead(); if (p) setDose(chosen(p).h.D(Math.max(0, Math.min(1, v)))); }
function select(key) { state.key = key; $('structure-select').value = key; moved(); }

const canvas = $('dvh-canvas');
const at = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
const toDose = x => (x - plot.L) / (plot.W - plot.L - plot.R) * plot.top;
const toVolume = y => { const h = chosen(lead()).h; return (1 - (y - plot.T) / (plot.H - plot.T - plot.B)) * plot.yMax / (state.units === 'relative' ? 100 : cc(h)); };
/** The volume line is only grabbed by its handle or close to the line itself; anywhere else moves the dose line. */
function grabbed(x, y) {
    const h = chosen(lead()).h, ly = plot.Y(h.V(state.dose) * (state.units === 'relative' ? 100 : cc(h))), lx = plot.X(state.dose), near = reduced ? 18 : 9;
    return Math.abs(y - ly) < near && x < lx - near ? 'volume' : 'dose';
}
canvas.addEventListener('pointerdown', e => { if (!lead() || e.button) return; const [x, y] = at(e); drag = grabbed(x, y); canvas.setPointerCapture(e.pointerId); if (drag === 'dose') setDose(toDose(x)); });
canvas.addEventListener('pointermove', e => { if (!lead() || !plot) return; const [x, y] = at(e); if (!drag) canvas.style.cursor = grabbed(x, y) === 'volume' ? 'ns-resize' : 'ew-resize'; else if (drag === 'dose') setDose(toDose(x)); else setVolume(toVolume(y)); });
for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, () => { drag = null; });
canvas.addEventListener('keydown', e => {
    if (!lead()) return; const big = e.shiftKey ? 10 : 1, v = chosen(lead()).h.V(state.dose);
    const act = { ArrowLeft: () => setDose(state.dose - 0.5 * big), ArrowRight: () => setDose(state.dose + 0.5 * big), ArrowUp: () => setVolume(v + 0.01 * big), ArrowDown: () => setVolume(v - 0.01 * big) }[e.key];
    if (act) { e.preventDefault(); act(); }
});
$('slice-canvas').addEventListener('click', e => { // pick the dose under the pointer
    const now = shown().find(p => p[0] === state.show) || shown()[0]; if (!now) return;
    const g = grid(state.site), p = now[2], x = (e.offsetX - view.W / 2) / view.k, y = (e.offsetY - view.H / 2 - 4) / view.k;
    const d = p.map[Math.round((y / PITCH + (g.ny - 1) / 2) * SUB) * p.w + Math.round((x / PITCH + (g.nx - 1) / 2) * SUB)]; if (g.body(x, y) && d >= 0) setDose(d);
});

// ── Controls ─────────────────────────────────────────────────────────────────
function fillStructures() {
    const list = { prostate: [['ptv', 'PTV'], ['rectum', 'Rectum'], ['bladder', 'Bladder'], ['femoral', 'Femoral Heads']], headneck: [['ptv', 'PTV'], ['parotid', 'Parotids'], ['cord', 'Spinal Cord']] }[state.site];
    $('structure-select').innerHTML = list.map(([k, n]) => `<option value="${k}">${n}</option>`).join('');
}
$('site-select').addEventListener('change', e => { state.site = e.target.value; fillStructures(); state.dose = state.site === 'prostate' ? 50 : 26; select(state.site === 'prostate' ? 'rectum' : 'parotid'); $('query-result').textContent = ''; refresh(); });
$('plan-a').addEventListener('change', e => { state.a = e.target.value; if (state.a === state.b) $('plan-b').value = state.b = 'none'; refresh(); });
$('plan-b').addEventListener('change', e => { state.b = e.target.value; if (state.a === state.b) $('plan-b').value = state.b = 'none'; refresh(); });
document.querySelectorAll('[data-units]').forEach(b => b.addEventListener('click', () => { state.units = b.dataset.units; document.querySelectorAll('[data-units]').forEach(o => { o.classList.toggle('active', o === b); o.setAttribute('aria-pressed', String(o === b)); }); moved(); }));
document.querySelectorAll('#slice-plan button').forEach(b => b.addEventListener('click', () => { state.show = b.dataset.slot; refresh(); }));
$('slab-length').addEventListener('input', e => { const v = +e.target.value; if (v >= 0.1 && v <= 30) { state.length = v; drawTables(); moved(); } });
$('structure-select').addEventListener('change', e => select(e.target.value));

const unit = () => { $('query-unit').textContent = $('query-type').value === 'd-at-v' ? '%' : 'Gy'; };
$('query-type').addEventListener('change', () => { $('query-value').value = $('query-type').value === 'd-at-v' ? 95 : 70; $('query-result').textContent = ''; unit(); });
$('query-run').addEventListener('click', () => {
    const p = lead(), out = $('query-result'), raw = $('query-value').value, x = +raw, dx = $('query-type').value === 'd-at-v'; if (!p) return;
    if (raw === '' || !(x >= 0) || (dx && x > 100)) { out.textContent = dx ? 'Enter a volume from 0 to 100%' : 'Enter a dose of 0 Gy or more'; return; }
    out.textContent = shown().map(([, t, q]) => { const h = chosen(q).h; return `${TECHS[t].name}: ` + (dx ? `D${x} = ${metric(h, 'D' + x).toFixed(1)} Gy` : `V${x} = ${metric(h, 'V' + x).toFixed(1)}%`); }).join('   ');
    dx ? setVolume(x / 100) : setDose(x);
});
$('export').addEventListener('click', () => {
    if (!lead()) return;
    let csv = 'Structure,Dose (Gy),Volume (%),Plan,Volume (cc),Slab length (cm)\n';
    for (const [, t, p] of shown()) for (const s of p.list) for (let i = 0; ; i++) { // 0.5 Gy steps, down to zero volume
        const d = i / 2, v = s.h.V(d); csv += `${s.name},${d.toFixed(1)},${(v * 100).toFixed(2)},${TECHS[t].name},${(v * cc(s.h)).toFixed(3)},${state.length}\n`; if (!v) break;
    }
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), download: `dvh_${state.site}.csv` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
{ // colour scale, matching the slice
    const c = $('slice-scale'), g = c.getContext('2d'); c.width = 300; c.height = 1; const im = g.createImageData(300, 1), px = new Uint32Array(im.data.buffer); for (let i = 0; i < 300; i++) px[i] = LUT[Math.min(299, i / 300 * FULL * 200 | 0)] | 0xff000000; g.putImageData(im, 0, 0);
}
new ResizeObserver(moved).observe(canvas); new ResizeObserver(moved).observe($('slice-canvas'));
fillStructures(); select(state.key); unit(); refresh();
