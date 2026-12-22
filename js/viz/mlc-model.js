// Simulated MLC picket fence and its analysis. No DOM: runs in a worker, in the page and in Node.
// Everything is in millimetres in the isocentre plane, seen from the source: x along leaf travel (bank A, the X2 side, at +x),
// y towards the gantry. The imager sits at 100 cm, so its pixels are their true size.

/** 60 leaf pairs as [centre, width]: 10 mm wide at the ends, 5 mm in the central 20 cm. Pair 1 is at -y. */
export const LEAVES = [...Array.from({ length: 10 }, (_, i) => [-195 + 10 * i, 10]), ...Array.from({ length: 40 }, (_, i) => [-97.5 + 5 * i, 5]), ...Array.from({ length: 10 }, (_, i) => [105 + 10 * i, 10])];
export const PLAN = { pickets: [-90, -60, -30, 0, 30, 60, 90], gap: 10, dlg: 1.6 };
export const IMAGE = { pitch: 0.336, nx: 671, ny: 1221 }; // the part of a 1280 x 1280 panel that the test uses
export const PHYSICS = { sigma: 1.5, leak: 0.014, leakMin: 0.0106, leakMax: 0.0187, leakWidth: 0.84 };
export const NO_ERROR = { leaf: 31, side: 'A', leafError: 0, bankA: 0, bankB: 0, sag: 0, rotation: 0 };

const RAD = Math.PI / 180, N = PLAN.pickets.length;
export const HALF = (PLAN.gap + PLAN.dlg) / 2; // planned half width of a picket in the image
const median = a => { const s = Float64Array.from(a).sort(), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };

// Normal cumulative distribution, tabulated
const CDF = (() => { const n = 4001, t = new Float64Array(n), h = 10 / (n - 1), f = z => Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI); for (let i = 1; i < n; i++) { const z = -5 + (i - 1) * h; t[i] = t[i - 1] + h / 6 * (f(z) + 4 * f(z + h / 2) + f(z + h)); } return t; })();
const cdf = z => { if (z <= -5) return 0; if (z >= 5) return 1; const u = (z + 5) * 400, i = Math.floor(u); return i >= 4000 ? 1 : CDF[i] + (CDF[i + 1] - CDF[i]) * (u - i); };

