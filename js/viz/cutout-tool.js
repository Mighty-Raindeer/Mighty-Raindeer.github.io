// Electron cutout page: shape editor, sector integration, the two charts and the 3D view.
import { CIRCLES, CHECK_3X10 } from './cutout-data.js';
import { FINE, STEP, area, beam, circularFunction, circularTable, clearance, depthDose, depthStats, equilibriumRadius, equivalentRadius, inside, integrate, rays, rectangle, sectorValue, selfCrossing, widestPoint } from './cutout-model.js';
import { crisp } from './slice.js';
import { panel } from './stage.js';
import { initCutout3D } from './cutout3d.js';

const $ = id => document.getElementById(id), TAU = 2 * Math.PI, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const CYAN = '#1c9fc4', AMBER = '#c98500', GREEN = '#2f9e63', INK = '#edf8ff', DIM = '#9bb8cd', GRID = 'rgba(142,213,255,.1)', FONT = '12px system-ui, sans-serif';
const coarse = matchMedia('(pointer: coarse)').matches;

// ── State ────────────────────────────────────────────────────────────────────
const blob = f => Array.from({ length: 36 }, (_, i) => { const t = i / 36 * TAU, r = f(t); return [r * Math.cos(t), r * Math.sin(t)]; });
const arc = (r, a, b, n) => Array.from({ length: n }, (_, i) => { const t = a + (b - a) * i / (n - 1); return [r * Math.cos(t), r * Math.sin(t)]; });
const PRESETS = {
    kidney: ['Kidney', blob(t => 2.6 + 0.7 * Math.cos(2 * t) - 0.55 * Math.sin(t) - 0.35 * Math.sin(3 * t))],
    crescent: ['Crescent', [...arc(3.6, -2, 2, 20), ...arc(2.2, 2, -2, 14).map(([x, y]) => [x - 0.7, y])].map(([x, y]) => [x - 1, y])],
    scar: ['Scar strip', [[-4.6, -1.9], [-2.2, -0.6], [0, -0.1], [2.3, -0.5], [4.4, -1.7], [4.8, -0.5], [2.6, 1.1], [0, 1.6], [-2.5, 1], [-5, -0.6]]]
};
const state = { type: 'circle', applicator: 15, energy: 9, ssd: 100, r: 1.5, w: 3, h: 10, x: 0, y: 0, pts: PRESETS.kidney[1], sectors: 36, start: 0, point: [0, 0], drawing: false };
const edited = {}; // values the reader typed, by setup
const half = () => state.applicator / 2, key = () => `${state.applicator}|${state.energy}|${state.ssd}`;
const energies = () => Object.keys(CIRCLES[state.applicator]).filter(k => k !== 'radii').map(Number);

function shape() {
    if (state.type === 'circle') return { type: 'circle', x: state.x, y: state.y, r: state.r };
    if (state.type === 'rectangle') return rectangle(state.w, state.h, state.x, state.y);
    return { type: 'polygon', pts: state.pts };
}
const table = () => { const t = circularTable(state.applicator, state.energy, state.ssd), e = edited[key()]; return e ? { ...t, values: e, source: 'yours' } : t; };

let R = null; // everything calculated for the current state
function calculate() {
    const s = shape(), T = table(), f = circularFunction(T.radii, T.values), fine = rays(s, state.point), coarseSet = rays(s, state.point, state.sectors, state.start * Math.PI / 180);
    const rmax = T.radii[T.radii.length - 1], open = T.values[T.values.length - 1], of = integrate(fine, f), broad = depthStats(beam(state.energy).broad), set = rays(s, state.point, 180), dose = depthDose(state.energy, set);
    const req = equilibriumRadius(state.energy), covered = inside(s, ...state.point), clear = clearance(s, ...state.point);
    const usable = covered && Math.max(...dose) > 1, stats = usable ? depthStats(dose) : null;
    R = { s, T, f, fine, coarse: coarseSet, rmax, open, of, rough: integrate(coarseSet, f), cf: of / open, eq: covered ? equivalentRadius(f, of, rmax) : null, req, covered, clear, broad, stats, dose,
        short: fine.filter(q => (q[0] ?? 0) < req).length / FINE, tiny: fine.filter(q => q.length && q[0] < T.radii[0]).length / FINE };
}

