// VMAT optimiser page: objectives in, and the dose slice, DVH, cost and machine settings out, one iteration at a time.
import { SITES, buildGrid } from './planner.js';
import { DEFAULTS, MACHINE, ORGANS, delivery } from './vmat-optimiser.js';
import { FULL, colour, crisp, drawDoseSlice, sample, field } from './slice.js';
import { createArcView } from './arc3d.js';
import { panel } from './stage.js';

const $ = id => document.getElementById(id), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const INK = '#edf8ff', DIM = '#9bb8cd', GRID = 'rgba(142,213,255,.1)', BACK = '#07111f', FONT = '12px system-ui, sans-serif', GREEN = '#66d17a';
const PRIORITY = [0, 1, 2, 5, 10, 20, 50, 100, 200, 500];
const state = { site: 'prostate', run: 0, playing: false, arcTime: 0, delivering: false };
const grids = {}, grid = () => grids[state.site] ??= buildGrid(state.site), copy = list => list.map(o => ({ ...o })), rx = () => SITES[state.site].rx;
let objectives = copy(DEFAULTS.prostate), now = null, history = [], ghost = null, arcs = null, parts = null, given = null;

// ── What each objective is called and how it is drawn ────────────────────────
const organ = key => ORGANS[state.site].find(o => o[0] === key), hue = key => key === 'fall' ? '#8496a8' : key === 'min' || key === 'max' ? '#ff7043' : SITES[state.site].oars.find(o => o.key === organ(key)[2][0]).color;
const DASH = { max: [7, 4], fall: [2, 4] }, title = o => ({ min: 'Target minimum', max: 'Target maximum', fall: 'Fall-off outside target' })[o.key] || organ(o.key)[1];

// ── Worker ───────────────────────────────────────────────────────────────────
const worker = new Worker(new URL('./vmat-worker.js', import.meta.url), { type: 'module' }), tell = (type, more = {}) => worker.postMessage({ type, ...more });
worker.onerror = () => { $('status').textContent = 'The optimiser could not start in this browser.'; };
worker.onmessage = ({ data }) => {
    if (data.run !== state.run) return; if (data.parts) { parts = data.parts; given = null; if (state.delivering) roll(); else drawAll(); return; }
    const last = history[history.length - 1], entry = { i: data.iteration, cost: data.cost, terms: data.terms, event: data.event, was: last?.cost };
    // Dragging a slider sends many changes; keep one mark for the whole drag
    if (data.event === 'objectives' && last?.event === 'objectives' && last.i === entry.i) { entry.was = last.was; history.pop(); } history.push(entry);
    now = data; state.playing = data.playing; parts = null; given = null; arcs = data.apertures ? [0, 1].map(a => delivery(data.apertures, a, rx())) : null; note(entry); syncButtons();
    requestAnimationFrame(() => { drawAll(); tell('drawn', { run: data.run }); });
};
function start(play = true) { stopArc(); state.run++; history = []; now = null; arcs = null; parts = null; state.playing = play; $('news').textContent = ''; tell('start', { site: state.site, objectives, run: state.run, play }); syncButtons(); }
let sending = 0; function changed() { stopArc(); clearTimeout(sending); sending = setTimeout(() => { tell('objectives', { objectives, play: true }); }, 60); drawRows(); }

const cost = v => v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2);
function note(e) {
    const says = { apertures: `Iteration ${e.i}: the cost rose from ${cost(e.was ?? 0)} to ${cost(e.cost)}. The ideal intensities were replaced by 120 openings that the leaves can form. The next iterations repair the damage.`,
        objectives: `Iteration ${e.i}: you changed the objectives, so the cost went from ${cost(e.was ?? 0)} to ${cost(e.cost)} before the plan changed at all. It now adapts from where it was.`,
        finished: `Finished after ${e.i} iterations. More would gain almost nothing. Change a priority to continue from here.` }[e.event]; if (says) $('news').textContent = says;
}

