// Electron cutout calculation: sector integration over measured circular-cutout data. No DOM, so it can be tested in Node.
// Lengths are cm. Shapes are { type: 'circle', x, y, r } or { type: 'polygon', pts: [[x, y], ...] }.
import { CIRCLES, DEPTH_DOSE } from './cutout-data.js';

export const FINE = 720; // sectors used for the reported result
const TAU = 2 * Math.PI;

/** Radius needed for lateral scatter equilibrium: 0.88 sqrt(Ep,0) (Khan and Higgins, as used in TG-70), with the nominal energy. */
export const equilibriumRadius = energy => 0.88 * Math.sqrt(energy);

/** Distances at which a ray from (px, py) crosses the outline, in order. Odd count: the point is inside. */
export function crossings(shape, px, py, angle) {
    const c = Math.cos(angle), s = Math.sin(angle), out = [];
    if (shape.type === 'circle') {
        const dx = px - shape.x, dy = py - shape.y, b = dx * c + dy * s, d = b * b - dx * dx - dy * dy + shape.r * shape.r;
        if (d > 0) for (const t of [-b - Math.sqrt(d), -b + Math.sqrt(d)]) if (t > 0) out.push(t);
        return out;
    }
    const p = shape.pts;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
        // Side of the ray on which each end lies; half-open test so a shared corner counts once
        const ax = p[j][0] - px, ay = p[j][1] - py, bx = p[i][0] - px, by = p[i][1] - py;
        const u = c * ay - s * ax, v = c * by - s * bx;
        if ((u > 0) === (v > 0)) continue;
        const k = u / (u - v), t = (ax + k * (bx - ax)) * c + (ay + k * (by - ay)) * s;
        if (t > 0) out.push(t);
    }
    return out.sort((a, b) => a - b);
}
export const inside = (shape, x, y) => shape.type === 'circle' ? Math.hypot(x - shape.x, y - shape.y) < shape.r : crossings(shape, x, y, 0.123).length % 2 === 1;

/** One ray per sector. Each ray is a list of crossing distances. */
export function rays(shape, [px, py], sectors = FINE, start = 0) {
    return Array.from({ length: sectors }, (_, i) => crossings(shape, px, py, start + TAU * (i + 0.5) / sectors));
}
/** Value of one sector for a circular-field function f(r). Parts of the ray under metal are subtracted. */
export function sectorValue(ray, f) {
    let v = 0;
    for (let i = ray.length - 1, sign = 1; i >= 0; i--, sign = -sign) v += sign * f(ray[i]);
    return v;
}
export const integrate = (set, f) => set.reduce((a, ray) => a + sectorValue(ray, f), 0) / set.length;

/** Monotone cubic (Fritsch-Carlson) through the measured radii, level beyond the last one. */
export function circularFunction(radii, values) {
    const n = radii.length, h = [], d = [], m = new Array(n).fill(0);
    for (let i = 0; i < n - 1; i++) { h[i] = radii[i + 1] - radii[i]; d[i] = (values[i + 1] - values[i]) / h[i]; }
    // Below the smallest measured radius, fall to zero as 1 - exp(-r^2 / s^2), the Fermi-Eyges form for a circle
    const top = Math.max(...values) * 1.0001, q = -Math.log(Math.max(1e-6, 1 - Math.max(0, values[0]) / top)) / radii[0] ** 2;
    for (let i = 1; i < n - 1; i++) if (d[i - 1] * d[i] > 0) { const a = 2 * h[i] + h[i - 1], b = h[i] + 2 * h[i - 1]; m[i] = (a + b) / (a / d[i - 1] + b / d[i]); }
    const e = ((2 * h[0] + h[1]) * d[0] - h[0] * d[1]) / (h[0] + h[1]);
    m[0] = e * d[0] <= 0 ? 0 : Math.abs(e) > 3 * Math.abs(d[0]) ? 3 * d[0] : e;
    return r => {
        if (r <= 0) return 0;
        if (r < radii[0]) return top * (1 - Math.exp(-q * r * r));
        if (r >= radii[n - 1]) return values[n - 1];
        let i = 0; while (r > radii[i + 1]) i++;
        const t = (r - radii[i]) / h[i], u = 1 - t;
        return values[i] * (1 + 2 * t) * u * u + m[i] * h[i] * t * u * u + values[i + 1] * t * t * (3 - 2 * t) - m[i + 1] * h[i] * t * t * u;
    };
}

const lerp = (a, b, t) => a + (b - a) * t;
function ssdSeries(energy, ssd) { // 15 x 15 values at any SSD from 100 to 110, on a log scale between the measured SSDs
    const T = CIRCLES[15][energy], lo = ssd < 105 ? 100 : 105, t = (ssd - lo) / 5;
    return T[lo].map((v, i) => Math.exp(lerp(Math.log(v), Math.log(T[lo + 5][i]), t)));
}
/**
 * Circular-cutout output factors for one setup.
 * source: 'measured', 'interpolated' (between measured SSDs) or 'estimated' (SSD change borrowed from the 15 x 15 applicator).
 */
export function circularTable(applicator, energy, ssd) {
    const set = CIRCLES[applicator], radii = set.radii, base = set[energy];
    if (base[ssd]) return { radii, values: [...base[ssd]], source: 'measured' };
    if (applicator === 15) return { radii, values: ssdSeries(energy, ssd), source: 'interpolated' };
    const [a, b] = energy <= 6 ? [6, 6] : energy <= 9 ? [9, 9] : [9, 15], t = a === b ? 0 : Math.min(1, (energy - a) / (b - a));
    const change = e => { const f = circularFunction(CIRCLES[15].radii, ssdSeries(e, ssd)), g = circularFunction(CIRCLES[15].radii, CIRCLES[15][e][100]); return r => f(r) / g(r); };
    const A = change(a), B = change(b);
    return { radii, values: radii.map((r, i) => base[100][i] * lerp(A(r), B(r), t)), source: 'estimated' };
}