// ── Editor ───────────────────────────────────────────────────────────────────
const editor = $('cutout-canvas'); let view = null, hover = null;
const toXY = e => { const r = editor.getBoundingClientRect(); return [(e.clientX - r.left - view.W / 2) / view.k, -(e.clientY - r.top - view.H / 2) / view.k]; };
/** One hue, dark to light: a sector that gives less than the open field is darker. */
const shade = v => { const t = clamp((v - 0.4) / 0.6, 0, 1), a = [14, 58, 84], b = [140, 226, 250]; return `rgb(${a.map((p, i) => Math.round(p + (b[i] - p) * t)).join(',')})`; };
const handles = () => state.type === 'circle' ? [[state.x + state.r * Math.SQRT1_2, state.y + state.r * Math.SQRT1_2]] : state.type === 'rectangle' ? [[state.x + state.w / 2, state.y + state.h / 2]] : state.pts;

function drawEditor() {
    const b = crisp(editor); if (!b) return;
    const [c, W, H] = b, k = Math.min(W, H) / (state.applicator + 1.6), X = x => W / 2 + x * k, Y = y => H / 2 - y * k, h = half(); view = { W, H, k };
    c.fillStyle = '#2a2f38'; c.fillRect(X(-h), Y(h), 2 * h * k, 2 * h * k);
    c.strokeStyle = 'rgba(255,255,255,.05)'; c.lineWidth = 1; for (let i = Math.ceil(-h); i <= h; i++) { c.beginPath(); c.moveTo(X(i), Y(-h)); c.lineTo(X(i), Y(h)); c.moveTo(X(-h), Y(i)); c.lineTo(X(h), Y(i)); c.stroke(); }
    const path = () => { c.beginPath(); if (R.s.type === 'circle') c.arc(X(R.s.x), Y(R.s.y), R.s.r * k, 0, 7); else R.s.pts.forEach(([x, y], i) => i ? c.lineTo(X(x), Y(y)) : c.moveTo(X(x), Y(y))); c.closePath(); };
    const [px, py] = state.point;
    if (!state.drawing) {
        path(); c.fillStyle = '#0c2438'; c.fill();
        // Each sector is filled with the circular-field value of its own radius; stretches under metal stay empty
        R.coarse.forEach((q, i) => {
            const a0 = state.start * Math.PI / 180 + TAU * i / state.sectors, a1 = a0 + TAU / state.sectors, ends = R.covered ? [0, ...q] : q;
            c.fillStyle = shade(sectorValue(q, R.f) / R.open); c.globalAlpha = hover === i ? 1 : 0.82;
            for (let j = 0; j + 1 < ends.length; j += 2) { c.beginPath(); c.arc(X(px), Y(py), ends[j + 1] * k, -a0, -a1, true); c.arc(X(px), Y(py), ends[j] * k, -a1, -a0); c.closePath(); c.fill(); c.strokeStyle = hover === i ? INK : 'rgba(7,17,31,.55)'; c.lineWidth = hover === i ? 2 : 1; c.stroke(); }
        });
        c.globalAlpha = 1; path(); c.strokeStyle = INK; c.lineWidth = 2; c.stroke();
        const ring = (r, colour, dash) => { c.setLineDash(dash); c.strokeStyle = '#07111f'; c.lineWidth = 4.5; c.beginPath(); c.arc(X(px), Y(py), r * k, 0, 7); c.stroke(); c.strokeStyle = colour; c.lineWidth = 2; c.stroke(); c.setLineDash([]); };
        ring(R.req, '#4cc98a', [6, 5]); if (R.eq) ring(R.eq, '#f0ad2d', []);
        for (const [x, y] of handles()) { c.beginPath(); c.arc(X(x), Y(y), state.type === 'freeform' ? 4 : 7, 0, 7); c.fillStyle = INK; c.fill(); c.strokeStyle = '#07111f'; c.lineWidth = 2; c.stroke(); }
        c.strokeStyle = '#07111f'; c.lineWidth = 5; const cross = () => { c.beginPath(); c.arc(X(px), Y(py), 6, 0, 7); c.moveTo(X(px) - 11, Y(py)); c.lineTo(X(px) + 11, Y(py)); c.moveTo(X(px), Y(py) - 11); c.lineTo(X(px), Y(py) + 11); c.stroke(); }; cross(); c.strokeStyle = '#ff8a5c'; c.lineWidth = 2; cross();
    } else if (state.stroke?.length) { c.strokeStyle = INK; c.lineWidth = 2; c.beginPath(); state.stroke.forEach(([x, y], i) => i ? c.lineTo(X(x), Y(y)) : c.moveTo(X(x), Y(y))); c.stroke(); }
    c.strokeStyle = 'rgba(185,163,127,.9)'; c.lineWidth = 2; c.strokeRect(X(-h), Y(h), 2 * h * k, 2 * h * k);
    // Scale bar
    c.font = FONT; c.fillStyle = DIM; c.strokeStyle = DIM; c.lineWidth = 2; const sx = X(-h) + 10, sy = Y(-h) - 12, n = state.applicator > 12 ? 5 : 2; c.beginPath(); c.moveTo(sx, sy); c.lineTo(sx + n * k, sy); c.stroke(); c.textAlign = 'left'; c.fillText(`${n} cm`, sx, sy - 7);
    if (state.drawing) { c.textAlign = 'center'; c.fillStyle = INK; c.font = '600 14px system-ui, sans-serif'; if (!state.stroke?.length) c.fillText('Draw the outline in one stroke', W / 2, H / 2); }
}
function sectorNote() {
    const el = $('sector-note');
    if (state.drawing) { el.textContent = 'Hold and draw a closed outline. Letting go closes it.'; return; }
    if (hover === null) { el.textContent = coarse ? 'Tap a sector to read it.' : 'Point at a sector to read it.'; return; }
    const q = R.coarse[hover], v = sectorValue(q, R.f), mid = (state.start + 360 * (hover + 0.5) / state.sectors) % 360;
    el.textContent = q.length === 0 ? `Sector at ${mid.toFixed(0)}°: all metal, contributes 0.` : q.length > 1 ? `Sector at ${mid.toFixed(0)}°: crosses the edge ${q.length} times, at ${q.map(r => r.toFixed(1)).join(', ')} cm. The part under metal is subtracted, leaving ${v.toFixed(3)}.` : `Sector at ${mid.toFixed(0)}°: edge at ${q[0].toFixed(2)} cm, so it contributes what a ${q[0].toFixed(2)} cm radius circle gives, ${v.toFixed(3)}.`;
}