// ── Objectives ───────────────────────────────────────────────────────────────
function buildRows() {
    $('goals').innerHTML = objectives.map((o, k) => {
        const n = title(o), dose = `<input type="number" data-k="${k}" data-f="dose" min="0" max="100" step="1" value="${o.dose}" aria-label="${n}: dose in Gy"> Gy`;
        const words = o.key === 'min' ? `at least ${dose}` : o.key === 'max' ? `at most ${dose}` : o.key === 'fall' ? 'drop 28% of prescription per cm, down to 30%' : `at most <input type="number" data-k="${k}" data-f="volume" min="0" max="100" step="5" value="${o.volume}" aria-label="${n}: volume in percent"> % above ${dose}`;
        return `<div class="goal"><div class="goal-name"><svg width="26" height="8" aria-hidden="true"><path d="M0 4H26" stroke="${hue(o.key)}" stroke-width="3" stroke-dasharray="${(DASH[o.key] || []).join(' ')}"/></svg>${n}</div><div class="goal-words">${words}</div><label class="goal-priority"><span>Priority <output></output></span><input type="range" min="0" max="${PRIORITY.length - 1}" step="1" data-k="${k}" data-f="priority" value="${PRIORITY.indexOf(o.priority)}" aria-label="${n}: priority"></label><div class="goal-cost"><span>Cost <b></b></span><i><em></em></i></div></div>`;
    }).join(''); drawRows();
}
function drawRows() {
    const terms = now?.terms, top = Math.max(1e-9, ...(terms || [0]));
    [...$('goals').children].forEach((row, k) => { const p = objectives[k].priority, i = row.querySelector('[type=range]'); row.querySelector('output').textContent = p || 'off'; i.setAttribute('aria-valuetext', p ? String(p) : 'off'); row.classList.toggle('off', !p); row.querySelector('b').textContent = terms ? cost(terms[k]) : '…'; const e = row.querySelector('em'); e.style.width = terms ? `${terms[k] / top * 100}%` : 0; e.style.background = hue(objectives[k].key); });
}
$('goals').addEventListener('input', e => {
    const { k, f } = e.target.dataset, o = objectives[k]; if (!f) return; if (f === 'priority') o.priority = PRIORITY[+e.target.value]; else { const v = parseFloat(e.target.value); if (!(v >= 0 && v <= 100)) return; o[f] = v; }
    changed();
});
$('goals').addEventListener('change', e => { const { k, f } = e.target.dataset; if (f && f !== 'priority') e.target.value = objectives[k][f]; });

// ── Dose slice ───────────────────────────────────────────────────────────────
const wash = document.createElement('canvas'), slice = $('slice'); let shown = null;
function drawSlice() {
    shown = state.delivering || (parts && state.arcTime > 0) ? delivered() : now?.dose; drawDoseSlice(slice, wash, grid(), shown, { labels: true });
    $('slice-title').textContent = shown && shown !== now?.dose ? 'Dose Delivered So Far' : 'Dose';
}
/** Sum of the apertures given up to the playhead, the current one in part. */
function delivered() {
    if (!parts || !arcs) return now?.dose; const order = [...arcs[0].map((_, i) => i), ...arcs[1].map((_, i) => 119 - i)], { index, part } = playhead();
    if (!given || given.upto > index) given = { upto: 0, dose: new Float32Array(parts[0].length) }; for (; given.upto < index; given.upto++) { const p = parts[order[given.upto]]; for (let i = 0; i < p.length; i++) given.dose[i] += p[i]; }
    const p = parts[order[index]]; return p ? given.dose.map((v, i) => v + part * p[i]) : given.dose;
}
slice.addEventListener('pointermove', e => {
    const r = slice.getBoundingClientRect(), g = grid(), S = g.S; if (!shown || !slice._map) return; const [x, y] = slice._map(e.clientX - r.left, e.clientY - r.top); if (!g.body(x, y)) { $('slice-note').textContent = $('slice-note').dataset.rest; return; }
    const d = sample(g, field(g, shown), x, y), where = [S.ptv, ...S.oars].filter(s => s.inside(x, y)).map(s => s.label).join(' and ') || 'Normal tissue'; $('slice-note').textContent = `${where}: ${(d * S.rx).toFixed(1)} Gy, ${(d * 100).toFixed(0)}% of prescription.`;
});
slice.addEventListener('pointerleave', () => { $('slice-note').textContent = $('slice-note').dataset.rest; });