/** Radius of the circle with the same output, or null when the output is on the plateau. */
export function equivalentRadius(f, value, rmax) {
    const plateau = f(rmax);
    if (value >= 0.995 * plateau) return null;
    let a = 0, b = rmax;
    for (let r = 0.05; r <= rmax; r += 0.05) if (f(r) >= value) { b = r; a = r - 0.05; break; }
    for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (f(m) < value) a = m; else b = m; }
    return (a + b) / 2;
}

// ── Depth dose ───────────────────────────────────────────────────────────────
export const STEP = 0.1; // cm between depth samples
const beams = {};
/** Broad-beam depth dose and lateral spread sigma(z) for a nominal energy. */
export function beam(energy) {
    if (beams[energy]) return beams[energy];
    let broad, small, basis = `${energy} MeV`;
    if (DEPTH_DOSE[energy]) ({ broad, small } = DEPTH_DOSE[energy]);
    else if (energy === 9) { // halfway between 8 and 10 MeV at equal fractions of the plotted depth
        const at = (a, u) => { const x = u * (a.length - 1), i = Math.min(a.length - 2, Math.floor(x)); return lerp(a[i], a[i + 1], x - i); };
        const n = 65, mix = k => Array.from({ length: n + 1 }, (_, i) => (at(DEPTH_DOSE[8][k], i / n) + at(DEPTH_DOSE[10][k], i / n)) / 2);
        broad = mix('broad'); small = mix('small'); basis = 'average of 8 and 10 MeV';
    } else ({ broad, small } = DEPTH_DOSE[15], basis = '15 MeV');
    // LBR = 1 - exp(-R^2 / sigma^2), so sigma follows from the 1 cm radius cutout
    const sigma = broad.map((d, i) => 1 / Math.sqrt(-Math.log(1 - Math.min(0.9999, small[i] / d))));
    return beams[energy] = { broad, small, sigma, basis };
}
/** Lateral build-up ratio of a set of rays at spread s: the sector average of 1 - exp(-r^2 / s^2). */
export const lateralBuildup = (set, s) => integrate(set, r => 1 - Math.exp(-r * r / (s * s)));
export function depthDose(energy, set) {
    const b = beam(energy);
    return b.broad.map((d, i) => d * lateralBuildup(set, b.sigma[i]));
}
/** Depth of maximum, depths within 0.5 % of it, and the depths of 90 % and 50 %, in cm. */
export function depthStats(dose) {
    let k = 0; dose.forEach((d, i) => { if (d > dose[k]) k = i; });
    const max = dose[k], at = (level, from, dir) => {
        for (let i = from; i + dir >= 0 && i + dir < dose.length; i += dir) if (dose[i + dir] < level) return (i + dir * (dose[i] - level) / (dose[i] - dose[i + dir])) * STEP;
        return dir > 0 ? (dose.length - 1) * STEP : 0;
    };
    return { max, dmax: k * STEP, from: at(0.995 * max, k, -1), to: at(0.995 * max, k, 1), r90: at(0.9 * max, k, 1), r50: at(0.5 * max, k, 1) };
}

// ── Shapes ───────────────────────────────────────────────────────────────────
export const rectangle = (w, h, x = 0, y = 0) => ({ type: 'polygon', pts: [[x - w / 2, y - h / 2], [x + w / 2, y - h / 2], [x + w / 2, y + h / 2], [x - w / 2, y + h / 2]] });
export function area(shape) {
    if (shape.type === 'circle') return Math.PI * shape.r ** 2;
    let a = 0; shape.pts.forEach(([x, y], i, p) => { const [u, v] = p[(i + 1) % p.length]; a += x * v - u * y; });
    return Math.abs(a) / 2;
}
export function selfCrossing(pts) {
    const n = pts.length, side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue;
        const a = pts[i], b = pts[i + 1], c = pts[j], d = pts[(j + 1) % n];
        if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
    }
    return false;
}
/** Distance from a point to the outline. */
export function clearance(shape, x, y) {
    if (shape.type === 'circle') return Math.abs(shape.r - Math.hypot(x - shape.x, y - shape.y));
    let best = Infinity;
    shape.pts.forEach(([ax, ay], i, p) => {
        const [bx, by] = p[(i + 1) % p.length], dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
        best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
    });
    return best;
}
/** Centre of the widest part of the opening (centre of the largest circle that fits); ties go to the point nearest the centroid. */
export function widestPoint(shape) {
    if (shape.type === 'circle') return [shape.x, shape.y];
    const xs = shape.pts.map(p => p[0]), ys = shape.pts.map(p => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, score = (x, y) => inside(shape, x, y) ? clearance(shape, x, y) - 0.002 * Math.hypot(x - cx, y - cy) : -1;
    let best = [cx, cy], top = score(cx, cy), step = Math.max(x1 - x0, y1 - y0) / 40;
    for (let x = x0; x <= x1; x += step) for (let y = y0; y <= y1; y += step) { const s = score(x, y); if (s > top) { top = s; best = [x, y]; } }
    for (step /= 2; step > 0.004; step /= 2) for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const x = best[0] + i * step, y = best[1] + j * step, s = score(x, y); if (s > top) { top = s; best = [x, y]; } }
    return best;
}