export function random(seed) { return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** How far each bank's leaves sit from plan, along +x. At gantry 90 the +x side points at the floor. */
export function leafErrors(e, gantry = 0) {
    const fall = e.sag * Math.sin(gantry * RAD), out = { A: new Float64Array(60).fill(e.bankA + fall), B: new Float64Array(60).fill(e.bankB + fall) };
    if (e.leafError) out[e.side][e.leaf - 1] += e.leafError;
    return out;
}

/** Along y: which leaves a point sees through the blur, and the leakage there. The same for every image. */
let ACROSS = null;
function across() {
    const { sigma, leakMin, leakMax, leakWidth } = PHYSICS, step = 0.05, y0 = -212, rows = Math.round(424 / step) + 1, first = new Uint8Array(rows), weight = new Float32Array(rows * 4), leak = new Float32Array(rows);
    for (let r = 0; r < rows; r++) {
        const y = y0 + r * step, seen = LEAVES.map(([m, w]) => cdf((y - m + w / 2) / sigma) - cdf((y - m - w / 2) / sigma)), hit = seen.findIndex(v => v > 1e-4); if (hit < 0) continue;
        const k = first[r] = Math.min(hit, 56); for (let j = 0; j < 4; j++) weight[r * 4 + j] = seen[k + j];
        const joint = Math.min(...LEAVES.map(([m, w]) => Math.abs(y - m + w / 2)), Math.abs(y - 200)), inside = cdf((y + 200) / sigma) - cdf((y - 200) / sigma);
        leak[r] = inside * (leakMin + (leakMax - leakMin) * Math.exp(-0.5 * (joint / leakWidth) ** 2));
    }
    return { first, weight, leak, step, y0, rows };
}

/** The image: open beam through each picket, plus what the closed leaves let through during every segment. 1 = open beam for one segment. */
export function simulate(errors, { gantry = 0, noise = 0.01, seed = 1 } = {}) {
    const { nx, ny, pitch } = IMAGE, { sigma } = PHYSICS, out = new Float32Array(nx * ny), pos = leafErrors(errors, gantry), c = Math.cos(errors.rotation * RAD), s = Math.sin(errors.rotation * RAD);
    const { first, weight, leak, step, y0, rows } = ACROSS ??= across();
    const reach = HALF + 5 * sigma + 4;
    for (let j = 0, p = 0; j < ny; j++) {
        const y = (j - (ny - 1) / 2) * pitch;
        for (let i = 0; i < nx; i++, p++) {
            const x = (i - (nx - 1) / 2) * pitch, u = x * c + y * s, r = Math.round((y * c - x * s - y0) / step); if (r < 0 || r >= rows) continue;
            const T = leak[r]; let v = N * T; const k = Math.round(u / 30), d = u - 30 * k;
            if (k >= -3 && k <= 3 && Math.abs(d) < reach) { const f = first[r]; let open = 0; for (let q = 0; q < 4; q++) { const w = weight[r * 4 + q]; if (w > 1e-4) open += w * (cdf((d + HALF - pos.B[f + q]) / sigma) - cdf((d - HALF - pos.A[f + q]) / sigma)); } v += open * (1 - T); }
            out[p] = v;
        }
    }
    if (noise > 0) { // quantum noise: grows with the square root of the signal
        const rnd = random(seed), bank = new Float32Array(65536); for (let i = 0; i < 65536; i += 2) { const a = Math.sqrt(-2 * Math.log(1 - rnd())), b = 2 * Math.PI * rnd(); bank[i] = a * Math.cos(b); bank[i + 1] = a * Math.sin(b); }
        let q = seed * 7919 | 0;
        for (let p = 0; p < out.length; p++) if (out[p] > 0) out[p] += noise * Math.sqrt(out[p]) * bank[(q = Math.imul(q, 1664525) + 1013904223 | 0) >>> 16];
    }
    return { data: out, nx, ny, pitch };
}

const LINES = [-0.2, -0.1, 0, 0.1, 0.2]; // sample lines across the middle of a leaf, in leaf widths
const REACH = 14.5, STEP = 0.25, COUNT = 2 * Math.round(REACH / STEP) + 1;

/** Mean profile along x across the middle of one leaf, centred on `at`, in axes turned by `angle` degrees. */
export function profile(img, leaf, at, angle = 0, reach = REACH, step = STEP) {
    const { data, nx, ny, pitch } = img, c = Math.cos(angle * RAD), s = Math.sin(angle * RAD), [m, w] = LEAVES[leaf], n = 2 * Math.round(reach / step) + 1, out = new Float64Array(n);
    for (const q of LINES) { const v = m + q * w; for (let i = 0; i < n; i++) {
        const u = at - reach + i * step, X = (u * c - v * s) / pitch + (nx - 1) / 2, Y = (u * s + v * c) / pitch + (ny - 1) / 2, a = Math.max(0, Math.min(nx - 2, Math.floor(X))), b = Math.max(0, Math.min(ny - 2, Math.floor(Y))), f = X - a, g = Y - b, k = b * nx + a;
        out[i] += ((1 - f) * (1 - g) * data[k] + f * (1 - g) * data[k + 1] + (1 - f) * g * data[k + nx] + f * g * data[k + nx + 1]) / LINES.length;
    } }
    return out;
}
/** Where a profile crosses a level, walking out from its peak. A straight line through the points around the crossing steadies it against noise. */
function crossing(p, from, dir, level) {
    for (let i = from; i > 1 && i < p.length - 2; i += dir) if (p[i] >= level && p[i + dir] < level) {
        let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0; for (let j = i - 2; j <= i + 2; j++) { if (j < 0 || j >= p.length) continue; n++; sx += j; sy += p[j]; sxx += j * j; sxy += j * p[j]; }
        const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx), x = (level - (sy - slope * sx) / n) / slope;
        return Math.abs(x - i) < 3 ? x : i + dir * (p[i] - level) / (p[i] - p[i + dir]);
    }
    return NaN;
}
/** The two half-height edges of a picket, and the blur they show. */
export function edges(p, at, reach = REACH, step = STEP) {
    const n = p.length; let top = 0, k = 0; for (let i = 2; i < n - 2; i++) { const v = p[i - 2] + p[i - 1] + p[i] + p[i + 1] + p[i + 2]; if (v > top) { top = v; k = i; } }
    // First guess from the brightest five points, then again from the level across the middle of the picket
    const floor = Math.round(2 / step), low = Math.min(median(p.slice(0, floor)), median(p.slice(n - floor))), side = Math.round(1.2 / step); let high = top / 5, L, R;
    for (let pass = 0; pass < 2; pass++) {
        L = crossing(p, k, -1, (high + low) / 2); R = crossing(p, k, 1, (high + low) / 2); if (!Number.isFinite(L + R)) return { left: NaN, right: NaN, blur: NaN, high, low };
        if (pass) break; k = Math.round((L + R) / 2); let t = 0; for (let i = k - side; i <= k + side; i++) t += p[i]; high = t / (2 * side + 1);
    }
    const X = i => at - reach + i * step, q = f => low + f * (high - low);
    return { left: X(L), right: X(R), blur: (crossing(p, k, 1, q(0.2)) - crossing(p, k, 1, q(0.8)) + crossing(p, k, -1, q(0.8)) - crossing(p, k, -1, q(0.2))) / 2 * step / 1.6832, high, low };
}
/** Width at half height is not the true width once a picket is narrower than about four blurs. This undoes that. */
function trueWidth(fwhm, sigma) {
    if (fwhm > 6 * sigma) return fwhm;
    let lo = 0.2, hi = fwhm + 1; for (let i = 0; i < 24; i++) { const t = (lo + hi) / 2, h = t / 2 / sigma, f = fwhm / 2 / sigma, high = (2 * cdf(h) - 1 + 2 * (cdf(h + 0.4) - cdf(0.4 - h))) / 3; if (cdf(f + h) - cdf(f - h) < high / 2) lo = t; else hi = t; }
    return (lo + hi) / 2;
}