// ── Charts ───────────────────────────────────────────────────────────────────
const text = (c, t, x, y, align = 'left', col = INK, font = FONT) => { c.font = font; c.textAlign = align; c.lineWidth = 4; c.lineJoin = 'round'; c.strokeStyle = BACK; c.strokeText(t, x, y); c.fillStyle = col; c.fillText(t, x, y); };
const seg = (c, x0, y0, x1, y1, col, width = 1, dash = []) => { c.setLineDash(dash); c.strokeStyle = col; c.lineWidth = width; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); c.setLineDash([]); };
const path = (c, pts, col, width, dash = []) => { c.setLineDash(dash); c.strokeStyle = col; c.lineWidth = width; c.lineJoin = 'round'; c.beginPath(); pts.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.stroke(); c.setLineDash([]); };
const upright = (c, t, x, y) => { c.save(); c.translate(x, y); c.rotate(-Math.PI / 2); text(c, t, 0, 0, 'center', DIM); c.restore(); };
const hover = { dvh: null, cost: null }, frames = {};

function drawDVH() {
    const b = crisp($('dvh')); if (!b) return; const [c, W, H] = b, L = 50, R = 12, T = 12, B = 40, max = Math.ceil(rx() * 1.15 / 5) * 5, X = d => L + d / max * (W - L - R), Y = v => T + (1 - v) * (H - T - B); frames.dvh = { to: px => (px - L) / (W - L - R) * max, max };
    for (let d = 0; d <= max; d += W < 420 ? 20 : 10) { seg(c, X(d), T, X(d), Y(0), GRID); text(c, String(d), X(d), Y(0) + 16, 'center', DIM); } for (let v = 0; v <= 1; v += 0.25) { seg(c, L, Y(v), W - R, Y(v), GRID); text(c, `${v * 100}%`, L - 6, Y(v) + 4, 'right', DIM); }
    text(c, 'Dose (Gy)', (L + W - R) / 2, H - 5, 'center', DIM); upright(c, 'Volume', 12, (T + H - B) / 2); seg(c, X(rx()), T, X(rx()), Y(0), 'rgba(237,248,255,.4)', 1, [2, 4]);
    const curve = s => Array.from(s.curve, (v, i) => [X(i / 100 * rx()), Y(v)]).filter(p => p[0] <= W - R + 0.5);
    if (ghost) for (const s of ghost.stats) { c.globalAlpha = 0.75; path(c, curve(s), s.color, 1.6, [6, 5]); c.globalAlpha = 1; } if (!now) return; for (const s of now.stats) path(c, curve(s), s.color, 2.4);
    for (const o of objectives) if (o.priority) { const x = X(o.dose), y = o.key === 'min' ? Y(1) : o.key === 'max' ? Y(0) : Y((o.volume || 0) / 100), up = o.key === 'min'; if (o.key === 'fall') continue; c.fillStyle = hue(o.key); c.strokeStyle = BACK; c.lineWidth = 2; c.beginPath(); const s = up ? 1 : -1; c.moveTo(x - s * 1, y); c.lineTo(x - s * 10, y - 6); c.lineTo(x - s * 10, y + 6); c.closePath(); c.stroke(); c.fill(); }
    if (hover.dvh !== null) { const i = clamp(Math.round(hover.dvh / rx() * 100), 0, 130), x = X(i / 100 * rx()), left = x > W * 0.55; seg(c, x, T, x, Y(0), 'rgba(237,248,255,.55)'); const rows = [[`${(i / 100 * rx()).toFixed(0)} Gy or more`, INK], ...now.stats.map((s, k) => [`${s.name} ${(s.curve[i] * 100).toFixed(0)}%${ghost ? ` (kept ${(ghost.stats[k].curve[i] * 100).toFixed(0)}%)` : ''}`, s.color])]; tip(c, rows, x + (left ? -10 : 10), T + 10, left); for (const s of now.stats) { c.fillStyle = s.color; c.beginPath(); c.arc(x, Y(s.curve[i]), 3.5, 0, 7); c.fill(); } }
}
function tip(c, rows, x, y, left) { c.font = FONT; const w = Math.max(...rows.map(r => c.measureText(r[0]).width)) + 28, h = rows.length * 17 + 8, x0 = left ? x - w : x; c.fillStyle = 'rgba(7,17,31,.9)'; c.fillRect(x0, y, w, h); rows.forEach(([t, col], i) => { if (i) { c.fillStyle = col; c.fillRect(x0 + 8, y + 12 + i * 17 - 3, 8, 3); } c.fillStyle = INK; c.textAlign = 'left'; c.fillText(t, x0 + (i ? 22 : 8), y + 17 + i * 17); }); }
function drawCost() {
    const b = crisp($('cost')); if (!b || !history.length) return; const [c, W, H] = b, L = 54, R = 14, T = 24, B = 40, last = Math.max(20, history[history.length - 1].i), all = history.flatMap(h => [h.cost, ...h.terms]).filter(v => v > 0.1), top = Math.ceil(Math.log10(Math.max(10, ...all))), low = Math.max(-1, Math.floor(Math.log10(Math.min(1, ...all)))), X = i => L + i / last * (W - L - R), Y = v => T + (top - Math.log10(Math.max(10 ** low, v))) / (top - low) * (H - T - B); frames.cost = { to: px => (px - L) / (W - L - R) * last };
    for (let e = low; e <= top; e++) { seg(c, L, Y(10 ** e), W - R, Y(10 ** e), GRID); text(c, (10 ** e).toLocaleString('en-US'), L - 6, Y(10 ** e) + 4, 'right', DIM); } const step = [5, 10, 20, 50, 100, 200, 500].find(s => last / s <= 7) || 1000; for (let i = 0; i <= last; i += step) text(c, String(i), X(i), H - B + 16, 'center', DIM); text(c, 'Iteration', (L + W - R) / 2, H - 5, 'center', DIM); upright(c, 'Cost, log scale', 12, (T + H - B) / 2);
    let edge = -1e9; for (const h of history) if (h.event === 'apertures' || h.event === 'objectives') { seg(c, X(h.i), T, X(h.i), H - B, 'rgba(237,248,255,.4)', 1, [3, 4]); const t = h.event === 'apertures' ? 'real openings' : 'you changed it', w = c.measureText(t).width; const x = clamp(X(h.i), L + w / 2, W - R - w / 2); if (x - w / 2 > edge + 8) { text(c, t, x, 14, 'center', DIM); edge = x + w / 2; } }
    objectives.forEach((o, k) => path(c, history.map(h => [X(h.i), Y(h.terms[k])]), hue(o.key), 1.6, DASH[o.key])); path(c, history.map(h => [X(h.i), Y(h.cost)]), INK, 2.8); const e = history[history.length - 1]; if (hover.cost === null) text(c, `total ${cost(e.cost)}`, Math.min(X(e.i), W - R - 2), Y(e.cost) - 9, 'right', INK, '600 12px system-ui, sans-serif');
    if (hover.cost !== null) { const h = history.reduce((a, q) => Math.abs(q.i - hover.cost) <= Math.abs(a.i - hover.cost) ? q : a), x = X(h.i), left = x > W * 0.5; seg(c, x, T, x, H - B, 'rgba(237,248,255,.55)'); tip(c, [[`Iteration ${h.i}: total ${cost(h.cost)}`, INK], ...objectives.map((o, k) => [`${title(o)} ${cost(h.terms[k])}`, hue(o.key)])], x + (left ? -10 : 10), T + 4, left); }
}
for (const [id, draw, by] of [['dvh', drawDVH, 1], ['cost', drawCost, 1]]) {
    const el = $(id), set = v => { hover[id] = v; draw(); }, at = e => { if (frames[id]) set(frames[id].to(e.clientX - el.getBoundingClientRect().left)); }; el.addEventListener('pointermove', at); el.addEventListener('pointerdown', at); el.addEventListener('pointerleave', () => set(null)); el.addEventListener('blur', () => set(null));
    el.addEventListener('keydown', e => { const d = { ArrowLeft: -by, ArrowRight: by }[e.key]; if (d) { e.preventDefault(); set(Math.max(0, (hover[id] ?? (id === 'dvh' ? rx() / 2 : history[history.length - 1]?.i ?? 0)) + d)); } });
}

