// A small 2D treatment planner for the technique comparison. Single axial slice, water-equivalent, 6 MV-like beams.
// Coordinates in cm: x to the viewer's right (patient left), y posterior (down). No rendering here, so it can be tested in Node.

export const SAD = 100, PITCH = 0.3, BIXEL = 0.5;
// Structures are implicit shapes: positive inside, zero on the surface, so outlines can be traced smoothly
const form = (cx, cy, rx, ry) => (x, y) => 1 - ((x - cx) / rx) ** 2 - ((y - cy) / ry) ** 2;
const ell = (...a) => { const f = form(...a); return (x, y) => f(x, y) >= 0; };
const solid = shape => ({ shape, inside: (x, y) => shape(x, y) >= 0 });
const oar = (key, label, color, cx, cy, rx, ry, limit, weight) => ({ key, label, color, c: [cx, cy], r: [rx, ry], ...solid(form(cx, cy, rx, ry)), limit, weight });

// limit: fraction of prescription above which the optimiser pushes back
export const SITES = {
    prostate: {
        rx: 78, body: [18, 11.5], iso: [0, 1],
        ptv: { key: 'ptv', label: 'PTV', color: '#ff7043', c: [0, 1], r: [3.3, 2.7], ...solid(form(0, 1, 3.3, 2.7)) },
        oars: [oar('bladder', 'Bladder', '#fdd835', 0, -3.4, 4.2, 2.3, 0.35, 0.5), oar('rectum', 'Rectum', '#64b5f6', 0, 5.1, 1.9, 1.9, 0.35, 1.2),
            oar('femR', 'Femoral head R', '#cfd8dc', -9.2, 1.4, 2.4, 2.4, 0.4, 0.5), oar('femL', 'Femoral head L', '#cfd8dc', 9.2, 1.4, 2.4, 2.4, 0.4, 0.5)],
        dvh: [['ptv', 'PTV', ['ptv']], ['rectum', 'Rectum', ['rectum']], ['bladder', 'Bladder', ['bladder']]]
    },
    headneck: {
        rx: 70, body: [7.4, 6.8], iso: [0, -0.2],
        // Pharynx plus nodes wraps round the cord: the concave shape that made the case for IMRT
        ptv: { key: 'ptv', label: 'PTV (pharynx + nodes)', color: '#ff7043', c: [0, -1.6], r: [4, 2.9], labelTop: -2.9, ...solid((x, y) => Math.min(form(0, 0, 4, 2.9)(x, y), -form(0, 2.6, 1.9, 2.3)(x, y))) },
        oars: [oar('parR', 'Parotid R', '#ce93d8', -5.4, -0.6, 1.1, 1.8, 0.3, 0.6), oar('parL', 'Parotid L', '#ce93d8', 5.4, -0.6, 1.1, 1.8, 0.3, 0.6),
            oar('cord', 'Spinal cord', '#4dd0e1', 0, 2.8, 0.6, 0.6, 0.35, 6)],
        dvh: [['ptv', 'PTV', ['ptv']], ['parotids', 'Parotids', ['parR', 'parL']], ['cord', 'Cord', ['cord']]]
    }
};
export const TECHS = {
    '3dcrt': { name: '3D-CRT', angles: [0, 90, 180, 270] },
    imrt: { name: 'IMRT', angles: Array.from({ length: 7 }, (_, i) => i * 360 / 7) },
    vmat: { name: 'VMAT', angles: Array.from({ length: 60 }, (_, i) => i * 6) }
};

const erf = x => { const t = 1 / (1 + 0.3275911 * Math.abs(x)), y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x < 0 ? -y : y; };
/** 6 MV tissue-phantom ratio, near enough: TMR about 0.76 at 10 cm, dmax near 1.5 cm. */
export const tmr = d => d <= 0 ? 0 : (1 - 0.65 * Math.exp(-d / 0.42)) * Math.exp(-0.032 * Math.max(0, d - 1.5));

