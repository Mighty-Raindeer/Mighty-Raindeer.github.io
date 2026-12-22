// A VMAT optimiser that can be stepped one iteration at a time. It uses the slice, beam model and dose maths of planner.js, and runs in a worker or in Node.
// Doses are in Gy. An aperture is one opening of the single leaf pair that crosses this slice: [left edge, right edge] in cm at isocentre, and a weight.
import { BIXEL, EDGE, PITCH, SAD, TECHS, depth, project, tmr } from './planner.js';

export const ANGLES = TECHS.vmat.angles, SECTOR = 5, GAP = 0.5, FRACTION = 2; // control points per sector, smallest opening in cm, Gy per fraction
const N = ANGLES.length, SECTORS = N / SECTOR, STRIPS = 2 * SECTOR;

/** Organs as the page lists them; paired organs share one objective. */
export const ORGANS = {
    prostate: [['rectum', 'Rectum', ['rectum']], ['bladder', 'Bladder', ['bladder']], ['femoral', 'Femoral heads', ['femR', 'femL']]],
    headneck: [['cord', 'Spinal cord', ['cord']], ['parotid', 'Parotids', ['parR', 'parL']]]
};
/** Starting objectives: at least, at most, or at most `volume` percent above `dose` Gy. Priority 0 switches one off. */
export const DEFAULTS = {
    prostate: [{ key: 'min', dose: 78, priority: 100 }, { key: 'max', dose: 81, priority: 50 }, { key: 'rectum', dose: 30, volume: 15, priority: 10 }, { key: 'bladder', dose: 25, volume: 15, priority: 10 }, { key: 'femoral', dose: 20, volume: 0, priority: 5 }, { key: 'fall', dose: 0, priority: 2 }],
    headneck: [{ key: 'min', dose: 70, priority: 100 }, { key: 'max', dose: 73, priority: 50 }, { key: 'cord', dose: 15, volume: 0, priority: 20 }, { key: 'parotid', dose: 15, volume: 20, priority: 10 }, { key: 'fall', dose: 0, priority: 2 }]
};

/** Penumbra of one edge and its slope, read between the table entries of planner.js so that small leaf moves count. */
const edge = x => { const t = x * 100 + 2000; if (t <= 0) return EDGE[0]; if (t >= 4000) return EDGE[4000]; const i = t | 0; return EDGE[i] + (EDGE[i + 1] - EDGE[i]) * (t - i); };
const slope = x => { const t = x * 100 + 2000; if (t <= 0 || t >= 4000) return 0; const i = t | 0; return (EDGE[i + 1] - EDGE[i]) * 100; };

export class Optimiser {
    constructor(grid, objectives) {
        const { S, vox } = grid, n = vox.length; this.grid = grid; this.S = S; this.n = n; this.rx = S.rx;
        const ptv = this.ptv = []; vox.forEach((p, i) => { if (S.ptv.inside(p.x, p.y)) ptv.push(i); });
        this.sets = { min: ptv, max: ptv, fall: [] }; for (const [key, , keys] of ORGANS[grid.site]) { const shapes = keys.map(k => S.oars.find(o => o.key === k)); this.sets[key] = []; vox.forEach((p, i) => { if (shapes.some(s => s.inside(p.x, p.y))) this.sets[key].push(i); }); }
        // Outside the target the dose should fall by 28% of the prescription per cm, down to 30%
        this.ring = new Float32Array(n); const target = ptv.map(i => vox[i]), inside = new Set(ptv);
        vox.forEach((p, i) => { if (inside.has(i)) return; let near = 1e9; for (const q of target) near = Math.min(near, (p.x - q.x) ** 2 + (p.y - q.y) ** 2); this.ring[i] = this.rx * Math.max(0.3, 1 - 0.28 * Math.sqrt(near)); if (p.coarse) this.sets.fall.push(i); });
        // Every voxel seen from every control point: sideways position, and dose per unit weight in the open
        this.side = []; this.open = [];
        this.field = ANGLES.map(deg => {
            const q = new Float32Array(n), a = new Float32Array(n); vox.forEach((p, i) => { const [s, t] = project(S, deg, p.x, p.y); q[i] = s; a[i] = tmr(depth(S, deg, p.x, p.y)) * (SAD / (SAD + t)) ** 2; }); this.side.push(q); this.open.push(a);
            const w = ptv.map(i => q[i]); return { lo: Math.min(...w) - 0.7, hi: Math.max(...w) + 0.7, ptv: [Math.min(...w), Math.max(...w)] };
        });
        this.setObjectives(objectives); this.restart();
    }

