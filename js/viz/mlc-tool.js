// MLC QA page: inject errors into a simulated picket fence, measure the image, judge it, and practise finding hidden faults.
import { ANGLES, HALF, LEAVES, NO_ERROR, PLAN, edges, judged, profile, randomFault, sagOf } from './mlc-model.js';
import { crisp } from './slice.js';
import { panel } from './stage.js';
import { initMlc3D } from './mlc3d.js';

const $ = id => document.getElementById(id), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), press = (els, on) => els.forEach(b => b.setAttribute('aria-pressed', String(on(b))));
const CYAN = '#1c9fc4', AMBER = '#c98500', FAIL = '#ff7a55', INK = '#edf8ff', DIM = '#9bb8cd', GRID = 'rgba(142,213,255,.1)', FONT = '12px system-ui, sans-serif', BACK = '#07111f';
const signed = (v, n = 2) => { const t = Math.abs(v).toFixed(n); return +t === 0 ? t : (v < 0 ? '−' : '+') + t; }, mm = (v, n) => `${signed(v, n)} mm`;

const state = { mode: 'explore', errors: { ...NO_ERROR, leafError: 1 }, gantry: 0, noise: 1, seed: 1, window: 'pickets', reference: 'axis', tol: 0.5, turn: 0.5, leaf: 30, picket: 3, scale: 5, eye: false, hidden: null, answered: false };
const errors = () => state.mode === 'explore' ? state.errors : state.hidden.errors;
const secret = () => state.mode === 'fault' && !state.answered, blind = () => secret() && state.eye;

// ── Images come from the worker; only the newest request matters ─────────────
const worker = new Worker(new URL('./mlc-worker.js', import.meta.url), { type: 'module' });
let image = null, result = null, runs = null, verdicts = null, stamp = 0, series = 0, busy = false; const want = { image: false, runs: false }, fresh = { image: -1, runs: -1 };
function pump() {
    if (busy) return; const kind = want.image ? 'image' : want.runs ? 'runs' : null; if (!kind) return;
    want[kind] = false; busy = true; worker.postMessage({ kind, stamp, errors: errors(), gantry: state.gantry, noise: state.noise / 100, seed: state.seed });
}
worker.onmessage = ({ data }) => {
    busy = false; if (data.kind === 'image') { image = data.image; result = data.result; paint(); } else runs = data.runs.every(r => r.ok) ? data.runs : null;
    fresh[data.kind] = data.stamp; pump(); draw();
};
worker.onerror = () => { $('verdict').textContent = 'The simulation could not start in this browser.'; };
/** New errors, noise or gantry angle: take the image again. A gantry change alone keeps the four-angle series. */
function shoot(all = true) { stamp++; want.image = true; if (all) { want.runs = true; series = stamp; } document.body.dataset.ready = 'false'; pump(); update3D(); }

// ── Image and leaf errors, sharing one leaf axis ─────────────────────────────
const picture = document.createElement('canvas'), film = $('film-canvas'), chart = $('error-canvas'), close = $('edge-canvas'), sagPlot = $('sag-canvas');
const grey = () => state.window === 'leakage' ? [0.03, 0.17] : [0, 1.15];
function paint() {
    if (!image) return; const { nx, ny, data } = image, [lo, hi] = grey(), g = 255 / (hi - lo); picture.width = nx; picture.height = ny; const c = picture.getContext('2d'), out = c.createImageData(nx, ny), p = new Uint32Array(out.data.buffer);
    for (let j = 0; j < ny; j++) for (let i = 0, a = (ny - 1 - j) * nx, b = j * nx; i < nx; i++) { const v = clamp((data[b + i] - lo) * g, 0, 255) | 0; p[a + i] = 0xff000000 | v << 16 | v << 8 | v; } // +y at the top
    c.putImageData(out, 0, 0);
}
const PAD = { t: 26, b: 38, y: 206 }; // top and bottom margins, and the leaf axis's half length in mm
const axis = H => { const k = (H - PAD.t - PAD.b) / (2 * PAD.y), mid = PAD.t + PAD.y * k; return { k, Y: y => mid - y * k, toLeaf: py => { const y = (mid - py) / k; let best = 0; LEAVES.forEach(([m], i) => { if (Math.abs(m - y) < Math.abs(LEAVES[best][0] - y)) best = i; }); return best; } }; };
const text = (c, t, x, y, align = 'left', colour = INK, font = FONT) => { c.font = font; c.textAlign = align; c.lineWidth = 4; c.lineJoin = 'round'; c.strokeStyle = BACK; c.strokeText(t, x, y); c.fillStyle = colour; c.fillText(t, x, y); };
const seg = (c, x0, y0, x1, y1, colour, width = 1, dash = []) => { c.setLineDash(dash); c.strokeStyle = colour; c.lineWidth = width; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); c.setLineDash([]); };
const MARKS = [1, 10, 20, 30, 40, 50, 60];
let filmView = null, chartView = null;