export function buildGrid(site) {
    const S = SITES[site], [bx, by] = S.body, nx = 2 * Math.ceil(bx / PITCH) + 1, ny = 2 * Math.ceil(by / PITCH) + 1, body = ell(0, 0, bx, by), vox = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = (i - (nx - 1) / 2) * PITCH, y = (j - (ny - 1) / 2) * PITCH; if (body(x, y)) vox.push({ x, y, k: j * nx + i, coarse: i % 2 === 0 && j % 2 === 0 }); }
    return { site, S, nx, ny, vox, body };
}
/** Source direction for an IEC gantry angle: 0° above the patient, 90° at the patient's left (HFS). */
export const axes = deg => { const a = deg * Math.PI / 180; return { u: [-Math.sin(a), Math.cos(a)], v: [Math.cos(a), Math.sin(a)] }; };
export function project(S, deg, x, y) { // lateral position at isocentre and distance past isocentre
    const { u, v } = axes(deg), rx = x - S.iso[0], ry = y - S.iso[1], t = rx * u[0] + ry * u[1];
    return [(rx * v[0] + ry * v[1]) * SAD / (SAD + t), t];
}
export function depth(S, deg, x, y) { // path length inside the body ellipse
    const { u } = axes(deg), sx = S.iso[0] - SAD * u[0], sy = S.iso[1] - SAD * u[1], dx = x - sx, dy = y - sy, L = Math.hypot(dx, dy), [a, b] = S.body;
    const A = (dx / a) ** 2 + (dy / b) ** 2, B = 2 * (sx * dx / (a * a) + sy * dy / (b * b)), C = (sx / a) ** 2 + (sy / b) ** 2 - 1, q = B * B - 4 * A * C;
    return q <= 0 ? 0 : (1 - (-B - Math.sqrt(q)) / (2 * A)) * L;
}

// Lateral dose spread of an edge, tabulated once: sharp penumbra plus 15% broad scatter
export const EDGE = Float32Array.from({ length: 4001 }, (_, i) => { const x = (i - 2000) * 0.01, g = s => 0.5 * (1 + erf(x / (Math.SQRT2 * s))); return 0.85 * g(0.35) + 0.15 * g(2); });
const edge = x => EDGE[Math.max(0, Math.min(4000, Math.round(x * 100) + 2000))];

