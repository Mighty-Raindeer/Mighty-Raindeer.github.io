// Drawing helpers for an axial dose slice, shared by the technique and DVH pages.
import { PITCH } from './planner.js';

const CMAP = [[0, [0, 0, 0, 0]], [0.05, [0, 0, 120, 150]], [0.2, [0, 40, 220, 180]], [0.4, [0, 180, 220, 190]], [0.6, [30, 210, 80, 195]], [0.75, [220, 210, 0, 200]], [0.9, [255, 110, 0, 210]], [1, [255, 20, 20, 220]], [1.1, [200, 0, 220, 230]]];
export const FULL = 1.15; // top of the colour scale
export function colour(d) {
    for (let i = 1; i < CMAP.length; i++) if (d <= CMAP[i][0]) { const [a, p] = CMAP[i - 1], [b, q] = CMAP[i], t = (d - a) / (b - a); return p.map((v, k) => v + t * (q[k] - v)); }
    return CMAP[CMAP.length - 1][1];
}
export const LUT = Uint32Array.from({ length: 300 }, (_, i) => { const [r, g, b, a] = colour(i / 200); return (a << 24 | b << 16 | g << 8 | r) >>> 0; });

export function field(g, dose) { const f = new Float32Array(g.nx * g.ny); g.vox.forEach((v, i) => { f[v.k] = dose[i]; }); return f; }
export function sample(g, f, x, y) { // bilinear
    const u = x / PITCH + (g.nx - 1) / 2, v = y / PITCH + (g.ny - 1) / 2, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
    if (i < 0 || j < 0 || i >= g.nx - 1 || j >= g.ny - 1) return 0;
    const k = j * g.nx + i; return (1 - a) * (1 - b) * f[k] + a * (1 - b) * f[k + 1] + (1 - a) * b * f[k + g.nx] + a * b * f[k + g.nx + 1];
}
/** Marching squares over a function of (x, y) in cm. Calls seg(x1, y1, x2, y2). */
export function contour(g, value, level, seg, step = PITCH) {
    const X = g.S.body[0] + 0.3, Y = g.S.body[1] + 0.3, nx = Math.ceil(2 * X / step), ny = Math.ceil(2 * Y / step);
    let above = Array.from({ length: nx + 1 }, (_, i) => value(-X + i * step, -Y));
    for (let j = 1; j <= ny; j++) {
        const y = -Y + j * step, row = Array.from({ length: nx + 1 }, (_, i) => value(-X + i * step, y));
        for (let i = 0; i < nx; i++) {
            const a = above[i], b = above[i + 1], c = row[i + 1], d = row[i], code = (a > level) | (b > level) << 1 | (c > level) << 2 | (d > level) << 3;
            if (!code || code === 15) continue;
            const x0 = -X + i * step, y0 = y - step, t = (p, q) => (level - p) / (q - p) * step, T = [x0 + t(a, b), y0], R = [x0 + step, y0 + t(b, c)], B = [x0 + t(d, c), y], L = [x0, y0 + t(a, d)];
            const E = { 1: [L, T], 2: [T, R], 3: [L, R], 4: [R, B], 5: [L, T, R, B], 6: [T, B], 7: [L, B], 8: [B, L], 9: [B, T], 10: [T, R, B, L], 11: [B, R], 12: [R, L], 13: [R, T], 14: [T, L] }[code];
            for (let k = 0; k < E.length; k += 2) seg(...E[k], ...E[k + 1]);
        }
        above = row;
    }
}
const outlines = {}; // structure contours, cached per site
export const outline = (g, s) => outlines[g.site + s.key] ??= (() => { const o = []; contour(g, s.shape, 0, (...q) => o.push(q), 0.15); return o; })();

/** Size a canvas to its box at device resolution. Returns [context, width, height] in CSS pixels, or null while hidden. */
export function crisp(c) { const w = c.clientWidth, h = c.clientHeight, d = Math.min(devicePixelRatio, 2); if (!w) return null; const W = Math.round(w * d), H = Math.round(h * d); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } const g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h); return [g, w, h]; }