let drag = null;
const near = (a, b, px) => Math.hypot(a[0] - b[0], a[1] - b[1]) * view.k < px;
function grab(p) {
    const reach = coarse ? 22 : 11, hs = handles();
    let best = null; hs.forEach((q, i) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]) * view.k; if (d < reach && (!best || d < best.d)) best = { kind: 'handle', i, d }; });
    if (near(p, state.point, reach) && (!best || best.d > 4)) return { kind: 'point' };
    return best || (inside(R.s, ...p) ? { kind: 'shape' } : null);
}
const limit = v => clamp(v, -half(), half());
function moveShape(dx, dy) {
    if (state.type === 'freeform') {
        const xs = state.pts.map(p => p[0]), ys = state.pts.map(p => p[1]); dx = clamp(dx, -half() - Math.min(...xs), half() - Math.max(...xs)); dy = clamp(dy, -half() - Math.min(...ys), half() - Math.max(...ys));
        state.pts = state.pts.map(([x, y]) => [x + dx, y + dy]);
    } else { const [a, b] = state.type === 'circle' ? [state.r, state.r] : [state.w / 2, state.h / 2]; const x = clamp(state.x + dx, a - half(), half() - a), y = clamp(state.y + dy, b - half(), half() - b); dx = x - state.x; dy = y - state.y; state.x = x; state.y = y; }
    state.point = [limit(state.point[0] + dx), limit(state.point[1] + dy)];
}
editor.addEventListener('pointerdown', e => {
    if (e.button || !view) return; const p = toXY(e);
    if (state.drawing) { state.stroke = [p.map(limit)]; drag = { kind: 'draw' }; } else drag = grab(p);
    pick(p); if (!drag) return;
    drag.last = p; editor.setPointerCapture(e.pointerId); e.preventDefault();
});
// Dragging must not scroll the page on a phone, but touches that miss the shape still should
editor.addEventListener('touchstart', e => { const t = e.touches[0]; if (view && (state.drawing || grab(toXY(t)))) e.preventDefault(); }, { passive: false });
function pick(p) { const d = Math.hypot(p[0] - state.point[0], p[1] - state.point[1]); let n = null; if (!state.drawing && R && Math.max(Math.abs(p[0]), Math.abs(p[1])) < half() && d * view.k > 8) { const a = (Math.atan2(p[1] - state.point[1], p[0] - state.point[0]) - state.start * Math.PI / 180) / TAU; n = Math.floor((a - Math.floor(a)) * state.sectors) % state.sectors; } if (n !== hover) { hover = n; drawEditor(); } sectorNote(); }
editor.addEventListener('pointermove', e => {
    if (!view) return; const p = toXY(e);
    if (!drag) { if (e.pointerType === 'mouse') { const g = state.drawing ? null : grab(p); editor.style.cursor = state.drawing ? 'crosshair' : !g ? 'default' : g.kind === 'shape' ? 'move' : g.kind === 'point' ? 'grab' : 'nwse-resize'; pick(p); } return; }
    const q = p.map(limit), h = half();
    if (drag.kind === 'draw') { const l = state.stroke[state.stroke.length - 1]; if (Math.hypot(q[0] - l[0], q[1] - l[1]) * view.k > 3) state.stroke.push(q); drawEditor(); return; }
    if (drag.kind === 'point') state.point = q;
    else if (drag.kind === 'shape') moveShape(p[0] - drag.last[0], p[1] - drag.last[1]);
    else if (state.type === 'circle') state.r = clamp(Math.hypot(p[0] - state.x, p[1] - state.y), 1, h - Math.max(Math.abs(state.x), Math.abs(state.y)));
    else if (state.type === 'rectangle') { state.w = clamp(2 * Math.abs(p[0] - state.x), 1, 2 * (h - Math.abs(state.x))); state.h = clamp(2 * Math.abs(p[1] - state.y), 1, 2 * (h - Math.abs(state.y))); }
    else { const next = state.pts.map((o, i) => i === drag.i ? q : o); if (!selfCrossing(next)) state.pts = next; }
    drag.last = p; hover = null; syncSize(); changed();
});
for (const t of ['pointerup', 'pointercancel']) editor.addEventListener(t, () => { if (drag?.kind === 'draw') finishDrawing(); drag = null; });
editor.addEventListener('pointerleave', () => { if (!drag && hover !== null && !coarse) { hover = null; drawEditor(); sectorNote(); } });
editor.addEventListener('keydown', e => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]; if (!d || state.drawing) return; e.preventDefault();
    const [x, y] = d.map(v => v * 0.1); if (e.shiftKey) state.point = [limit(state.point[0] + x), limit(state.point[1] + y)]; else moveShape(x, y); changed();
});
function finishDrawing() {
    const s = state.stroke; state.stroke = null; let len = 0; const L = s.map((p, i) => len += i ? Math.hypot(p[0] - s[i - 1][0], p[1] - s[i - 1][1]) : 0), close = Math.hypot(s[0][0] - s[s.length - 1][0], s[0][1] - s[s.length - 1][1]), total = len + close;
    // Even spacing round the closed outline
    const n = clamp(Math.round(total / 0.7), 10, 40), pts = Array.from({ length: n }, (_, i) => { const d = total * i / n; if (d >= len) { const t = close ? (d - len) / close : 0, a = s[s.length - 1]; return [a[0] + (s[0][0] - a[0]) * t, a[1] + (s[0][1] - a[1]) * t]; } let j = 1; while (L[j] < d) j++; const t = (d - L[j - 1]) / (L[j] - L[j - 1] || 1); return [s[j - 1][0] + (s[j][0] - s[j - 1][0]) * t, s[j - 1][1] + (s[j][1] - s[j - 1][1]) * t]; });
    if (s.length > 4 && selfCrossing(pts)) { message('That outline crosses itself. Draw it again as one simple loop.'); drawEditor(); return; }
    if (s.length < 5 || area({ type: 'polygon', pts }) < 1) { message('That outline is too small. Draw it again, at least 1 cm² in area.'); drawEditor(); return; }
    state.pts = pts; state.point = widestPoint({ type: 'polygon', pts }); setDrawing(false); presetChips(null); changed();
}
function setDrawing(on) { state.drawing = on; $('draw-button').setAttribute('aria-pressed', String(on)); hover = null; message(''); if (view) { drawEditor(); } sectorNote(); }
const message = t => { $('draw-message').textContent = t; };