function drawFilm() {
    const b = crisp(film); if (!b || !image) return; const [c, W, H] = b, A = axis(H), cx = (W + 34) / 2, X = x => cx + x * A.k, w = image.nx * image.pitch * A.k, h = image.ny * image.pitch * A.k; filmView = { ...A, X, toX: px => (px - cx) / A.k };
    c.imageSmoothingQuality = 'high'; c.drawImage(picture, cx - w / 2, A.Y(0) - h / 2, w, h); c.strokeStyle = 'rgba(142,213,255,.25)'; c.strokeRect(cx - w / 2, A.Y(0) - h / 2, w, h);
    const [m, wide] = LEAVES[state.leaf], y = A.Y(m), L = cx - w / 2;
    for (const n of MARKS) text(c, String(n), L - 8, A.Y(LEAVES[n - 1][0]) + 4, 'right', DIM);
    c.save(); c.translate(L - 34, A.Y(0)); c.rotate(-Math.PI / 2); text(c, 'Leaf pair', 0, 0, 'center', DIM); c.restore();
    c.strokeStyle = '#5dd6ff'; c.lineWidth = 1.5; const r = 15 * A.k, x = X(PLAN.pickets[state.picket]), t = Math.max(wide * A.k, 7); c.strokeRect(x - r, y - t / 2 - 1, 2 * r, t + 2); seg(c, L, y, L + 7, y, '#5dd6ff', 2);
    text(c, 'Bank B', L + 4, 16, 'left', DIM); text(c, 'Bank A', L + w - 4, 16, 'right', DIM); text(c, 'Leaf travel, 10 cm', X(0), H - 8, 'center', DIM); seg(c, X(-50), H - 24, X(50), H - 24, DIM, 2);
}
function drawErrors() {
    const b = crisp(chart); if (!b || !verdicts) return; const [c, W, H] = b, A = axis(H), top = Math.max(...['A', 'B'].flatMap(s => verdicts[s].map(q => Math.abs(q.worst)))), R = [1, 1.5, 2, 3, 4, 6, 8].find(v => v >= Math.max(top * 1.12, state.tol * 1.3)) || 10, L = 30, gap = 18, w = (W - L - 10 - gap) / 2, step = R <= 1 ? 0.5 : R <= 2 ? 1 : R <= 4 ? 2 : 4, half = A.Y(-200) - A.Y(200); chartView = { ...A };
    for (const [j, side] of ['B', 'A'].entries()) {
        const x0 = L + j * (w + gap), X = v => x0 + (v + R) / (2 * R) * w, y0 = A.Y(200); c.fillStyle = 'rgba(28,159,196,.12)'; c.fillRect(X(-Math.min(state.tol, R)), y0, X(Math.min(state.tol, R)) - X(-Math.min(state.tol, R)), half);
        for (let v = -Math.floor(R / step) * step; v <= R + 1e-9; v += step) { seg(c, X(v), y0, X(v), y0 + half, v === 0 ? 'rgba(155,184,205,.5)' : GRID); if (Math.abs(v) < R || step === 1) text(c, v === 0 ? '0' : signed(v, step < 1 ? 1 : 0), X(v), H - 22, 'center', DIM); }
        for (const v of [-state.tol, state.tol]) if (state.tol <= R) seg(c, X(v), y0, X(v), y0 + half, CYAN, 1, [4, 4]);
        for (const n of MARKS) { seg(c, x0, A.Y(LEAVES[n - 1][0]), x0 + w, A.Y(LEAVES[n - 1][0]), GRID); if (!j) text(c, String(n), L - 8, A.Y(LEAVES[n - 1][0]) + 4, 'right', DIM); }
        seg(c, x0, A.Y(LEAVES[state.leaf][0]), x0 + w, A.Y(LEAVES[state.leaf][0]), 'rgba(93,214,255,.45)', 5);
        const wrong = []; verdicts[side].forEach((q, i) => { const y = A.Y(LEAVES[i][0]), out = Math.abs(q.worst) > state.tol, col = out ? FAIL : CYAN; seg(c, X(q.min), y, X(q.max), y, col, 2); if (out) { wrong.push(i); c.fillStyle = col; c.beginPath(); c.moveTo(X(q.mean), y - 5); c.lineTo(X(q.mean) + 5, y); c.lineTo(X(q.mean), y + 5); c.lineTo(X(q.mean) - 5, y); c.fill(); } else { c.fillStyle = col; c.beginPath(); c.arc(X(q.mean), y, 2.6, 0, 7); c.fill(); } });
        text(c, `Bank ${side}: ${wrong.length ? `${wrong.length} of 60 fail` : 'all pass'}`, x0 + w / 2, 16, 'center', INK, '600 12px system-ui, sans-serif');
        if (wrong.length && wrong.length < 4) for (const i of wrong) { const q = verdicts[side][i], right = X(q.mean) < x0 + w / 2; text(c, `pair ${i + 1}: ${signed(q.mean)}`, X(q.mean) + (right ? 10 : -10), A.Y(LEAVES[i][0]) - 8, right ? 'left' : 'right'); }
    }
    text(c, 'Error towards bank A (+) or B (−), mm', L + (W - L) / 2, H - 5, 'center', DIM);
}

