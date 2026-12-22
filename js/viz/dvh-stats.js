// DVH numbers for a computed plan. Everything comes from one finely sampled dose map, so curves, statistics,
// constraints and the slice highlight cannot disagree. No page code here, so it can be tested in Node.
import { PITCH } from './planner.js';

export const SUB = 5; // samples per voxel side: 3 mm voxels become 0.6 mm samples
export const CELL = (PITCH / SUB) ** 2; // cm² per sample

/** Structures reported for each site. Paired organs are pooled. */
export const REPORT = {
    prostate: [['ptv', 'PTV', ['ptv']], ['rectum', 'Rectum', ['rectum']], ['bladder', 'Bladder', ['bladder']], ['femoral', 'Femoral Heads', ['femR', 'femL']]],
    headneck: [['ptv', 'PTV', ['ptv']], ['parotid', 'Parotids', ['parR', 'parL']], ['cord', 'Spinal Cord', ['cord']]]
};

// [metric, comparison, limit]. PTV limits were written for the 78 Gy prostate plan and scale with the prescription elsewhere.
export const LIMITS = {
    ptv: [['D95', '≥', 76], ['D2', '≤', 83]],
    rectum: [['V70', '<', 20], ['V50', '<', 50]],
    bladder: [['V70', '<', 35]],
    femoral: [['D5', '<', 50]],
    parotid: [['Mean', '<', 26]],
    cord: [['Max', '<', 45]]
};
const LIMIT_RX = 78;

/** Dose in Gy on the fine lattice, interpolated between voxels. NaN outside the body voxels. */
export function doseMap(grid, total) {
    const { nx, ny, vox, S } = grid, w = nx * SUB, h = ny * SUB, map = new Float32Array(w * h).fill(NaN), f = new Float32Array((nx + 1) * (ny + 1)), W = nx + 1;
    const cell = v => { const i = v.k % nx; return (v.k - i) / nx * W + i; };
    vox.forEach((v, i) => { f[cell(v)] = total[i] * S.rx; });
    for (const v of vox) {
        const k = cell(v), i = v.k % nx, j = (v.k - i) / nx;
        for (let b = 0; b < SUB; b++) for (let a = 0; a < SUB; a++) {
            const u = a / SUB, t = b / SUB;
            map[(j * SUB + b) * w + i * SUB + a] = (1 - t) * ((1 - u) * f[k] + u * f[k + 1]) + t * ((1 - u) * f[k + W] + u * f[k + W + 1]);
        }
    }
    return { map, w, h, at: (i, j) => [(i / SUB - (nx - 1) / 2) * PITCH, (j / SUB - (ny - 1) / 2) * PITCH] };
}

/** Sorted dose samples of one structure, with the usual questions answered by counting them. */
export class Histogram {
    constructor(doses) { this.d = Float32Array.from(doses).sort(); this.n = this.d.length; this.area = this.n * CELL; }
    /** Fraction of the structure receiving at least `gy`. */
    V(gy) { let lo = 0, hi = this.n; while (lo < hi) { const m = (lo + hi) >> 1; if (this.d[m] < gy) lo = m + 1; else hi = m; } return (this.n - lo) / this.n; }
    /** Highest dose that at least the fraction `v` of the structure receives. */
    D(v) { return this.d[Math.max(0, Math.min(this.n - 1, this.n - Math.ceil(v * this.n - 1e-9)))]; }
    /** Near-maximum dose to the hottest `cc`, for a slab `length` cm long. */
    Dcc(cc, length) { return this.D(Math.min(1, cc / (this.area * length))); }
    get min() { return this.d[0]; }
    get max() { return this.d[this.n - 1]; }
    get mean() { return this._mean ??= this.d.reduce((a, b) => a + b, 0) / this.n; }
}

/** Everything the page shows for one plan. */
export function analyse(grid, total) {
    const S = grid.S, m = doseMap(grid, total), report = REPORT[grid.site], shapes = report.map(([, , keys]) => keys.map(k => k === 'ptv' ? S.ptv : S.oars.find(o => o.key === k))), doses = report.map(() => []);
    let hot = 0;
    for (let j = 0; j < m.h; j++) for (let i = 0; i < m.w; i++) {
        const d = m.map[j * m.w + i]; if (Number.isNaN(d)) continue;
        const [x, y] = m.at(i, j); if (d >= S.rx) hot++;
        shapes.forEach((q, k) => { if (q.some(s => s.inside(x, y))) doses[k].push(d); });
    }
    const list = report.map(([key, name, keys], k) => ({ key, name, keys, color: shapes[k][0].color, h: new Histogram(doses[k]) })), ptv = list[0].h;
    return { ...m, rx: S.rx, list, ci: hot * CELL / ptv.area, hi: (ptv.D(0.02) - ptv.D(0.98)) / ptv.D(0.5) };
}

/** Value of a named metric: V70 in %, D95 in Gy, Mean or Max in Gy. */
export function metric(h, name) {
    if (name === 'Mean') return h.mean; if (name === 'Max') return h.max;
    const x = parseFloat(name.slice(1)); return name[0] === 'V' ? h.V(x) * 100 : h.D(x / 100);
}
export function constraints(a) {
    return a.list.flatMap(s => LIMITS[s.key].map(([name, op, lim]) => {
        const limit = s.key === 'ptv' ? lim * a.rx / LIMIT_RX : lim, value = metric(s.h, name);
        const ok = { '<': value < limit, '≤': value <= limit, '≥': value >= limit }[op];
        // A miss by less than 5% of the limit is a warning, as before
        return { structure: s.name, name, op, limit, unit: name[0] === 'V' ? '%' : ' Gy', value, status: ok ? 'pass' : Math.abs(value - limit) / limit < 0.05 ? 'warning' : 'fail' };
    }));
}