// ── Charts ───────────────────────────────────────────────────────────────────
const tips = {}, frameHover = {}; // chart geometry, and the position being read
function frame(canvas, { x: [x0, x1], y: [y0, y1], xStep, yStep, xName, yName }) {
    const b = crisp(canvas); if (!b) return null;
    const [c, W, H] = b, L = 46, Rt = 14, T = 14, B = 40, X = v => L + (v - x0) / (x1 - x0) * (W - L - Rt), Y = v => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
    c.font = FONT; c.lineWidth = 1; c.fillStyle = DIM; c.strokeStyle = GRID; c.textAlign = 'center';
    for (let v = x0; v <= x1 + 1e-9; v += xStep) { c.beginPath(); c.moveTo(X(v), T); c.lineTo(X(v), Y(y0)); c.stroke(); c.fillText(+v.toFixed(1), X(v), Y(y0) + 16); }
    c.textAlign = 'right'; for (let v = y0; v <= y1 + 1e-9; v += yStep) { c.beginPath(); c.moveTo(L, Y(v)); c.lineTo(W - Rt, Y(v)); c.stroke(); c.fillText(+v.toFixed(1), L - 7, Y(v) + 4); }
    c.textAlign = 'center'; c.fillText(xName, (L + W - Rt) / 2, H - 6); c.save(); c.translate(12, (T + H - B) / 2); c.rotate(-Math.PI / 2); c.fillText(yName, 0, 0); c.restore();
    return { c, W, H, L, Rt, T, B, X, Y, x0, x1, y0, y1, toX: p => x0 + (p - L) / (W - L - Rt) * (x1 - x0) };
}
const curve = (F, fn, step, colour, width, dash = []) => { const { c, X, Y, x0, x1 } = F; c.setLineDash(dash); c.strokeStyle = colour; c.lineWidth = width; c.lineJoin = 'round'; c.beginPath(); for (let v = x0, i = 0; v <= x1 + 1e-9; v += step, i++) i ? c.lineTo(X(v), Y(fn(v))) : c.moveTo(X(v), Y(fn(v))); c.stroke(); c.setLineDash([]); };
const text = (c, t, x, y, align = 'left', colour = INK) => { c.font = FONT; c.textAlign = align; c.lineWidth = 4; c.lineJoin = 'round'; c.strokeStyle = '#07111f'; c.strokeText(t, x, y); c.fillStyle = colour; c.fillText(t, x, y); };
const dot = (c, x, y, colour, r = 4.5) => { c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = colour; c.fill(); c.strokeStyle = '#07111f'; c.lineWidth = 2; c.stroke(); };
const at = (a, z) => { const t = z / STEP, i = clamp(Math.floor(t), 0, a.length - 2); return a[i] + (a[i + 1] - a[i]) * clamp(t - i, 0, 1); };