export function plan(grid, tech) {
    const { S, vox } = grid, n = vox.length;
    const cls = vox.map(p => S.ptv.inside(p.x, p.y) ? { ptv: true } : S.oars.find(o => o.inside(p.x, p.y)) || null);
    const ptvVox = vox.filter((_, i) => cls[i]?.ptv);
    // Optimise on every other voxel in each direction; the final dose uses them all
    const opt = vox.map((_, i) => i).filter(i => vox[i].coarse), nc = opt.length;
    const goal = new Float32Array(nc), weight = new Float32Array(nc), upper = new Uint8Array(nc);
    opt.forEach((i, k) => {
        const p = vox[i], c = cls[i]; if (c?.ptv) { goal[k] = 1.03; weight[k] = 15; return; }
        let near = 1e9; for (const q of ptvVox) near = Math.min(near, (p.x - q.x) ** 2 + (p.y - q.y) ** 2); near = Math.sqrt(near);
        // Normal tissue: dose should fall off with distance from the target, faster inside an organ at risk
        upper[k] = 1; goal[k] = Math.max(0.3, 1 - 0.28 * near); weight[k] = 0.12;
        if (c) { goal[k] = Math.min(goal[k], Math.max(c.limit, 0.95 - 0.55 * near)); weight[k] = c.weight; }
    });
    const along = (deg, t, p) => tmr(depth(S, deg, p.x, p.y)) * (SAD / (SAD + t)) ** 2;
    // Beam's-eye extent of the PTV sets the field, with a margin for penumbra
    const beams = TECHS[tech].angles.map(deg => {
        const w = ptvVox.map(p => project(S, deg, p.x, p.y)[0]), lo = Math.min(...w) - 0.7, hi = Math.max(...w) + 0.7, m = Math.round((hi - lo) / BIXEL), size = (hi - lo) / m;
        const A = Array.from({ length: m }, () => new Float32Array(nc));
        opt.forEach((i, k) => { const p = vox[i], [q, t] = project(S, deg, p.x, p.y), d = along(deg, t, p); for (let j = 0; j < m; j++) A[j][k] = d * (edge(q - lo - j * size) - edge(q - lo - (j + 1) * size)); });
        return { deg, lo, size, m, A, ap: [{ l: 0, r: m - 1, w: 1 }], x: new Float64Array(m).fill(1) };
    });
    // VMAT: 30° sectors of five control points. Fluence is optimised at each sector's centre, then delivered as moving apertures.
    const SECTOR = 5, SEQUENCE = tech === 'vmat' ? 90 : 0;
    if (SEQUENCE) beams.forEach((b, i) => { if (i % SECTOR !== 2) b.x.fill(0); });
    const sequence = () => {
        for (let s = 0; s < beams.length; s += SECTOR) {
            // Sliding window: a strip opens when the leading leaf passes it and closes when the trailing leaf does.
            const c = beams[s + 2], lead = [], trail = []; let up = 0, down = 0, last = 0;
            for (const f of c.x) { if (f > last) up += f - last; else down += last - f; last = f; lead.push(down); trail.push(up); }
            const steps = 2 * SECTOR; // two arcs, one aperture each per control point
            for (let q = 0; q < SECTOR; q++) {
                const b = beams[s + q];
                b.ap = [q, SECTOR + q].map(k => {
                    const at = (k + 0.5) / steps * up; let l = -1, r = -1;
                    for (let j = 0; j < c.m; j++) if (lead[j] <= at && trail[j] > at) { if (l < 0) l = j; r = j; }
                    const to = j => Math.max(0, Math.min(b.m, Math.round((c.lo + j * c.size - b.lo) / b.size)));
                    l = Math.min(to(l), b.m - 1); return { l, r: Math.max(l, to(r + 1) - 1), w: up / steps };
                });
            }
        }
    };
    const D = new Float32Array(nc), WG = new Float32Array(nc), WD = new Float32Array(nc);
    let free = tech === 'imrt' || SEQUENCE > 0;
    const fluence = b => { if (!free) { b.x.fill(0); for (const a of b.ap) for (let j = a.l; j <= a.r; j++) b.x[j] += a.w; } };
    const dose = () => { D.fill(0); for (const b of beams) for (let j = 0; j < b.m; j++) { const f = b.x[j]; if (f > 0) { const a = b.A[j]; for (let k = 0; k < nc; k++) D[k] += f * a[k]; } } };
    beams.forEach(fluence); dose();
    let mean = 0, c = 0; for (let k = 0; k < nc; k++) if (!upper[k]) { mean += D[k]; c++; } mean /= c;
    beams.forEach(b => { b.ap.forEach(a => { a.w /= mean; }); for (let j = 0; j < b.m; j++) b.x[j] /= mean; });
    // Multiplicative updates keep every weight positive: num/den > 1 means more is still needed there
    const rounds = { '3dcrt': 25, imrt: 160, vmat: 200 }[tech];
    for (let it = 0; it < rounds; it++) {
        if (SEQUENCE && it === SEQUENCE) { sequence(); free = false; beams.forEach(fluence); }
        dose(); for (let k = 0; k < nc; k++) { const w = upper[k] && D[k] <= goal[k] ? 0 : weight[k]; WG[k] = w * goal[k]; WD[k] = w * D[k]; }
        for (const b of beams) {
            if (free && !b.x.some(v => v > 0)) continue;
            const num = new Float64Array(b.m), den = new Float64Array(b.m);
            for (let j = 0; j < b.m; j++) { const a = b.A[j]; let p = 0, q = 0; for (let k = 0; k < nc; k++) { p += a[k] * WG[k]; q += a[k] * WD[k]; } num[j] = p; den[j] = q; }
            if (free) { for (let j = 0; j < b.m; j++) b.x[j] *= den[j] ? num[j] / den[j] : 1; continue; }
            for (const a of b.ap) { // one weight for the whole opening
                let p = 0, q = 0; for (let j = a.l; j <= a.r; j++) { p += num[j]; q += den[j]; } if (q) a.w *= (p / q) ** 1.5;
                if (SEQUENCE && it < rounds - 40 && it % 4 === 0) { // move a leaf bank one step where that clearly helps
                    const good = j => num[j] > den[j] * 1.004, bad = j => num[j] < den[j] * 0.996;
                    if (a.l < a.r && bad(a.l)) a.l++; else if (a.l > 0 && good(a.l - 1)) a.l--;
                    if (a.r > a.l && bad(a.r)) a.r--; else if (a.r < b.m - 1 && good(a.r + 1)) a.r++;
                }
            }
            fluence(b);
        }
    }
    // Final dose, one map per beam, normalised so 95% of the PTV gets the prescription
    const total = new Float32Array(n), parts = beams.map(b => {
        const prof = Float32Array.from({ length: 1201 }, (_, i) => { const q = (i - 600) * 0.05; let v = 0; for (let j = 0; j < b.m; j++) if (b.x[j] > 0) v += b.x[j] * (edge(q - b.lo - j * b.size) - edge(q - b.lo - (j + 1) * b.size)); return v; });
        return Float32Array.from(vox, p => { const [q, t] = project(S, b.deg, p.x, p.y), f = Math.max(0, Math.min(1199.99, q / 0.05 + 600)), i = Math.floor(f); return along(b.deg, t, p) * (prof[i] + (f - i) * (prof[i + 1] - prof[i])); });
    });
    parts.forEach(d => { for (let i = 0; i < n; i++) total[i] += d[i]; });
    const sorted = Array.from(total).filter((_, i) => cls[i]?.ptv).sort((a, b) => a - b), k = 1 / sorted[Math.floor(0.05 * sorted.length)];
    parts.forEach(d => { for (let i = 0; i < n; i++) d[i] *= k; }); for (let i = 0; i < n; i++) total[i] *= k;
    return { tech, total, parts, beams: beams.map(b => ({ deg: b.deg, lo: b.lo, size: b.size, fluence: Array.from(b.x, v => v * k), ap: b.ap.map(a => ({ lo: b.lo + a.l * b.size, hi: b.lo + (a.r + 1) * b.size, w: a.w * k })) })) };
}