    setObjectives(list) { // an unchanged list keeps the search memory
        this.objectives = list.map(o => ({ ...o })); const used = new Set(); for (const o of list) if (o.priority > 0) for (const i of this.sets[o.key]) used.add(i); this.used = Int32Array.from(used).sort(); this.forget(); if (this.x) this.state = this.evaluate(this.x);
    }
    forget() { this.memory = []; this.last = null; this.stage = 0; this.still = 0; this.done = false; }

    /** Back to the start: every sector open across the target with the same intensity. */
    restart() {
        this.phase = 'intensity'; this.iteration = 0; this.beams = [];
        for (let s = 0; s < SECTORS; s++) { const i = s * SECTOR + 2, { lo, hi } = this.field[i], m = Math.round((hi - lo) / BIXEL); this.beams.push({ i, lo, size: (hi - lo) / m, m, at: s ? this.beams[s - 1].at + this.beams[s - 1].m : 0 }); }
        const last = this.beams[SECTORS - 1]; this.x = new Float64Array(last.at + last.m).fill(1); this.forget();
        const d = this.dose(this.x, this.ptv); let mean = 0; for (const i of this.ptv) mean += d[i]; this.x.fill(this.rx * this.ptv.length / mean); this.state = this.evaluate(this.x);
    }

    // ── Dose ─────────────────────────────────────────────────────────────────
    /** Dose at the listed voxels (all of them if none are given). */
    dose(x, list) {
        const d = new Float64Array(this.n), count = list ? list.length : this.n;
        if (this.phase === 'intensity') for (const b of this.beams) {
            const q = this.side[b.i], a = this.open[b.i], f = x.subarray(b.at, b.at + b.m);
            for (let c = 0; c < count; c++) { const i = list ? list[c] : c; let v = 0, from = edge(q[i] - b.lo); for (let j = 0; j < b.m; j++) { const to = edge(q[i] - b.lo - (j + 1) * b.size); v += f[j] * (from - to); from = to; } d[i] += v * a[i]; }
        } else for (let k = 0; k < 2 * N; k++) {
            const w = x[3 * k + 2]; if (w <= 0) continue; const l = x[3 * k], r = x[3 * k + 1], q = this.side[k % N], a = this.open[k % N];
            for (let c = 0; c < count; c++) { const i = list ? list[c] : c; d[i] += w * a[i] * (edge(q[i] - l) - edge(q[i] - r)); }
        }
        return d;
    }

    // ── Cost ─────────────────────────────────────────────────────────────────
    /** Cost of each objective: priority times the mean square miss, in Gy². `pull` is how much each voxel's dose adds to the total. */
    judge(d, wantPull) {
        const pull = wantPull ? new Float64Array(this.n) : null, bend = wantPull ? new Float64Array(this.n) : null;
        const terms = this.objectives.map(o => {
            const set = this.sets[o.key], p = o.priority / set.length; if (!p) return 0; let sum = 0;
            const add = (i, miss) => { sum += miss * miss; if (pull) { pull[i] += 2 * p * miss; bend[i] += 2 * p; } };
            if (o.key === 'min') { for (const i of set) if (d[i] < o.dose) add(i, d[i] - o.dose); }
            else if (o.key === 'fall') { for (const i of set) if (d[i] > this.ring[i]) add(i, d[i] - this.ring[i]); }
            else { // the hottest part of the organ, up to the allowed volume, may exceed the limit
                const hot = []; for (const i of set) if (d[i] > o.dose) hot.push(i); const free = Math.floor((o.volume || 0) / 100 * set.length);
                if (free) hot.sort((a, b) => d[b] - d[a]); for (let k = free; k < hot.length; k++) add(hot[k], d[hot[k]] - o.dose);
            }
            return p * sum;
        });
        return { terms, cost: terms.reduce((a, b) => a + b, 0), pull, bend };
    }
    evaluate(x) { const d = this.dose(x, this.used); return { d, ...this.judge(d, false) }; }