/** Structure outlines and names. X and Y map cm to pixels; only the keys in `strong` are drawn at full strength, if given. */
export function drawStructures(c, g, W, H, X, Y, { labels = true, strong = null } = {}) {
    const S = g.S, faded = s => strong && !strong.includes(s.key);
    for (const s of [...S.oars, S.ptv]) for (const [lw, col] of [[s.key === 'ptv' ? 4.5 : 3.6, 'rgba(7,17,31,.75)'], [s.key === 'ptv' ? 2.6 : 1.8, s.color]]) {
        c.globalAlpha = faded(s) ? 0.5 : 1; c.lineWidth = lw; c.strokeStyle = col; c.beginPath();
        for (const q of outline(g, s)) { c.moveTo(X(q[0]), Y(q[1])); c.lineTo(X(q[2]), Y(q[3])); }
        c.stroke();
    }
    c.globalAlpha = 1; if (!labels) return;
    c.lineJoin = 'round'; c.lineWidth = 3.5; c.strokeStyle = 'rgba(7,17,31,.9)'; c.font = '600 11px system-ui, sans-serif';
    const put = (t, x, y, col, al = 'center') => { c.textAlign = al; c.strokeText(t, x, y); c.fillStyle = col; c.fillText(t, x, y); };
    for (const s of [S.ptv, ...S.oars]) {
        if ('labelTop' in s) { put(s.label, X(s.c[0]), Y(s.labelTop) - 7, s.color); continue; }
        const side = Math.abs(s.c[0]) > 1;
        put(s.label, side ? X(s.c[0]) : X(s.c[0] + s.r[0]) + 8, side ? Y(s.c[1] - s.r[1]) - 7 : Y(s.c[1]) + 4, s.color, side ? 'center' : 'left');
    }
    put('R', 14, H / 2 + 4, '#b9d1e1'); put('L', W - 14, H / 2 + 4, '#b9d1e1'); put('Anterior', W / 2, 13, '#b9d1e1');
}

// ── A whole dose slice: wash, isodose lines and structures ───────────────────
export const LEVELS = [[1, '#fff'], [0.95, '#ffb3a0'], [0.8, '#ffe082'], [0.5, '#b2f5c8'], [0.3, '#9be7ff']];
/** Dose colours at `scale` pixels per voxel. The canvas doubles as the 3D texture. */
export function paintWash(wash, g, f, scale = 3) {
    const w = g.nx * scale, h = g.ny * scale; if (wash.width !== w || wash.height !== h) { wash.width = w; wash.height = h; }
    const ctx = wash.getContext('2d'), im = ctx.createImageData(w, h), px = new Uint32Array(im.data.buffer);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const x = ((i + 0.5) / scale - 0.5 - (g.nx - 1) / 2) * PITCH, y = ((j + 0.5) / scale - 0.5 - (g.ny - 1) / 2) * PITCH; if (!g.body(x, y)) continue;
        px[j * w + i] = LUT[Math.min(299, sample(g, f, x, y) * 200 | 0)];
    }
    ctx.putImageData(im, 0, 0);
}
/** `dose` is per voxel, as a fraction of prescription. Leaves canvas._map, which turns pixels into cm. */
export function drawDoseSlice(canvas, wash, g, dose, { labels = true } = {}) {
    const box = crisp(canvas); if (!box) return; const [c, W, H] = box, S = g.S;
    const k = Math.min(W / (2 * S.body[0] + 3), H / (2 * S.body[1] + 2.4)), X = x => W / 2 + x * k, Y = y => H / 2 + y * k;
    canvas._map = (px, py) => [(px - W / 2) / k, (py - H / 2) / k];
    c.fillStyle = '#0c1a2a'; c.beginPath(); c.ellipse(W / 2, H / 2, S.body[0] * k, S.body[1] * k, 0, 0, 7); c.fill();
    c.font = '600 11px system-ui, sans-serif';
    if (!dose) { c.fillStyle = '#9bb8cd'; c.textAlign = 'center'; c.fillText('Optimising…', W / 2, H / 2); return; }
    const f = field(g, dose); paintWash(wash, g, f); c.imageSmoothingEnabled = true;
    c.drawImage(wash, X(-g.nx * PITCH / 2), Y(-g.ny * PITCH / 2), g.nx * PITCH * k, g.ny * PITCH * k);
    c.strokeStyle = 'rgba(255,255,255,.5)'; c.lineWidth = 1.4; c.beginPath(); c.ellipse(W / 2, H / 2, S.body[0] * k, S.body[1] * k, 0, 0, 7); c.stroke();
    for (const [lv, col] of LEVELS) { c.strokeStyle = col; c.globalAlpha = 0.75; c.lineWidth = 0.9; c.beginPath(); contour(g, (x, y) => g.body(x, y) ? sample(g, f, x, y) : 0, lv, (a, b, d, e) => { if (g.body(a * 1.01, b * 1.01)) { c.moveTo(X(a), Y(b)); c.lineTo(X(d), Y(e)); } }); c.stroke(); }
    c.globalAlpha = 1;
    drawStructures(c, g, W, H, X, Y, { labels });
}