/** The chosen picket at the chosen leaf: magnified image above, its profile below, on one horizontal axis. */
let edgeHover = null, edgeView = null;
function drawEdge() {
    const b = crisp(close); if (!b || !image || !result) return; const [c, W, H] = b, L = 44, Rt = 12, zoom = Math.round(H * 0.36), x0 = PLAN.pickets[state.picket], reach = 14, X = d => L + (d + reach) / (2 * reach) * (W - L - Rt), k = (W - L - Rt) / (2 * reach), angle = result.ok && !blind() ? result.rotation : 0, m = LEAVES[state.leaf][0];
    const high = zoom / k / 2, P = image.pitch; c.save(); c.beginPath(); c.rect(L, 0, W - L - Rt, zoom); c.clip(); c.imageSmoothingEnabled = false; c.translate(X(0), zoom / 2); c.scale(k / 1, k / 1); c.rotate(angle * Math.PI / 180); const a = angle * Math.PI / 180, ix = x0 * Math.cos(a) - m * Math.sin(a), iy = x0 * Math.sin(a) + m * Math.cos(a); c.drawImage(picture, -ix - image.nx * P / 2, iy - image.ny * P / 2, image.nx * P, image.ny * P); c.restore();
    for (const [y, w] of LEAVES) for (const q of [y - w / 2, y + w / 2]) if (Math.abs(q - m) < high) seg(c, L, zoom / 2 - (q - m) * k, W - Rt, zoom / 2 - (q - m) * k, 'rgba(93,214,255,.3)'); text(c, String(state.leaf + 1), L - 8, zoom / 2 + 4, 'right', INK);
    const T = zoom + 26, B = H - 38, Y = v => B - v / 1.2 * (B - T), step = 0.25, p = profile(image, state.leaf, x0, angle, 14.5, step), V = d => { const t = (d + 14.5) / step, i = clamp(Math.floor(t), 0, p.length - 2); return p[i] + (p[i + 1] - p[i]) * (t - i); };
    for (let v = 0; v <= 1.01; v += 0.5) { seg(c, L, Y(v), W - Rt, Y(v), GRID); text(c, `${v * 100}%`, L - 6, Y(v) + 4, 'right', DIM); } for (let d = -10; d <= 10; d += 5) { seg(c, X(d), T, X(d), B, GRID); text(c, signed(d, 0), X(d), B + 16, 'center', DIM); }
    text(c, 'Distance from the planned picket centre (mm)', (L + W - Rt) / 2, H - 5, 'center', DIM);
    c.strokeStyle = CYAN; c.lineWidth = 2; c.lineJoin = 'round'; c.beginPath(); for (let d = -reach; d <= reach + 1e-9; d += 0.25) d === -reach ? c.moveTo(X(d), Y(V(d))) : c.lineTo(X(d), Y(V(d))); c.stroke();
    for (const e of [-HALF, HALF]) { seg(c, X(e), 0, X(e), zoom, INK, 1.5, [5, 4]); seg(c, X(e), T, X(e), B, INK, 1.5, [5, 4]); } text(c, 'plan', X(HALF) + 6, T + 10, 'left', DIM);
    let note = 'Dashed lines: where the plan puts the edges.';
    if (!blind() && result.ok) {
        const q = edges(profile(image, state.leaf, x0, angle), x0), v = (q.high + q.low) / 2; for (const e of [q.left, q.right]) if (Number.isFinite(e)) { seg(c, X(e - x0), Y(v) - 16, X(e - x0), Y(v) + 16, AMBER, 3); seg(c, X(e - x0), 0, X(e - x0), zoom, AMBER, 2); }
        note = `Pair ${state.leaf + 1}, picket ${state.picket + 1}. Bank B edge ${mm(result.B[state.leaf].all[state.picket])}, bank A edge ${mm(result.A[state.leaf].all[state.picket])} from plan, corrected for blur.`;
    }
    if (edgeHover !== null) { const d = clamp(edgeHover, -reach, reach); seg(c, X(d), T, X(d), B, 'rgba(237,248,255,.5)'); c.fillStyle = CYAN; c.beginPath(); c.arc(X(d), Y(V(d)), 4, 0, 7); c.fill(); text(c, `${signed(d, 1)} mm: ${(V(d) * 100).toFixed(0)}%`, X(d) + (d > 3 ? -8 : 8), Y(V(d)) - 9, d > 3 ? 'right' : 'left'); }
    edgeView = { toX: px => (px - L) / (W - L - Rt) * 2 * reach - reach }; $('edge-title').textContent = `Pair ${state.leaf + 1}, Picket ${state.picket + 1}`; $('edge-note').textContent = note;
}
let sagHover = null;
function drawSag() {
    const b = crisp(sagPlot); if (!b) return; const [c, W, H] = b, L = 46, Rt = 66, T = 14, B = H - 40; if (!runs) { text(c, 'Taking four images…', W / 2, H / 2, 'center', DIM); return; }
    const top = Math.max(...runs.flatMap(r => [Math.abs(r.bankA), Math.abs(r.bankB)])), R = [1, 2, 3, 4, 6].find(v => v >= top * 1.1) || 8, X = g => L + 14 + g / 270 * (W - L - Rt - 14), Y = v => (T + B) / 2 - v / R * (B - T) / 2;
    for (let i = -2; i <= 2; i++) { const v = i * R / 2; seg(c, L, Y(v), W - Rt, Y(v), i ? GRID : 'rgba(155,184,205,.5)'); text(c, i ? signed(v, R / 2 % 1 ? 1 : 0) : '0', L - 7, Y(v) + 4, 'right', DIM); } ANGLES.forEach(g => text(c, `${g}°`, X(g), B + 17, 'center', DIM)); text(c, 'Gantry angle', (L + W - Rt) / 2, H - 6, 'center', DIM); c.save(); c.translate(12, (T + B) / 2); c.rotate(-Math.PI / 2); text(c, 'Bank offset (mm)', 0, 0, 'center', DIM); c.restore();
    const same = Math.abs(Y(runs[3].bankA) - Y(runs[3].bankB)) < 16, high = runs[3].bankA >= runs[3].bankB ? -7 : 7;
    for (const [key, col, dash, name, side] of [['bankA', CYAN, [], 'Bank A', 1], ['bankB', AMBER, [7, 5], 'Bank B', -1]]) { c.strokeStyle = col; c.lineWidth = 2; c.setLineDash(dash); c.beginPath(); runs.forEach((r, i) => i ? c.lineTo(X(ANGLES[i]), Y(r[key])) : c.moveTo(X(ANGLES[i]), Y(r[key]))); c.stroke(); c.setLineDash([]); runs.forEach((r, i) => { c.fillStyle = col; c.strokeStyle = BACK; c.lineWidth = 2; c.beginPath(); if (side > 0) c.arc(X(ANGLES[i]), Y(r[key]), 5, 0, 7); else c.rect(X(ANGLES[i]) - 4.5, Y(r[key]) - 4.5, 9, 9); c.fill(); c.stroke(); }); text(c, name, X(270) + 12, Y(runs[3][key]) + 4 + (same ? side * high : 0)); }
    if (sagHover !== null) { const r = runs[sagHover], x = X(ANGLES[sagHover]); seg(c, x, T, x, B, 'rgba(237,248,255,.5)'); const left = sagHover > 1; text(c, `A ${signed(r.bankA)}`, x + (left ? -9 : 9), T + 12, left ? 'right' : 'left'); text(c, `B ${signed(r.bankB)}`, x + (left ? -9 : 9), T + 28, left ? 'right' : 'left'); }
}