function drawOutput() {
    const F = frame($('output-canvas'), { x: [0, R.rmax], y: [0, 1.2], xStep: R.rmax > 7 ? 2 : 1, yStep: 0.2, xName: 'Radius of the circular cutout (cm)', yName: 'Output factor' }); if (!F) return; tips.output = F;
    const { c, X, Y, T, W } = F;
    c.fillStyle = 'rgba(47,158,99,.13)'; c.fillRect(X(0), T, X(Math.min(R.req, R.rmax)) - X(0), Y(0) - T);
    c.strokeStyle = GREEN; c.lineWidth = 1.5; c.setLineDash([6, 5]); c.beginPath(); c.moveTo(X(R.req), T); c.lineTo(X(R.req), Y(0)); c.stroke(); c.setLineDash([]);
    text(c, `equilibrium radius ${R.req.toFixed(1)} cm`, X(R.req) + 6, Y(0.07), 'left', DIM);
    if (state.ssd > 100) { const g = circularTable(state.applicator, state.energy, 100), f = circularFunction(g.radii, g.values); curve(F, f, R.rmax / 200, 'rgba(155,184,205,.6)', 1.5, [3, 4]); text(c, 'at 100 cm SSD', X(R.rmax) - 6, Y(f(R.rmax)) - 8, 'right', DIM); }
    // Where the sectors' radii fall
    c.strokeStyle = 'rgba(28,159,196,.55)'; c.lineWidth = 1; R.coarse.forEach(q => { if (q.length !== 1) return; const x = X(Math.min(q[0], R.rmax)); c.beginPath(); c.moveTo(x, Y(0)); c.lineTo(x, Y(0) - 12); c.stroke(); });
    curve(F, R.f, R.rmax / 240, CYAN, 2); R.T.radii.forEach((r, i) => dot(c, X(r), Y(R.T.values[i]), CYAN, 4));
    if (R.covered) { const x = R.eq ? X(R.eq) : X(R.rmax); c.strokeStyle = AMBER; c.lineWidth = 2; c.beginPath(); c.moveTo(X(0), Y(R.of)); c.lineTo(x, Y(R.of)); if (R.eq) c.lineTo(x, Y(0)); c.stroke(); if (R.eq) dot(c, x, Y(R.of), AMBER, 6); text(c, `this cutout ${R.of.toFixed(3)}`, X(0) + 6, Y(R.of) - 8); }
    if (frameHover.output != null) { const r = frameHover.output, y = R.f(r); c.strokeStyle = 'rgba(237,248,255,.5)'; c.lineWidth = 1; c.beginPath(); c.moveTo(X(r), T); c.lineTo(X(r), Y(0)); c.stroke(); dot(c, X(r), Y(y), CYAN); const l = X(r) > W * 0.6; text(c, `${r.toFixed(1)} cm: ${y.toFixed(3)}`, X(r) + (l ? -9 : 9), Y(y) + 20, l ? 'right' : 'left'); }
}
function drawDepth() {
    const b = beam(state.energy), depth = Math.ceil(Math.min(b.broad.length - 1, R.broad.r50 / STEP * 1.55) * STEP), F = frame($('depth-canvas'), { x: [0, depth], y: [0, 120], xStep: depth > 6 ? 2 : 1, yStep: 20, xName: 'Depth in water (cm)', yName: 'Percent depth dose' }); if (!F) return; tips.depth = F;
    const { c, X, Y, T, W } = F, broad = z => at(b.broad, z) / R.broad.max * 100, here = R.stats && (z => at(R.dose, z) / R.stats.max * 100);
    const mark = (z, colour, y, label, side) => { c.strokeStyle = colour; c.lineWidth = 1.5; c.setLineDash([2, 3]); c.beginPath(); c.moveTo(X(z), Y(100)); c.lineTo(X(z), Y(y)); c.stroke(); c.setLineDash([]); text(c, label, X(z) + side * 4, Y(y) + 4, side > 0 ? 'left' : 'right'); };
    curve(F, broad, STEP / 2, '#9bb8cd', 2, [7, 5]); if (here) curve(F, here, STEP / 2, CYAN, 2);
    mark(R.broad.dmax, '#9bb8cd', 114, `broad beam dmax ${R.broad.dmax.toFixed(1)}`, 1); if (here && R.stats.dmax < R.broad.dmax - 0.15) mark(R.stats.dmax, CYAN, 107, `${R.stats.dmax.toFixed(1)}`, -1);
    dot(c, X(R.broad.r90), Y(90), '#9bb8cd'); if (here) dot(c, X(R.stats.r90), Y(90), CYAN);
    text(c, `R90 ${here ? `${R.stats.r90.toFixed(1)} vs ` : ''}${R.broad.r90.toFixed(1)}`, X(R.broad.r90) + 9, Y(90) + 4);
    if (frameHover.depth != null) { const z = Math.min(frameHover.depth, F.x1), l = X(z) > W * 0.55; c.strokeStyle = 'rgba(237,248,255,.5)'; c.lineWidth = 1; c.beginPath(); c.moveTo(X(z), T); c.lineTo(X(z), Y(0)); c.stroke(); dot(c, X(z), Y(broad(z)), '#9bb8cd'); if (here) dot(c, X(z), Y(here(z)), CYAN); [`${z.toFixed(1)} cm deep`, ...(here ? [`this cutout ${here(z).toFixed(0)}%`] : []), `broad beam ${broad(z).toFixed(0)}%`].forEach((t, i) => text(c, t, X(z) + (l ? -9 : 9), Y(50) + i * 16, l ? 'right' : 'left')); }
}
for (const [id, name, draw, step] of [['output-canvas', 'output', drawOutput, 0.1], ['depth-canvas', 'depth', drawDepth, 0.1]]) {
    const el = $(id), set = v => { const F = tips[name]; if (!F) return; frameHover[name] = v == null ? null : clamp(Math.round(v / step) * step, F.x0, F.x1); draw(); };
    el.addEventListener('pointermove', e => { if (tips[name]) set(tips[name].toX(e.clientX - el.getBoundingClientRect().left)); });
    el.addEventListener('pointerdown', e => { if (tips[name]) set(tips[name].toX(e.clientX - el.getBoundingClientRect().left)); });
    el.addEventListener('pointerleave', () => set(null)); el.addEventListener('blur', () => set(null));
    el.addEventListener('keydown', e => { const d = { ArrowLeft: -step, ArrowRight: step }[e.key]; if (d) { e.preventDefault(); set((frameHover[name] ?? (d > 0 ? 0 : tips[name].x1)) + d); } });
}

