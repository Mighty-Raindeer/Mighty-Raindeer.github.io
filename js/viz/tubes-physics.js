// Particle models behind the klystron and magnetron diagrams. No rendering here, so they can be tested in Node.

/** Bessel J1, by its integral representation. */
export function besselJ1(x) {
    let s = 0; const n = 64;
    for (let i = 0; i <= n; i++) { const t = Math.PI * i / n; s += (i === 0 || i === n ? 0.5 : 1) * Math.cos(t - x * Math.sin(t)); }
    return s / n;
}

/**
 * Two-cavity klystron, ballistic bunching (Webster). Lengths in scene units, one RF period = 1 time unit.
 * CYCLES is the drift length in beam wavelengths; X = alpha * 2*pi*CYCLES is the bunching parameter.
 */
export const KLY = { gun: -5.2, buncher: -3.2, catcher: 2.8, collector: 5.6, CYCLES: 3 };
KLY.v0 = (KLY.catcher - KLY.buncher) / KLY.CYCLES;
KLY.alpha = X => X / (2 * Math.PI * KLY.CYCLES);
/** Velocity after the buncher gap for an electron crossing it at time t. */
KLY.speed = (t, X) => KLY.v0 * (1 + KLY.alpha(X) * Math.sin(2 * Math.PI * t));
/** RF phase at which the bunch centre reaches the catcher (small-signal: exactly CYCLES periods later). */
KLY.catcherField = t => Math.cos(2 * Math.PI * (t - KLY.CYCLES));

/**
 * Magnetron, r-theta plane. Units: e = m = 1 and cathode radius 1. The electron charge is -1.
 * Static crossed fields plus the pi-mode wave that turns with the spokes. Space charge is ignored.
 */
export const MAG = { rc: 1, ra: 2.2, N: 8, V0: 0.2, wp: 0.1 };
MAG.n = MAG.N / 2;                         // pi mode: N/2 wave periods round the anode, so N/2 spokes
/** Hull cutoff field: below this, electrons reach the anode without any RF. */
MAG.hull = Math.sqrt(8 * MAG.V0) / (MAG.ra * (1 - (MAG.rc / MAG.ra) ** 2));

export class Magnetron {
    constructor(max = 2600) { this.max = max; this.p = []; this.t = 0; this.b = 1.4; this.rf = 0.8; this.emitted = 0; this.anode = 0; this.cathode = 0; this.owed = 0; }
    clear() { this.p.length = 0; this.emitted = this.anode = this.cathode = 0; }
    /** E field at (x, y). */
    field(x, y) {
        const { rc, ra, V0, n, wp } = MAG, r = Math.hypot(x, y), th = Math.atan2(y, x);
        // Anode positive, so the static field points inward, from anode to cathode.
        let er = -V0 / (r * Math.log(ra / rc)), et = 0;
        if (this.rf) {
            const V1 = this.rf * V0 * 0.6, D = 1 - (rc / ra) ** (2 * n), a = (r / ra) ** n, b = (rc * rc / (ra * r)) ** n;
            const ph = n * (th + wp * this.t); // B into the page: the pattern turns clockwise
            er -= V1 * n / r * (a + b) / D * Math.cos(ph);
            et += V1 * n / r * (a - b) / D * Math.sin(ph);
        }
        return [er * x / r - et * y / r, er * y / r + et * x / r];
    }
    step(dt, rate) {
        const { rc, ra } = MAG, B = -this.b * MAG.hull; // -z: into the page
        this.owed += rate * dt;
        while (this.owed >= 1) {
            this.owed--; if (this.p.length >= this.max) continue;
            const a = Math.random() * 2 * Math.PI, r = rc * 1.004;
            this.p.push({ x: r * Math.cos(a), y: r * Math.sin(a), vx: 0, vy: 0 }); this.emitted++;
        }
        const T = -B * dt / 2, S = 2 * T / (1 + T * T); // Boris rotation for q/m = -1
        for (let i = this.p.length - 1; i >= 0; i--) {
            const p = this.p[i], [ex, ey] = this.field(p.x, p.y), hx = -ex * dt / 2, hy = -ey * dt / 2;
            const ux = p.vx + hx, uy = p.vy + hy, wx = ux + uy * T, wy = uy - ux * T;
            p.vx = ux + wy * S + hx; p.vy = uy - wx * S + hy;
            p.x += p.vx * dt; p.y += p.vy * dt;
            const r2 = p.x * p.x + p.y * p.y;
            if (r2 >= ra * ra) { this.anode++; this.p.splice(i, 1); }
            else if (r2 < rc * rc) { this.cathode++; this.p.splice(i, 1); }
        }
        this.t += dt;
    }
}