// ── Numbers ──────────────────────────────────────────────────────────────────
const put = rows => rows.map(([k, v, note]) => `<div><dt>${k}</dt><dd>${v}${note ? `<small>${note}</small>` : ''}</dd></div>`).join('');
const put2 = rows => rows.map(r => `<tr>${r.map((v, i) => i ? `<td>${v}</td>` : `<th scope="row">${v}</th>`).join('')}</tr>`).join('');
function drawNumbers() {
    if (!result) return; const v = $('verdict'), why = $('verdict-why'), pill = $('verdict-pill');
    if (!result.ok) { pill.dataset.kind = 'fail'; pill.textContent = 'Not measured'; v.textContent = `Found ${result.found.length} pickets instead of ${PLAN.pickets.length}`; why.textContent = 'Lower the noise or the errors.'; return; }
    const list = ['A', 'B'].flatMap(s => verdicts[s].map((q, i) => ({ ...q, s, i }))), out = list.filter(q => Math.abs(q.worst) > state.tol), worst = list.reduce((a, b) => Math.abs(b.worst) > Math.abs(a.worst) ? b : a), turned = Math.abs(result.rotation) > state.turn, fail = out.length || turned;
    pill.dataset.kind = fail ? 'fail' : 'pass'; pill.textContent = fail ? '✕ Fail' : '✓ Pass';
    v.textContent = out.length ? `${out.length} of 120 leaves are out of tolerance` : turned ? 'The collimator angle is out of tolerance' : 'All 120 leaves are within tolerance';
    const far = `${out.length ? 'Worst' : 'Furthest leaf'}: pair ${worst.i + 1}, bank ${worst.s}, ${mm(worst.worst)} on one picket. Limit ±${state.tol.toFixed(1)} mm.`, lean = `Turned by ${signed(result.rotation)}°. Limit ±${state.turn.toFixed(1)}°.`;
    why.textContent = turned ? (out.length ? `${far} The collimator is out of tolerance too. ${lean}` : `${lean} ${far}`) : far;
    $('result-list').innerHTML = put([['Bank A offset', mm(result.bankA), 'median of 60 leaves'], ['Bank B offset', mm(result.bankB), 'median of 60 leaves'], ['Pickets shifted by', mm(result.shift), 'both banks together'], ['Gap wider by', mm(result.gap), `planned ${(2 * HALF).toFixed(1)} mm in the image`], ['Collimator turned by', `${signed(result.rotation)}°`, turned ? `over the ${state.turn.toFixed(1)}° limit` : `limit ±${state.turn.toFixed(1)}°`], ['Edge blur (80–20%)', `${(result.sigma * 1.683).toFixed(1)} mm`, 'read from the image']]);
    const e = errors(), g = Math.sin(state.gantry * Math.PI / 180), fall = e.sag * g, own = result[e.side][e.leaf - 1].mean - (e.side === 'A' ? result.bankA : result.bankB), sag = runs && fresh.runs >= series ? mm(sagOf(runs)) : '…';
    if (!secret()) $('recovered').innerHTML = put2([[`Pair ${e.leaf}, bank ${e.side}, against its bank`, mm(e.leafError), mm(own)], [`Bank A${fall ? ', with sag' : ''}`, mm(e.bankA + fall), mm(result.bankA)], [`Bank B${fall ? ', with sag' : ''}`, mm(e.bankB + fall), mm(result.bankB)], ['Collimator rotation', `${signed(e.rotation)}°`, `${signed(result.rotation)}°`], ['Sag, from four gantry angles', mm(e.sag), sag]]);
}
function draw() {
    if (!image) return; verdicts = result?.ok ? judged(result, state.reference) : null; const b = blind();
    chart.hidden = b; $('eye-note').hidden = !b; $('numbers').hidden = b; $('sag-card').hidden = b; $('judge').hidden = b; $('recovered-box').hidden = secret();
    drawFilm(); if (!b) { drawErrors(); drawNumbers(); drawSag(); } drawEdge(); document.body.dataset.ready = String(fresh.image === stamp && fresh.runs >= series);
}
let queued = false; const later = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; draw(); }); } };