// ── Numbers ──────────────────────────────────────────────────────────────────
const put = rows => rows.map(([k, v, note]) => `<div><dt>${k}</dt><dd>${v}${note ? `<small>${note}</small>` : ''}</dd></div>`).join('');
const SOURCES = { measured: 'Measured, read from the published plot', interpolated: 'Interpolated between the SSDs that were measured', estimated: 'Estimated: 100 cm values scaled by the SSD change measured on the 15 × 15 applicator', yours: 'Your values' };
function drawNumbers() {
    const side = R.eq ? (1.83 * R.eq).toFixed(1) : null, dm = R.broad.dmax, square = ((100 + dm) / (state.ssd + dm)) ** 2;
    $('result-main').textContent = R.covered ? R.of.toFixed(3) : 'n/a'; $('result-cf').textContent = R.covered ? R.cf.toFixed(3) : 'n/a';
    $('result-list').innerHTML = put([
        ['Equivalent circle', !R.covered ? 'n/a' : R.eq ? `radius ${R.eq.toFixed(2)} cm` : 'as good as open', R.eq ? `equivalent square ${side} cm` : ''],
        ['Equilibrium radius', `${R.req.toFixed(1)} cm`, `${Math.round(R.short * 100)}% of directions fall short`],
        ['dmax here', R.stats ? `${R.stats.dmax.toFixed(1)} cm` : 'n/a', `broad beam ${R.broad.dmax.toFixed(1)} cm`], ['R90 here', R.stats ? `${R.stats.r90.toFixed(1)} cm` : 'n/a', `broad beam ${R.broad.r90.toFixed(1)} cm`],
        [`With ${state.sectors} sectors`, R.rough.toFixed(3), `${FINE} sectors: ${R.of.toFixed(3)}`],
        ...(state.ssd > 100 ? [['Inverse square alone', `× ${square.toFixed(3)}`, `this cutout: × ${(R.of / at100()).toFixed(3)}`]] : [])]);
    const notes = [];
    if (!R.covered) notes.push('The calculation point is under metal. Drag it back into the opening.');
    else if (R.clear < 1) notes.push(`The edge is only ${R.clear.toFixed(1)} cm from the calculation point. The smallest measured circle has a 1 cm radius, so ${Math.round(R.tiny * 100)}% of the directions use an extrapolation.`);
    if (R.T.source === 'estimated') notes.push('This applicator was only measured at 100 cm SSD. The value here borrows the SSD change measured on the 15 × 15 applicator.');
    if (state.energy === 16 || state.energy === 9) notes.push(`The depth dose data has no ${state.energy} MeV beam. The curve uses ${beam(state.energy).basis === '15 MeV' ? 'the 15 MeV beam' : 'the average of 8 and 10 MeV'}.`);
    if (state.energy >= 12) notes.push('At 12 MeV and above, this method put R90 up to 5 mm too deep for a 4 cm circle in the source thesis.');
    const m = CHECK_3X10[state.energy]?.[state.ssd], same = state.type === 'rectangle' && state.applicator === 15 && m && R.T.source === 'measured' && [state.w, state.h].map(v => v.toFixed(1)).sort().join() === '10.0,3.0' && Math.hypot(state.point[0] - state.x, state.point[1] - state.y) < 0.06;
    $('check-note').hidden = !same; if (same) $('check-note').textContent = `Measured for this 3 × 10 cm cutout: ${m.toFixed(3)}. Calculated here: ${R.of.toFixed(3)} (${((R.of / m - 1) * 100).toFixed(1).replace('-', '−')}%).`;
    $('notes').innerHTML = notes.map(n => `<li>${n}</li>`).join('');
}
const at100 = () => { const t = circularTable(state.applicator, state.energy, 100); return integrate(R.fine, circularFunction(t.radii, t.values)); };
function drawTable() {
    const body = $('table-body'); $('table-source').textContent = `${SOURCES[R.T.source]}. ${state.applicator} × ${state.applicator} applicator, ${state.energy} MeV, ${state.ssd} cm SSD.`; $('table-reset').hidden = R.T.source !== 'yours';
    if (body.contains(document.activeElement)) return;
    body.innerHTML = R.T.radii.map((r, i) => `<label>${r} cm<input type="number" min="0" max="1.5" step="0.001" value="${R.T.values[i].toFixed(3)}" data-i="${i}"></label>`).join('');
}
$('table-body').addEventListener('change', e => { const i = +e.target.dataset.i, v = parseFloat(e.target.value), now = [...table().values]; if (!(v > 0 && v <= 1.5)) { e.target.value = now[i].toFixed(3); return; } now[i] = v; edited[key()] = now; changed(); });
$('table-reset').addEventListener('click', () => { delete edited[key()]; changed(); });