/** Cumulative DVH as volume fraction at each dose step. */
export function dvh(grid, total, keys, step = 0.01, max = 1.25) {
    const { S, vox, nx } = grid, tests = keys.map(k => k === 'ptv' ? S.ptv : S.oars.find(o => o.key === k)), d = [], f = new Float32Array(nx * grid.ny);
    vox.forEach((p, i) => { f[p.k] = total[i]; });
    // Interpolate between voxels so small structures give smooth curves
    const SUB = 5; vox.forEach(p => { for (let a = 0; a < SUB; a++) for (let b = 0; b < SUB; b++) { const u = a / SUB, v = b / SUB; if (tests.some(t => t.inside(p.x + u * PITCH, p.y + v * PITCH))) d.push((1 - v) * ((1 - u) * f[p.k] + u * f[p.k + 1]) + v * ((1 - u) * f[p.k + nx] + u * f[p.k + nx + 1])); } });
    d.sort((a, b) => a - b);
    const v = []; let j = 0; for (let x = 0; x <= max + 1e-9; x += step) { while (j < d.length && d[j] < x) j++; v.push(1 - j / d.length); }
    return { v, mean: d.reduce((a, b) => a + b, 0) / d.length, max: d[d.length - 1], at: x => d.filter(q => q >= x).length / d.length, D: f => d[Math.max(0, Math.ceil((1 - f) * d.length) - 1)] ?? 0 };
}