// ── Reading the pictures ─────────────────────────────────────────────────────
function choose(leaf, picket) { state.leaf = clamp(leaf, 0, 59); if (picket !== undefined) state.picket = clamp(picket, 0, 6); later(); }
const nearest = x => PLAN.pickets.reduce((b, p, i) => Math.abs(p - x) < Math.abs(PLAN.pickets[b] - x) ? i : b, 0);
film.addEventListener('click', e => { if (!filmView) return; const r = film.getBoundingClientRect(); choose(filmView.toLeaf(e.clientY - r.top), nearest(filmView.toX(e.clientX - r.left))); });
chart.addEventListener('click', e => { if (chartView) choose(chartView.toLeaf(e.clientY - chart.getBoundingClientRect().top)); });
for (const el of [film, chart]) el.addEventListener('keydown', e => { const d = { ArrowUp: [1, 0], ArrowDown: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key]; if (d) { e.preventDefault(); choose(state.leaf + d[0], state.picket + d[1]); } });
const read = (i, p) => { const q = i !== null && verdicts && !blind() ? `: bank B ${mm(verdicts.B[i].mean)}, bank A ${mm(verdicts.A[i].mean)}` : ''; $('film-note').textContent = i === null ? $('film-note').dataset.rest : `Pair ${i + 1}${p === undefined ? '' : `, picket ${p + 1}`}${q}.`; };
film.addEventListener('pointermove', e => { if (filmView && e.pointerType === 'mouse') { const r = film.getBoundingClientRect(); read(filmView.toLeaf(e.clientY - r.top), nearest(filmView.toX(e.clientX - r.left))); } }); chart.addEventListener('pointermove', e => { if (chartView && e.pointerType === 'mouse') read(chartView.toLeaf(e.clientY - chart.getBoundingClientRect().top)); });
for (const el of [film, chart]) el.addEventListener('pointerleave', () => read(null)); $('film-note').textContent = $('film-note').dataset.rest;
const edgeAt = v => { edgeHover = v; drawEdge(); }; for (const t of ['pointermove', 'pointerdown']) close.addEventListener(t, e => { if (edgeView) edgeAt(edgeView.toX(e.clientX - close.getBoundingClientRect().left)); });
close.addEventListener('pointerleave', () => edgeAt(null)); close.addEventListener('blur', () => edgeAt(null)); close.addEventListener('keydown', e => { const d = { ArrowLeft: -0.5, ArrowRight: 0.5 }[e.key]; if (d) { e.preventDefault(); edgeAt(clamp((edgeHover ?? 0) + d, -14, 14)); } });
const sagAt = v => { sagHover = v; drawSag(); }; for (const t of ['pointermove', 'pointerdown']) sagPlot.addEventListener(t, e => { const r = sagPlot.getBoundingClientRect(); sagAt(clamp(Math.round((e.clientX - r.left - 60) / (r.width - 126) * 3), 0, 3)); });
sagPlot.addEventListener('pointerleave', () => sagAt(null)); sagPlot.addEventListener('blur', () => sagAt(null)); sagPlot.addEventListener('keydown', e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); sagAt(clamp((sagHover ?? (d > 0 ? -1 : 4)) + d, 0, 3)); } });