// ── Now against the kept plan ────────────────────────────────────────────────
const machine = a => a ? { mu: a.flat().reduce((t, q) => t + q.mu, 0), time: a.flat().reduce((t, q) => t + q.dt, 0) } : null;
function drawTable() {
    if (!now) return; const P = now.stats[0], K = ghost?.stats[0], m = machine(arcs), k = ghost?.machine, gy = v => `${v.toFixed(1)} Gy`, rows = [['Target D95', P.d95, K?.d95, gy], ['Target D2 (near maximum)', P.d2, K?.d2, gy], ...now.stats.slice(1).flatMap((s, i) => [[`${s.name} mean`, s.mean, ghost?.stats[i + 1].mean, gy], [`${s.name} maximum`, s.max, ghost?.stats[i + 1].max, gy]]), ['Monitor units per fraction', m?.mu, k?.mu, v => v.toFixed(0)], ['Beam-on time', m?.time, k?.time, v => `${v.toFixed(0)} s`]];
    $('table').innerHTML = `<thead><tr><th scope="col">Plan</th><th scope="col">Now</th>${ghost ? `<th scope="col">Kept</th><th scope="col">Change</th>` : ''}</tr></thead><tbody>${rows.map(([n, a, b, f]) => `<tr><th scope="row">${n}</th><td>${a === undefined ? 'no openings yet' : f(a)}</td>${ghost ? `<td>${b === undefined ? '–' : f(b)}</td><td>${a === undefined || b === undefined ? '–' : (d => (Math.abs(d) < 0.05 ? '' : d > 0 ? '+' : '−') + f(Math.abs(d)))(a - b)}</td>` : ''}</tr>`).join('')}</tbody>`;
}