/** Find the pickets from the column sums: centres of the bright bands, in mm. */
export function findPickets(img) {
    const { data, nx, ny, pitch } = img, sum = new Float64Array(nx); for (let j = 0, p = 0; j < ny; j++) for (let i = 0; i < nx; i++, p++) sum[i] += data[p] / ny;
    const s = sum.map((_, i) => { let t = 0; for (let k = -4; k <= 4; k++) t += sum[Math.max(0, Math.min(nx - 1, i + k))]; return t / 9; }), low = Math.min(...s), level = low + 0.4 * (Math.max(...s) - low), found = [];
    for (let i = 0, a = -1, m = 0, w = 0; i <= nx; i++) { const on = i < nx && s[i] > level; if (on) { if (a < 0) { a = i; m = w = 0; } m += i * (s[i] - level); w += s[i] - level; } else if (a >= 0) { if ((i - a) * pitch > 3) found.push((m / w - (nx - 1) / 2) * pitch); a = -1; } }
    return found;
}

/**
 * Measure the image. It gets the image, the plan (picket positions, gap, leaf layout) and the accepted leaf gap, and nothing about injected errors.
 * Leaf errors are along +x from the planned edge, in the collimator's own axes: rotation is taken out first and reported by itself.
 */
export function analyse(img) {
    const found = findPickets(img); if (found.length !== N) return { ok: false, found };
    const measure = angle => { const L = [], R = [], B = []; for (let i = 0; i < 60; i++) for (let k = 0; k < N; k++) { const at = PLAN.pickets[k], e = edges(profile(img, i, at, angle), at); L.push(e.left); R.push(e.right); B.push(e.blur); } return { L, R, B }; };
    // Rotation: the median slope of picket centres against leaf position, which one bad leaf cannot pull
    let angle = 0, m = null;
    for (let pass = 0; pass < 3; pass++) {
        m = measure(angle); const slopes = []; for (let i = 0; i < 30; i++) for (let k = 0; k < N; k++) { const a = i * N + k, b = (i + 30) * N + k, d = (m.L[b] + m.R[b] - m.L[a] - m.R[a]) / 2 / (LEAVES[i + 30][0] - LEAVES[i][0]); if (Number.isFinite(d)) slopes.push(d); }
        const turn = -Math.atan(median(slopes)) / RAD; if (pass === 2) break; angle += turn;
    }
    const sigma = median(m.B.filter(Number.isFinite));
    for (let i = 0; i < 60 * N; i++) { const grow = (trueWidth(m.R[i] - m.L[i], sigma) - (m.R[i] - m.L[i])) / 2; if (Number.isFinite(grow)) { m.R[i] += grow; m.L[i] -= grow; } }
    const A = unmix(m.R, k => PLAN.pickets[k] + HALF, sigma), B = unmix(m.L, k => PLAN.pickets[k] - HALF, sigma);
    const row = e => Array.from({ length: 60 }, (_, i) => { const v = Array.from(e.slice(i * N, i * N + N)); return { mean: v.reduce((a, b) => a + b, 0) / N, min: Math.min(...v), max: Math.max(...v), all: v }; });
    const a = row(A), b = row(B), bankA = median(a.map(r => r.mean)), bankB = median(b.map(r => r.mean));
    return { ok: true, found, rotation: angle, sigma, A: a, B: b, bankA, bankB, shift: (bankA + bankB) / 2, gap: bankA - bankB };
}
/** Blur mixes each leaf's edge with its neighbours'. Adjust the leaf positions until the blurred edges match the measured ones. */
function unmix(measured, planned, sigma) {
    const seen = LEAVES.map(([m, w]) => LEAVES.map(([c, h], j) => { let t = 0; for (const q of LINES) { const y = m + q * w; t += cdf((y - c + h / 2) / sigma) - cdf((y - c - h / 2) / sigma); } return [j, t / LINES.length]; }).filter(q => q[1] > 1e-3)).map(r => { const t = r.reduce((s, q) => s + q[1], 0); return r.map(q => [q[0], q[1] / t]); });
    const out = new Float64Array(60 * N);
    for (let k = 0; k < N; k++) {
        const goal = Float64Array.from({ length: 60 }, (_, i) => { const v = measured[i * N + k] - planned(k); return Number.isFinite(v) ? v : 0; }), e = Float64Array.from(goal);
        for (let turn = 0; turn < 8; turn++) {
            const next = e.map((v, i) => { let lo = Infinity, hi = -Infinity; for (const [j] of seen[i]) { lo = Math.min(lo, e[j]); hi = Math.max(hi, e[j]); } for (let q = 0; q < 14 && hi - lo > 1e-4; q++) { const x = (lo + hi) / 2; let t = 0; for (const [j, w] of seen[i]) t += w * cdf((x - e[j]) / sigma); if (t < 0.5) lo = x; else hi = x; } return v + goal[i] - (lo + hi) / 2; });
            e.set(next);
        }
        for (let i = 0; i < 60; i++) out[i * N + k] = e[i];
    }
    return out;
}