// ── Controls ─────────────────────────────────────────────────────────────────
const setErrors = part => { Object.assign(state.errors, part); press(presets, () => false); shoot(); };
const inject = panel($('inject')), S = {
    leaf: inject.slider('Leaf pair', { min: 1, max: 60, value: 31, format: v => v }, v => { state.leaf = v - 1; setErrors({ leaf: v }); }), side: inject.choice('Bank of that leaf', { B: 'Bank B', A: 'Bank A' }, 'A', v => setErrors({ side: v })),
    leafError: inject.slider('That leaf is off by', { min: -3, max: 3, step: 0.1, value: 1, format: v => mm(v, 1) }, v => setErrors({ leafError: v })),
    bankB: inject.slider('Whole bank B is off by', { min: -2, max: 2, step: 0.1, value: 0, format: v => mm(v, 1) }, v => setErrors({ bankB: v })), bankA: inject.slider('Whole bank A is off by', { min: -2, max: 2, step: 0.1, value: 0, format: v => mm(v, 1) }, v => setErrors({ bankA: v })),
    sag: inject.slider('Sag with the gantry at 90°', { min: 0, max: 2, step: 0.1, value: 0, format: v => `${v.toFixed(1)} mm` }, v => setErrors({ sag: v })), rotation: inject.slider('Collimator turned by', { min: -2, max: 2, step: 0.1, value: 0, format: v => `${signed(v, 1)}°` }, v => setErrors({ rotation: v }))
};
const PRESETS = { none: {}, leaf: { leafError: 1 }, bank: { bankA: 1 }, gap: { bankA: 0.4, bankB: -0.4 }, sag: { sag: 1 }, rotation: { rotation: 0.8 } }, presets = [...document.querySelectorAll('[data-preset]')];
const syncErrors = () => { for (const [k, c] of Object.entries(S)) c.set(state.errors[k]); };
presets.forEach(b => b.addEventListener('click', () => { const k = b.dataset.preset; state.errors = { ...NO_ERROR, leaf: state.errors.leaf, side: state.errors.side, ...PRESETS[k] }; if (k === 'leaf') state.leaf = state.errors.leaf - 1; if (k === 'sag' && state.gantry !== 90) { state.gantry = 90; angle.set('90'); } syncErrors(); shoot(); press(presets, q => q === b); }));