    /** Slope of the cost along every variable, and an estimate of its curvature to scale the steps. */
    gradient(x, d) {
        const { pull, bend } = this.judge(d, true), g = new Float64Array(x.length), h = new Float64Array(x.length), list = this.used.filter(i => bend[i] > 0);
        if (this.phase === 'intensity') for (const b of this.beams) {
            const q = this.side[b.i], a = this.open[b.i];
            for (const i of list) { let from = edge(q[i] - b.lo); for (let j = 0; j < b.m; j++) { const to = edge(q[i] - b.lo - (j + 1) * b.size), v = a[i] * (from - to); g[b.at + j] += pull[i] * v; h[b.at + j] += bend[i] * v * v; from = to; } }
        } else for (let k = 0; k < 2 * N; k++) {
            const l = x[3 * k], r = x[3 * k + 1], w = x[3 * k + 2], q = this.side[k % N], a = this.open[k % N];
            for (const i of list) {
                const v = a[i] * (edge(q[i] - l) - edge(q[i] - r)), dl = -w * a[i] * slope(q[i] - l), dr = w * a[i] * slope(q[i] - r), p = pull[i], c = bend[i];
                g[3 * k] += p * dl; h[3 * k] += c * dl * dl; g[3 * k + 1] += p * dr; h[3 * k + 1] += c * dr * dr; g[3 * k + 2] += p * v; h[3 * k + 2] += c * v * v;
            }
        }
        return { g, h };
    }
    /** Keep intensities positive, leaves inside the field and at least 5 mm apart. */
    allowed(x) {
        if (this.phase === 'intensity') { for (let j = 0; j < x.length; j++) if (x[j] < 0) x[j] = 0; return x; }
        for (let k = 0; k < 2 * N; k++) { const { lo, hi } = this.field[k % N], a = 3 * k; let l = Math.max(lo, Math.min(hi - GAP, x[a])), r = Math.max(lo + GAP, Math.min(hi, x[a + 1])); if (r - l < GAP) { const m = (l + r) / 2; l = Math.max(lo, Math.min(hi - GAP, m - GAP / 2)); r = l + GAP; } x[a] = l; x[a + 1] = r; if (x[a + 2] < 0) x[a + 2] = 0; }
        return x;
    }