// ── The machine ──────────────────────────────────────────────────────────────
const total = () => arcs ? arcs.flat().reduce((t, q) => t + q.dt, 0) : 0;
const sweep = at => ({ at, deg: clamp(at, 0, 359.9) }); // an opening covers 3° either side of its control point
/** Where delivery stands: which arc and control point, how far through it, and the gantry angle. */
function playhead() {
    let t = state.arcTime, index = 0; for (const [a, list] of arcs.entries()) for (const [i, q] of list.entries()) { if (t < q.dt || (a === 1 && i === 59)) { const part = clamp(t / q.dt, 0, 1); return { arc: a, i, index: index + (part >= 1 ? 1 : 0), part: part >= 1 ? 0 : part, q, ...sweep(q.deg + (a ? -1 : 1) * (6 * part - 3)) }; } t -= q.dt; index++; } }
const shade = v => { const a = [16, 66, 96], b = [150, 232, 252]; return `rgb(${a.map((p, i) => Math.round(p + (b[i] - p) * clamp(v, 0, 1))).join(',')})`; };
const span = {}; /** Edges of the target seen from each control point. */
function targetEdges() { return span[state.site] ??= (() => { const g = grid(), pts = g.vox.filter(p => g.S.ptv.inside(p.x, p.y)), out = []; for (let i = 0; i < 60; i++) { const a = i * 6 * Math.PI / 180, w = pts.map(p => (p.x - g.S.iso[0]) * Math.cos(a) + (p.y - g.S.iso[1]) * Math.sin(a)); out.push([Math.min(...w), Math.max(...w)]); } return out; })(); }
let arcView = null;
function drawArc() {
    const b = crisp($('arc')); if (!b || !now) return; const [c, W, H] = b, L = 52, R = 12, X = d => L + (d + 3) / 360 * (W - L - R), head = arcs ? playhead() : null, w = (W - L - R) / 60, edges = targetEdges(), wide = Math.ceil(Math.max(...edges.flat().map(Math.abs)) + 1), panels = arcs ? [[20, 0.5], [0, 0.2], [0, 0.2]] : [[20, 1]]; arcView = { to: px => (px - L) / (W - L - R) * 360 - 3 };
    const room = H - 20 - 40 - (panels.length - 1) * 26; let y = 20; const boxes = panels.map(([, f]) => { const p = [y, y + room * f / panels.reduce((a, q) => a + q[1], 0)]; y = p[1] + 26; return p; }), [T, B] = boxes[0], Y = v => (T + B) / 2 - v / wide * (B - T) / 2;
    for (let g = 0; g <= 360; g += W < 460 ? 90 : 45) { seg(c, X(g - 3), T, X(g - 3), boxes[boxes.length - 1][1], GRID); text(c, `${g}°`, X(g - 3), H - 22, g === 360 ? 'right' : 'center', DIM); } text(c, 'Gantry angle', (L + W - R) / 2, H - 5, 'center', DIM);
    c.fillStyle = 'rgba(255,112,67,.13)'; c.beginPath(); edges.forEach((e, i) => c.lineTo(X(i * 6), Y(e[1]))); [...edges].reverse().forEach((e, i) => c.lineTo(X((59 - i) * 6), Y(e[0]))); c.fill(); for (const v of [-wide + 1, 0, wide - 1]) { seg(c, L, Y(v), W - R, Y(v), GRID); text(c, v > 0 ? `+${v}` : String(v).replace('-', '−'), L - 6, Y(v) + 4, 'right', DIM); }
    upright(c, 'Across the beam (cm)', 12, (T + B) / 2);
    if (!arcs) { text(c, 'Ideal intensity at 12 angles. No leaves yet.', L, 13); const top = Math.max(...now.intensity.flatMap(s => s.fluence)); for (const s of now.intensity) s.fluence.forEach((f, j) => { if (f < 0.01 * top) return; c.fillStyle = shade(f / top); const a = Y(s.lo + (j + 1) * s.size), z = Y(s.lo + j * s.size); c.fillRect(X(s.deg - 11), a, X(22) - X(0), z - a - 1); }); return; }
    const list = arcs[head.arc], most = Math.max(...arcs.flat().map(q => q.mu)); text(c, `Arc ${head.arc + 1} of 2, turning ${head.arc ? 'anticlockwise' : 'clockwise'}: leaf opening`, L, 13);
    for (const q of list) { const on = q === head.q; c.fillStyle = shade(q.mu / most); c.fillRect(X(q.deg) - w / 2 + 0.75, Y(q.hi), Math.max(1.5, w - 1.5), Y(q.lo) - Y(q.hi)); if (on) { c.strokeStyle = INK; c.lineWidth = 2; c.strokeRect(X(q.deg) - w / 2, Y(q.hi) - 1, w, Y(q.lo) - Y(q.hi) + 2); } }
    const strip = ([t, z], value, max, name, col) => { text(c, name, L, t - 7); const S = v => z - v / max * (z - t); seg(c, L, z, W - R, z, 'rgba(155,184,205,.4)'); text(c, String(+max.toFixed(1)), L - 6, t + 8, 'right', DIM); text(c, '0', L - 6, z + 3, 'right', DIM); for (const q of list) { c.fillStyle = col(q); c.fillRect(X(q.deg) - w / 2 + 0.75, S(value(q)), Math.max(1.5, w - 1.5), z - S(value(q))); } };
    strip(boxes[1], q => q.mu, Math.ceil(most / 5) * 5, 'Monitor units at each control point', q => shade(q.mu / most)); strip(boxes[2], q => q.speed, MACHINE.gantry, 'Gantry speed (° per second)', q => ({ gantry: '#4a90b8', dose: '#c98500', leaves: '#b07fd0' })[q.slow]);
    const x = X(head.at); seg(c, x, T, x, boxes[2][1], INK, 1.5);
}
let three = null;
function drawThree() {
    if (!three) return; const g = grid(); if (!now) { three.update({ site: state.site, grid: g, plan: null, gantry: 0, color: GREEN }); return; }
    if (!arcs) { three.update({ site: state.site, grid: g, plan: { tech: 'imrt', beams: now.intensity }, gantry: 360, color: '#ffa726' }); return; }
    const h = playhead(), beams = arcs[h.arc].map(q => ({ deg: q.deg, mu: q.mu, ap: [{ lo: q.lo, hi: q.hi, w: q.w }] })).sort((a, b) => a.deg - b.deg);
    three.update({ site: state.site, grid: g, plan: { tech: 'vmat', beams }, gantry: h.q.deg, color: GREEN, bar: b => b.mu, delivered: b => h.arc ? b.deg >= h.q.deg : b.deg <= h.q.deg });
}
const WHY = { gantry: 'the gantry is at full speed', dose: 'the gantry waits for the monitor units', leaves: 'the gantry waits for the leaves' };
function drawReadout() {
    const el = $('arc-read'); $('deliver').disabled = !arcs; $('arc-slider').disabled = !arcs; if (!arcs) { el.innerHTML = '<div><dt>Openings</dt><dd>after the first stage</dd></div>'; return; }
    const h = playhead(), all = arcs.flat(), done = all.slice(0, h.index).reduce((t, q) => t + q.mu, 0) + h.part * h.q.mu, sum = machine(arcs), row = ([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`; $('arc-slider').max = total(); if (document.activeElement !== $('arc-slider') || state.delivering) $('arc-slider').value = state.arcTime;
    $('arc-slider').setAttribute('aria-valuetext', `arc ${h.arc + 1}, gantry ${h.deg.toFixed(0)} degrees`);
    el.innerHTML = [['Time', `${state.arcTime.toFixed(0)} of ${sum.time.toFixed(0)} s`], ['Gantry', `arc ${h.arc + 1}, ${h.deg.toFixed(0)}°`], ['Opening', `${(h.q.hi - h.q.lo).toFixed(1)} cm`], ['Monitor units', `${done.toFixed(0)} of ${sum.mu.toFixed(0)}`], ['Dose rate', `${h.q.rate.toFixed(0)} MU/min`], ['Gantry speed', `${h.q.speed.toFixed(1)}°/s`]].map(row).join(''); $('arc-why').textContent = `Here ${WHY[h.q.slow]}.`;
}
function drawMachine() { drawArc(); drawThree(); drawReadout(); }

function moveArc(t) { state.arcTime = clamp(t, 0, total()); if (!parts && arcs && state.arcTime > 0) askParts(); drawSlice(); drawMachine(); }
let asked = null; function askParts() { if (asked === now) return; asked = now; tell('parts'); }
let clock = 0, ticket = 0;
function roll() { cancelAnimationFrame(ticket); clock = performance.now(); const go = t => { if (!state.delivering) return; const dt = Math.min(0.1, (t - clock) / 1000); clock = t; const next = state.arcTime + dt * 8; if (next >= total()) { state.arcTime = total(); state.delivering = false; } else state.arcTime = next; syncButtons(); moveArc(state.arcTime); if (state.delivering) ticket = requestAnimationFrame(go); }; ticket = requestAnimationFrame(go); }
function stopArc() { state.delivering = false; state.arcTime = 0; cancelAnimationFrame(ticket); syncButtons(); }
$('deliver').addEventListener('click', () => { if (state.delivering) { state.delivering = false; syncButtons(); return; } if (state.playing) { tell('play', { on: false }); state.playing = false; } if (state.arcTime >= total() - 0.01) state.arcTime = 0; state.delivering = true; syncButtons(); if (parts) roll(); else askParts(); });
$('arc-slider').addEventListener('input', e => { state.delivering = false; if (state.playing) { tell('play', { on: false }); state.playing = false; } syncButtons(); moveArc(+e.target.value); });
$('arc').addEventListener('click', e => { if (!arcs || !arcView) return; const h = playhead(), deg = arcView.to(e.clientX - $('arc').getBoundingClientRect().left), list = arcs[h.arc], q = list.reduce((a, b) => Math.abs(b.deg - deg) < Math.abs(a.deg - deg) ? b : a); $('arc-slider').value = 0; state.delivering = false; if (state.playing) { tell('play', { on: false }); state.playing = false; } syncButtons(); moveArc((h.arc ? arcs[0].reduce((t, p) => t + p.dt, 0) : 0) + q.start + q.dt / 2); });

// ── Everything together ──────────────────────────────────────────────────────
function drawAll() { drawSlice(); drawDVH(); drawCost(); drawRows(); drawTable(); drawMachine(); drawStatus(); }
function drawStatus() {
    if (!now) { $('status').textContent = 'Setting up…'; return; } const real = now.phase === 'apertures'; $('stage-1').dataset.on = String(!real); $('stage-2').dataset.on = String(real && !now.done); $('stage-3').dataset.on = String(now.done);
    $('status').textContent = `Iteration ${now.iteration}, cost ${cost(now.cost)}`; document.body.dataset.iteration = now.iteration; document.body.dataset.done = String(now.done);
}
function syncButtons() { const p = $('play'); p.textContent = state.playing ? '❚❚ Pause' : '▶ Run'; p.disabled = !!now?.done && !state.playing; $('step').disabled = !!now?.done; $('deliver').textContent = state.delivering ? '❚❚ Pause delivery' : '▶ Deliver the plan'; $('drop').hidden = !ghost; $('ghost-key').hidden = !ghost; }
$('play').addEventListener('click', () => { stopArc(); state.playing = !state.playing; tell('play', { on: state.playing }); syncButtons(); if (now) drawAll(); });
$('step').addEventListener('click', () => { stopArc(); state.playing = false; tell('step'); syncButtons(); });
$('restart').addEventListener('click', () => start());
$('defaults').addEventListener('click', () => { objectives = copy(DEFAULTS[state.site]); buildRows(); changed(); });
$('keep').addEventListener('click', () => { if (!now) return; ghost = { stats: now.stats, machine: machine(arcs) }; $('ghost-key').lastChild.textContent = `kept at iteration ${now.iteration}`; syncButtons(); drawDVH(); drawTable(); });
$('drop').addEventListener('click', () => { ghost = null; syncButtons(); drawDVH(); drawTable(); });
const setup = panel($('setup')); setup.choice('Patient', { prostate: 'Prostate', headneck: 'Head and neck' }, 'prostate', v => { state.site = v; objectives = copy(DEFAULTS[v]); ghost = null; now = null; buildRows(); legend(); start(); });
setup.choice('Pace', { slow: 'Slow', normal: 'Normal', fast: 'Fast' }, 'normal', v => tell('pace', { ms: { slow: 450, normal: 90, fast: 0 }[v] }));
function legend() { $('dvh-key').innerHTML = [['PTV', '#ff7043'], ...ORGANS[state.site].map(o => [o[1], hue(o[0])])].map(([n, c]) => `<li><i style="--c:${c}"></i>${n}</li>`).join(''); }
{ const c = $('scale'), g = c.getContext('2d'); c.width = 300; c.height = 1; for (let i = 0; i < 300; i++) { const [r, q, b] = colour(i / 300 * FULL); g.fillStyle = `rgb(${r},${q},${b})`; g.fillRect(i, 0, 1, 1); } }

$('slice-note').textContent = $('slice-note').dataset.rest; buildRows(); legend(); three = createArcView({ stageEl: $('stage'), wash, playable: false });
let queued = false; const again = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; drawAll(); }); } }; new ResizeObserver(again).observe(slice.parentElement); new ResizeObserver(again).observe($('arc'));
start(!matchMedia('(prefers-reduced-motion: reduce)').matches);