const imaging = panel($('imaging')), angle = imaging.choice('Gantry angle', Object.fromEntries(ANGLES.map(a => [a, `${a}°`])), '0', v => { state.gantry = +v; shoot(false); });
imaging.slider('Image noise', { min: 0, max: 5, step: 0.5, value: 1, format: v => `${v}%` }, v => { state.noise = v; shoot(); });
imaging.choice('Brightness set for', { pickets: 'Pickets', leakage: 'Leakage between leaves' }, 'pickets', v => { state.window = v; paint(); later(); });
$('again').addEventListener('click', () => { state.seed++; shoot(); });

const judge = panel($('judge')), limits = [...document.querySelectorAll('[data-limits]')], syncLimits = () => { press(limits, b => b.dataset.limits === `${state.tol},${state.turn}`); later(); };
judge.choice('Compare each leaf with', { axis: 'The beam axis', leaves: 'The rest of its bank' }, 'axis', v => { state.reference = v; later(); });
const tol = judge.slider('Leaf position limit', { min: 0.1, max: 2, step: 0.1, value: 0.5, format: v => `±${v.toFixed(1)} mm` }, v => { state.tol = v; syncLimits(); }), turn = judge.slider('Collimator angle limit', { min: 0.1, max: 2, step: 0.1, value: 0.5, format: v => `±${v.toFixed(1)}°` }, v => { state.turn = v; syncLimits(); });
$('judge').append($('limit-chips')); limits.forEach(b => b.addEventListener('click', () => { [state.tol, state.turn] = b.dataset.limits.split(',').map(Number); tol.set(state.tol); turn.set(state.turn); syncLimits(); }));