    /**
     * One iteration. It is accepted only if the cost falls (limited-memory quasi-Newton direction with a backtracking search).
     * The one exception is the step that swaps ideal intensities for real openings, reported as `event: 'apertures'`.
     */
    step() {
        if (this.done) return { event: 'finished' };
        if (this.phase === 'intensity' && (this.stage >= 60 || this.still >= 3)) { this.sequence(); this.iteration++; return { event: 'apertures' }; }
        const { x } = this, before = this.state, { g, h } = this.gradient(x, before.d), n = x.length, top = h.reduce((a, b) => Math.max(a, b), 0) || 1, scale = h.map(v => 1 / (v + 1e-3 * top));
        if (this.last) { const s = x.map((v, i) => v - this.last.x[i]), y = g.map((v, i) => v - this.last.g[i]), sy = dot(s, y); if (sy > 1e-10 * Math.sqrt(dot(s, s) * dot(y, y))) { this.memory.push({ s, y, sy }); if (this.memory.length > 8) this.memory.shift(); } }
        this.last = { x, g }; let next = null;
        for (const plain of this.memory.length ? [false, true] : [true]) {
            const q = Float64Array.from(g); if (this.phase === 'intensity') for (let i = 0; i < n; i++) if (x[i] <= 0 && g[i] > 0) q[i] = 0;
            const hold = q.map((v, i) => v === 0 && g[i] !== 0 ? 1 : 0), used = [];
            if (!plain) for (let k = this.memory.length - 1; k >= 0; k--) { const m = this.memory[k], a = dot(m.s, q) / m.sy; used[k] = a; for (let i = 0; i < n; i++) q[i] -= a * m.y[i]; }
            for (let i = 0; i < n; i++) q[i] *= scale[i];
            if (!plain) for (let k = 0; k < this.memory.length; k++) { const m = this.memory[k], b = dot(m.y, q) / m.sy; for (let i = 0; i < n; i++) q[i] += (used[k] - b) * m.s[i]; }
            for (let i = 0; i < n; i++) if (hold[i]) q[i] = 0; if (dot(q, g) <= 0) continue;
            for (let t = 1, tries = 0; tries < 14; tries++, t *= 0.5) { const trial = this.allowed(x.map((v, i) => v - t * q[i])), e = this.evaluate(trial); if (e.cost < before.cost * (1 - 1e-7)) { next = { trial, e }; break; } }
            if (next) break; this.memory = [];
        }
        this.iteration++; this.stage++;
        if (!next) { if (this.phase === 'intensity') this.still = 3; else this.done = true; return { event: this.done ? 'finished' : 'step' }; }
        this.x = next.trial; this.state = next.e; const gain = 1 - next.e.cost / before.cost; this.still = gain < (this.phase === 'intensity' ? 0.01 : 0.001) ? this.still + 1 : 0;
        if (this.phase === 'apertures' && (this.still >= 8 || this.stage >= 250 || next.e.cost < 1e-6)) this.done = true;
        return { event: this.done ? 'finished' : 'step' };
    }

    /** Sliding window: cut each sector's intensity into ten strips and hand them out, five to each arc, so that the opening sweeps one way and then back. */
    sequence() {
        const out = new Float64Array(6 * N);
        this.beams.forEach((b, s) => {
            const lead = [], trail = []; let up = 0, down = 0, last = 0; for (let j = 0; j < b.m; j++) { const f = this.x[b.at + j]; if (f > last) up += f - last; else down += last - f; last = f; lead.push(down); trail.push(up); }
            for (let q = 0; q < SECTOR; q++) for (const arc of [0, 1]) {
                const strip = s % 2 ? STRIPS - 1 - (2 * q + arc) : 2 * q + arc, at = (strip + 0.5) / STRIPS * up, i = s * SECTOR + q, a = 3 * (arc * N + i); let l = -1, r = -1;
                for (let j = 0; j < b.m; j++) if (lead[j] <= at && trail[j] > at) { if (l < 0) l = j; r = j; }
                if (l < 0) { l = (b.m >> 1) - 1; r = b.m >> 1; }
                out[a] = b.lo + l * b.size; out[a + 1] = b.lo + (r + 1) * b.size; out[a + 2] = up / STRIPS;
            }
        });
        this.phase = 'apertures'; this.x = this.allowed(out); this.forget(); this.state = this.evaluate(this.x);
    }

    // ── What the page shows ──────────────────────────────────────────────────
    apertures() { return this.phase === 'intensity' ? null : Array.from({ length: 2 * N }, (_, k) => ({ arc: k < N ? 0 : 1, deg: ANGLES[k % N], lo: this.x[3 * k], hi: this.x[3 * k + 1], w: this.x[3 * k + 2] })); }
    intensity() { return this.phase !== 'intensity' ? null : this.beams.map(b => ({ deg: ANGLES[b.i], lo: b.lo, size: b.size, fluence: Array.from(this.x.subarray(b.at, b.at + b.m)) })); }
}
const dot = (a, b) => { let t = 0; for (let i = 0; i < a.length; i++) t += a[i] * b[i]; return t; };