/** Leaf errors as judged: against the beam axis, or against the other leaves of the same bank (which hides anything the whole bank does). */
export function judged(a, reference = 'axis') {
    const off = reference === 'axis' ? { A: 0, B: 0 } : { A: a.bankA, B: a.bankB };
    return Object.fromEntries(['A', 'B'].map(s => [s, a[s].map(r => { const min = r.min - off[s], max = r.max - off[s]; return { mean: r.mean - off[s], min, max, worst: Math.abs(min) > Math.abs(max) ? min : max }; })]));
}
export const ANGLES = [0, 90, 180, 270];
/** Sag from the four gantry angles: half the difference between the pickets' shift at 90 and at 270 degrees. */
export const sagOf = runs => (runs[1].shift - runs[3].shift) / 2;

/** A hidden fault for the learner. About one in six images has nothing wrong with it. */
export function randomFault(rnd = Math.random) {
    const kind = ['none', 'leaf', 'leaf', 'bank', 'sag', 'rotation'][rnd() * 6 | 0], sign = rnd() < 0.5 ? -1 : 1, size = (lo, hi) => Math.round((lo + rnd() * (hi - lo)) * 10) / 10, e = { ...NO_ERROR };
    if (kind === 'leaf') { e.leaf = 5 + (rnd() * 52 | 0); e.side = rnd() < 0.5 ? 'A' : 'B'; e.leafError = sign * size(0.7, 2.5); }
    if (kind === 'bank') e[rnd() < 0.5 ? 'bankA' : 'bankB'] = sign * size(0.6, 1.8);
    if (kind === 'sag') e.sag = size(0.7, 1.8);
    if (kind === 'rotation') e.rotation = sign * size(0.6, 1.5);
    return { kind, errors: e };
}