// ── Controls ─────────────────────────────────────────────────────────────────
let three = null, queued = false, late = 0;
function changed() {
    if (queued) return; queued = true;
    requestAnimationFrame(() => {
        queued = false; calculate(); drawEditor(); drawOutput(); drawDepth(); drawNumbers(); drawTable(); sectorNote();
        clearTimeout(late); late = setTimeout(() => three?.update({ shape: R.s, applicator: state.applicator, energy: state.energy, ssd: state.ssd, point: state.point, eq: R.eq, stats: R.stats, broad: R.broad }), drag ? 60 : 0);
    });
}
const setup = panel($('setup')), size = panel($('size')), cm = v => `${(+v).toFixed(1)} cm`;
setup.choice('Applicator', { 10: '10 × 10', 15: '15 × 15', 20: '20 × 20' }, '15', v => setApplicator(+v));
let energyChoice; const energyHost = document.createElement('div'); $('setup').append(energyHost);
function drawEnergies() { energyHost.innerHTML = ''; energyHost.className = ''; energyChoice = panel(energyHost).choice('Energy (MeV)', Object.fromEntries(energies().map(e => [e, String(e)])), String(state.energy), v => { state.energy = +v; changed(); }); energyHost.className = 'viz-field'; }
const ssd = setup.slider('SSD', { min: 100, max: 110, step: 0.5, value: 100, format: v => `${v} cm` }, v => { state.ssd = v; changed(); });
function setApplicator(a) {
    state.applicator = a; const list = energies(); if (!list.includes(state.energy)) state.energy = list.reduce((p, e) => Math.abs(e - state.energy) < Math.abs(p - state.energy) ? e : p);
    fit(); drawEnergies(); syncSize(); changed();
}
/** Keep the opening inside the applicator. */
function fit() {
    const h = half(); state.r = Math.min(state.r, h); state.w = Math.min(state.w, 2 * h); state.h = Math.min(state.h, 2 * h);
    const big = Math.max(...state.pts.flat().map(Math.abs)); if (big > h) state.pts = state.pts.map(p => p.map(v => v * h / big));
    if (state.type !== 'freeform') moveShape(0, 0); state.point = state.point.map(limit); if (!inside(shape(), ...state.point)) state.point = widestPoint(shape());
}
const typeChoice = size.choice('Cutout shape', { circle: 'Circle', rectangle: 'Rectangle', freeform: 'Freeform' }, 'circle', setType);
const sliders = {
    r: size.slider('Radius', { min: 1, max: 10, step: 0.1, value: 1.5, format: cm }, v => { state.r = v; fit(); changed(); }),
    w: size.slider('Width', { min: 1, max: 20, step: 0.1, value: 3, format: cm }, v => { state.w = v; fit(); changed(); }),
    h: size.slider('Length', { min: 1, max: 20, step: 0.1, value: 10, format: cm }, v => { state.h = v; fit(); changed(); }),
    scale: size.slider('Size', { min: 0.5, max: 2, step: 0.05, value: 1, format: v => `${Math.round(v * 100)}%` }, v => { const k = v / state.scale, m = [0, 1].map(i => state.pts.reduce((a, p) => a + p[i], 0) / state.pts.length); state.scale = v; state.pts = state.pts.map(p => p.map((q, i) => m[i] + (q - m[i]) * k)); fit(); changed(); })
};
state.scale = 1;
const sectorSlider = size.slider('Sectors drawn', { min: 6, max: 72, step: 2, value: 36, format: v => `${v} × ${(360 / v).toFixed(0)}°` }, v => { state.sectors = v; hover = null; changed(); });
const startSlider = size.slider('First sector starts at', { min: 0, max: 60, step: 1, value: 0, format: v => `${v}°` }, v => { state.start = v; hover = null; changed(); });
function syncSize() {
    for (const k of ['r', 'w', 'h']) { sliders[k].input.max = k === 'r' ? half() : 2 * half(); sliders[k].set(state[k]); }
    sliders.r.el.hidden = state.type !== 'circle'; sliders.w.el.hidden = sliders.h.el.hidden = state.type !== 'rectangle'; sliders.scale.el.hidden = $('freeform-tools').hidden = state.type !== 'freeform';
}
function setType(t) { setDrawing(false); state.type = t; state.x = state.y = 0; hover = null; if (t === 'freeform') { state.scale = 1; sliders.scale.set(1); state.point = widestPoint(shape()); } else state.point = [0, 0]; fit(); syncSize(); changed(); }
const presetChips = on => document.querySelectorAll('[data-preset]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.preset === on)));
document.querySelectorAll('[data-preset]').forEach(b => b.addEventListener('click', () => { setDrawing(false); state.pts = PRESETS[b.dataset.preset][1]; state.scale = 1; sliders.scale.set(1); fit(); state.point = widestPoint(shape()); presetChips(b.dataset.preset); changed(); }));
$('draw-button').addEventListener('click', () => { state.stroke = null; setDrawing(!state.drawing); });
$('point-widest').addEventListener('click', () => { state.point = widestPoint(shape()); changed(); });
$('point-axis').addEventListener('click', () => { state.point = [0, 0]; changed(); });
$('try-3x10').addEventListener('click', () => { if (state.applicator !== 15) document.querySelector('#setup [data-v="15"]').click(); state.w = 3; state.h = 10; typeChoice.set('rectangle'); setType('rectangle'); });
document.querySelectorAll('[data-look]').forEach(b => b.addEventListener('click', () => three?.look(b.dataset.look)));
document.querySelectorAll('[data-show]').forEach(i => i.addEventListener('change', () => three?.toggle(i.dataset.show, i.checked)));

drawEnergies(); syncSize(); presetChips('kidney'); calculate();
three = initCutout3D({ stageEl: $('stage') }); if (!three) $('stage-options').hidden = true;
new ResizeObserver(() => { if (R) changed(); }).observe($('cutout-canvas').parentElement);
changed();