/** DVH sampling, matching dvh() in planner.js: 25 points per voxel, interpolated, with the sample list built once. */
export class Sampler {
    constructor(grid) {
        const { S, vox, nx } = grid, SUB = 5, at = new Map(vox.map((p, i) => [p.k, i])); this.rx = S.rx;
        this.list = [['ptv', 'PTV', ['ptv']], ...ORGANS[grid.site]].map(([key, name, keys]) => {
            const tests = keys.map(k => k === 'ptv' ? S.ptv : S.oars.find(o => o.key === k)), idx = [], wt = [];
            for (const p of vox) for (let a = 0; a < SUB; a++) for (let b = 0; b < SUB; b++) { const u = a / SUB, v = b / SUB; if (!tests.some(t => t.inside(p.x + u * PITCH, p.y + v * PITCH))) continue; for (const [k, w] of [[p.k, (1 - u) * (1 - v)], [p.k + 1, u * (1 - v)], [p.k + nx, (1 - u) * v], [p.k + nx + 1, u * v]]) { const i = at.get(k); idx.push(i ?? 0); wt.push(i === undefined ? 0 : w); } }
            return { key, name, color: tests[0].color, idx: Int32Array.from(idx), wt: Float32Array.from(wt) };
        });
    }
    /** For each structure: volume fraction at each percent of prescription up to 130%, and the usual numbers in Gy. */
    read(d) {
        return this.list.map(({ key, name, color, idx, wt }) => {
            const n = idx.length / 4, v = new Float32Array(n); let sum = 0; for (let k = 0, q = 0; k < n; k++, q += 4) sum += v[k] = d[idx[q]] * wt[q] + d[idx[q + 1]] * wt[q + 1] + d[idx[q + 2]] * wt[q + 2] + d[idx[q + 3]] * wt[q + 3]; v.sort();
            const curve = new Float32Array(131); for (let i = 0, j = 0; i <= 130; i++) { const x = i / 100 * this.rx; while (j < n && v[j] < x) j++; curve[i] = 1 - j / n; }
            const D = f => v[Math.max(0, Math.ceil((1 - f) * n) - 1)], above = x => { let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (v[m] < x) lo = m + 1; else hi = m; } return 1 - lo / n; };
            return { key, name, color, curve, mean: sum / n, max: v[n - 1], d95: D(0.95), d2: D(0.02), above };
        });
    }
}

/** Limits of a typical C-arm linac: gantry 4.8 degrees per second, 600 MU per minute, leaves 2.5 cm per second at isocentre. */
export const MACHINE = { gantry: 4.8, rate: 600, leaf: 2.5 };
/**
 * How the linac would deliver one arc, for one fraction. Between control points the slowest of gantry, dose rate and leaves sets the pace.
 * One unit of weight is 1 Gy at dmax at the isocentre distance, taken as 100 MU.
 */
export function delivery(apertures, arc, rx) {
    const list = apertures.filter(a => a.arc === arc); if (arc) list.reverse(); const perMU = FRACTION / rx * 100;
    let time = 0; return list.map((a, i) => {
        const next = list[i + 1], mu = a.w * perMU, travel = next ? Math.max(Math.abs(next.lo - a.lo), Math.abs(next.hi - a.hi)) : 0, limits = { gantry: 6 / MACHINE.gantry, dose: mu / (MACHINE.rate / 60), leaves: travel / MACHINE.leaf };
        const slow = Object.keys(limits).reduce((p, k) => limits[k] > limits[p] + 1e-9 ? k : p, 'gantry'), dt = limits[slow], start = time; time += dt; return { ...a, mu, travel, start, dt, speed: 6 / dt, rate: mu / dt * 60, slow };
    });
}