// ── Find the fault ───────────────────────────────────────────────────────────
const answer = { kind: null, leaf: 30, side: 'A', size: 1 }, tally = { right: 0, seen: 0 }, KINDS = { none: 'Nothing is wrong', leaf: 'One leaf', bank: 'One whole bank', sag: 'Sag', rotation: 'Collimator angle' };
const quiz = panel($('quiz')), kindChoice = quiz.choice('What is wrong?', KINDS, '', v => { answer.kind = v; syncQuiz(); }), quizLeaf = quiz.slider('Leaf pair', { min: 1, max: 60, value: 30, format: v => v }, v => { answer.leaf = v; choose(v - 1); }), quizSide = quiz.choice('Bank', { B: 'Bank B', A: 'Bank A' }, 'A', v => { answer.side = v; }), quizSize = quiz.slider('How far off?', { min: 0.1, max: 3, step: 0.1, value: 1, format: v => `${v.toFixed(1)} ${answer.kind === 'rotation' ? '°' : 'mm'}` }, v => { answer.size = v; });
function syncQuiz() { const k = answer.kind; quizLeaf.el.hidden = k !== 'leaf'; quizSide.el.hidden = k !== 'leaf' && k !== 'bank'; quizSize.el.hidden = !k || k === 'none'; quizSize.refresh(); $('check').disabled = !k || state.answered; }
const truth = ({ kind, errors: e }) => { const away = v => `${Math.abs(v).toFixed(1)} mm towards bank ${v > 0 ? 'A' : 'B'}`; return { none: 'Nothing was wrong with this one.', leaf: `Pair ${e.leaf} in bank ${e.side} was ${away(e.leafError)}.`, bank: `All of bank ${e.bankA ? 'A' : 'B'} was ${away(e.bankA || e.bankB)}.`, sag: `Both banks sagged by ${e.sag.toFixed(1)} mm with the gantry on its side.`, rotation: `The collimator was turned by ${Math.abs(e.rotation).toFixed(1)}° ${e.rotation > 0 ? 'anticlockwise' : 'clockwise'}.` }[kind]; };
const CLUE = { none: 'Every leaf stays inside a few hundredths of a millimetre, and nothing changes with the gantry angle.', leaf: 'One mark stands clear of its bank, and the same notch shows in all seven pickets.', bank: 'One bank’s marks move together while the other stays put, so every picket is wider or narrower. It is the same at all four gantry angles, which rules out sag. Compared with the rest of its bank, every leaf looks fine.', sag: 'Nothing shows at 0° or 180°. At 90° and 270° both banks move the same way, towards the floor, and the picket width does not change.', rotation: 'The pickets lean: their centres drift steadily from leaf 1 to leaf 60. The leaves are fine once the lean is taken out.' };
$('check').addEventListener('click', () => {
    const { kind, errors: e } = state.hidden, right = answer.kind === kind, size = Math.abs(e.leafError || e.bankA || e.bankB || e.sag || e.rotation), notes = []; state.answered = true; tally.seen++; if (right) tally.right++;
    if (right && kind === 'leaf') notes.push(answer.leaf === e.leaf && answer.side === e.side ? 'You picked the right leaf.' : `You picked pair ${answer.leaf} in bank ${answer.side}.`); if (right && kind === 'bank') notes.push(answer.side === (e.bankA ? 'A' : 'B') ? 'You picked the right bank.' : 'You picked the other bank.');
    if (right && kind !== 'none') { const d = Math.abs(answer.size - size); notes.push(d < 0.25 ? 'Your size is close.' : `Your size was off by ${d.toFixed(1)} ${kind === 'rotation' ? 'degrees' : 'mm'}.`); }
    const f = $('feedback'); f.hidden = false; f.dataset.kind = right ? 'pass' : 'fail'; f.innerHTML = `<strong>${right ? '✓ Right.' : `✕ Not this time. You answered “${KINDS[answer.kind].toLowerCase()}”.`}</strong> ${truth(state.hidden)} ${notes.join(' ')}<br>${CLUE[kind]}`;
    $('tally').textContent = `${tally.right} of ${tally.seen} right`; if (kind === 'leaf') state.leaf = e.leaf - 1; syncQuiz(); update3D(); later();
});
function nextFault() { state.hidden = randomFault(); state.answered = false; state.seed++; state.gantry = 0; angle.set('0'); answer.kind = null; kindChoice.set(''); state.leaf = 30; $('feedback').hidden = true; syncQuiz(); shoot(); }
$('next').addEventListener('click', nextFault);
panel($('help')).choice('How do you want to look?', { analysis: 'With the analysis', eye: 'By eye only' }, 'analysis', v => { state.eye = v === 'eye'; later(); });
panel($('mode')).choice('What do you want to do?', { explore: 'Put errors in and watch', fault: 'Find a hidden fault' }, 'explore', v => { state.mode = v; $('inject-card').hidden = v === 'fault'; $('fault-card').hidden = v !== 'fault'; if (v === 'fault') nextFault(); else shoot(); });

// ── 3D ───────────────────────────────────────────────────────────────────────
const three = initMlc3D({ stageEl: $('stage') }); if (!three) $('stage-options').hidden = true;
let wait = 0; function update3D() { clearTimeout(wait); wait = setTimeout(() => { three?.update({ errors: secret() ? null : errors(), gantry: state.gantry, scale: state.scale }); $('stage-hidden').hidden = !three || !secret(); }, 30); }
const looks = [...document.querySelectorAll('[data-look]')]; looks.forEach(b => b.addEventListener('click', () => { three?.look(b.dataset.look); press(looks, q => q === b); }));
$('scale').addEventListener('input', e => { state.scale = +e.target.value; $('scale-value').textContent = `× ${state.scale}`; update3D(); });

press(presets, b => b.dataset.preset === 'leaf'); syncLimits(); syncQuiz(); new ResizeObserver(later).observe($('film-canvas').parentElement); shoot();
