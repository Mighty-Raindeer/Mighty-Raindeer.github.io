// 3D klystron and magnetron. The electrons are integrated, not scripted: see tubes-physics.js.
import { THREE, COLORS, createStage, panel, metal, glass, glow, mesh, box, cyl, ball, line, tube, arrow, particles } from './stage.js';
import { KLY, MAG, Magnetron, besselJ1 } from './tubes-physics.js';

const HALF_PI = Math.PI / 2, TAU = 2 * Math.PI;
const wave = n => { // a sine ribbon whose amplitude and phase can be updated
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: COLORS.green })); l.frustumCulled = false;
    return { obj: l, set(fn) { const p = g.attributes.position; for (let i = 0; i < n; i++) p.setXYZ(i, ...fn(i / (n - 1))); p.needsUpdate = true; } };
};
function plot(canvas, draw) { // crisp canvas, redrawn on demand
    const ctx = canvas.getContext('2d');
    const run = () => {
        const w = canvas.clientWidth, h = canvas.clientHeight, d = Math.min(devicePixelRatio, 2); if (!w) return;
        if (canvas.width !== Math.round(w * d)) { canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); }
        ctx.setTransform(d, 0, 0, d, 0, 0); ctx.clearRect(0, 0, w, h); ctx.font = '11px system-ui, sans-serif'; draw(ctx, w, h);
    };
    new ResizeObserver(run).observe(canvas); return run;
}

export function initKlystron({ stageEl, panelEl, plotEl }) {
    const stage = createStage(stageEl, { position: [2.5, 5.2, 13.5], target: [0.2, -0.3, 0], fov: 38, min: 5, max: 30, label: 'Interactive 3D two-cavity klystron' });
    if (!stage) return;
    const { scene } = stage;
    let X = 1.84, t = 0;

    // Lathe about the beam (x) axis with the camera-facing quarter removed
    const lathe = (pts, mat) => { const m = new THREE.Mesh(new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), 56, 0.42 * Math.PI, 1.42 * Math.PI), mat); m.rotation.z = -HALF_PI; return m; };
    const cavity = (x, mat) => { // re-entrant cavity: noses squeeze the field into a short gap on axis
        const g = lathe([[0.32, x - 0.62], [0.32, x - 0.13], [0.4, x - 0.13], [0.46, x - 0.5], [1.35, x - 0.5], [1.35, x + 0.5], [0.46, x + 0.5], [0.4, x + 0.13], [0.32, x + 0.13], [0.32, x + 0.62], [0.32, x + 0.62], [1.5, x + 0.62], [1.5, x - 0.62], [0.32, x - 0.62]], mat);
        scene.add(g); return g;
    };
    const copper = metal(COLORS.copper), steel = metal(0x8295aa);
    const buncher = cavity(KLY.buncher, copper), catcher = cavity(KLY.catcher, metal(0xd99a5c));
    const drift = lathe([[0.32, KLY.buncher + 0.62], [0.32, KLY.catcher - 0.62], [0.4, KLY.catcher - 0.62], [0.4, KLY.buncher + 0.62], [0.32, KLY.buncher + 0.62]], steel); scene.add(drift);
    const gun = new THREE.Group(); scene.add(gun);
    gun.add(lathe([[0.95, KLY.gun - 0.7], [0.95, KLY.gun + 0.25], [0.6, KLY.gun + 0.55], [0.7, KLY.gun + 0.62], [1.1, KLY.gun + 0.3], [1.1, KLY.gun - 0.85], [0.2, KLY.gun - 0.85]], metal(0x9fb0c2)));
    gun.add(lathe([[0.3, KLY.gun + 0.95], [0.42, KLY.gun + 0.85], [1.1, KLY.gun + 0.85], [1.1, KLY.buncher - 0.62], [0.32, KLY.buncher - 0.62]], steel));
    const cath = mesh(new THREE.SphereGeometry(1.3, 32, 12, 0, TAU, 0, 0.55), new THREE.MeshStandardMaterial({ color: 0xff7a3d, emissive: 0xff5a1f, emissiveIntensity: 1.3, side: THREE.DoubleSide }), KLY.gun + 1.0, 0, 0);
    cath.rotation.z = HALF_PI; gun.add(cath);
    const coll = new THREE.Group(); scene.add(coll);
    coll.add(lathe([[0.34, KLY.catcher + 0.62], [0.5, KLY.catcher + 1.1], [1.0, KLY.catcher + 1.6], [1.0, KLY.collector + 0.6], [0.02, KLY.collector + 1.0], [0.02, KLY.collector + 1.2], [1.2, KLY.collector + 0.75], [1.2, KLY.catcher + 1.5], [0.6, KLY.catcher + 0.95]], copper));
    for (let i = 0; i < 6; i++) coll.add(lathe([[1.2, KLY.catcher + 1.75 + i * 0.32], [1.5, KLY.catcher + 1.75 + i * 0.32], [1.5, KLY.catcher + 1.83 + i * 0.32], [1.2, KLY.catcher + 1.83 + i * 0.32]], copper));
    const coils = new THREE.Group(); scene.add(coils);
    for (let i = 0; i < 5; i++) { const x = KLY.buncher + 1.4 + i * 0.8; coils.add(lathe([[0.62, x - 0.22], [1.05, x - 0.22], [1.05, x + 0.22], [0.62, x + 0.22], [0.62, x - 0.22]], metal(0x8a5a34))); }
    const inCoax = cyl(0.13, 0.13, 1.7, metal(0xd6b25e), KLY.buncher, -2.2, 0), outGuide = box(1.0, 1.9, 0.6, glass(0xd99a5c, 0.45, { metalness: 0.8 }), KLY.catcher, 2.35, 0); scene.add(inCoax, outGuide);

    const gapMat = [KLY.buncher, KLY.catcher].map(x => { const m = glow(COLORS.red, 0.5, { blending: THREE.AdditiveBlending }); const c = cyl(0.3, 0.3, 0.24, m, x, 0, 0); c.rotation.z = HALF_PI; scene.add(c); return m; });
    const inWave = wave(60), outWave = wave(90); scene.add(inWave.obj, outWave.obj);

    stage.label('Cathode', [KLY.gun - 0.1, 1.05, 0], { dy: -22, color: 0xff7a3d });
    stage.label('Buncher', [KLY.buncher, 1.5, 0], { dy: -22, color: COLORS.copper });
    stage.label('Drift tube + focusing coils', [-0.2, 1.05, 0], { dy: -26 });
    stage.label('Catcher', [KLY.catcher, 0.9, 1.1], { dy: 60, color: COLORS.copper });
    stage.label('Collector', [KLY.collector - 0.4, 1.5, 0], { dy: -22, color: COLORS.copper });
    stage.label('Weak RF in', [KLY.buncher, -3, 0], { dy: 14, color: COLORS.green });
    stage.label('Strong RF out', [KLY.catcher, 3.3, 0], { dy: -14, color: COLORS.green });

    // Electrons: position follows from the launch time alone, so any frame can be drawn directly.
    const COUNT = 1500, e = particles(COUNT, 0.17, 0xffffff), jitter = Array.from({ length: COUNT }, () => { const a = Math.random() * TAU, r = 0.2 * Math.sqrt(Math.random()); return [r * Math.cos(a), r * Math.sin(a)]; });
    scene.add(e.points);
    const eff = () => besselJ1(X), slow = new THREE.Color(0x3b82f6), midC = new THREE.Color(0xe0f2fe), fast = new THREE.Color(0xfb923c), cc = new THREE.Color();
    const T1 = (KLY.buncher - KLY.gun) / KLY.v0, SPAN = 6.4; // periods an electron stays on screen
    function frame() {
        let n = 0; const per = COUNT / SPAN, first = Math.ceil((t - SPAN) * per);
        for (let k = first; k / per <= t && n < COUNT; k++) {
            const born = k / per, age = t - born, j = jitter[((k % COUNT) + COUNT) % COUNT]; let x, dv = 0;
            if (age < T1) x = KLY.gun + KLY.v0 * age;
            else {
                const tb = born + T1, v = KLY.speed(tb, X); x = KLY.buncher + v * (age - T1); dv = (v / KLY.v0 - 1) * 4;
                if (x > KLY.catcher) { // energy handed to the catcher field: electrons slow where the field opposes them
                    const ta = tb + (KLY.catcher - KLY.buncher) / v, kick = -0.62 * eff() / 0.58 * KLY.catcherField(ta);
                    const v2 = v * Math.sqrt(Math.max(0.12, 1 + kick)); x = KLY.catcher + v2 * (t - ta); dv = (v2 / KLY.v0 - 1) * 1.6;
                }
            }
            if (x > KLY.collector + 0.2) continue;
            const spread = x > KLY.catcher + 0.7 ? 1 + (x - KLY.catcher - 0.7) * 1.3 : x < KLY.gun + 1.1 ? 1 + (KLY.gun + 1.1 - x) * 1.6 : 1;
            e.pos.set([x, j[0] * spread, j[1] * spread], n * 3);
            cc.copy(midC).lerp(dv > 0 ? fast : slow, Math.min(1, Math.abs(dv))); e.col.set([cc.r, cc.g, cc.b], n * 3); n++;
        }
        e.commit(n);
        const f1 = Math.sin(TAU * t), f2 = KLY.catcherField(t);
        gapMat[0].color.set(f1 > 0 ? 0xfb923c : 0x3b82f6); gapMat[0].opacity = 0.12 + 0.5 * Math.abs(f1);
        gapMat[1].color.set(f2 > 0 ? 0x3b82f6 : 0xfb923c); gapMat[1].opacity = (0.05 + 0.75 * Math.abs(f2)) * eff() / 0.58;
        const aIn = 0.02 + 0.12 * X / 3.5, aOut = 0.48 * eff() / 0.58;
        inWave.set(u => [KLY.buncher + aIn * Math.sin(TAU * (t + u * 3)), -1.5 - 1.5 * u, 0]);
        outWave.set(u => [KLY.catcher + aOut * Math.cos(TAU * (t - KLY.CYCLES - u * 1.6)), 1.4 + 2 * u, 0.32]);
    }

    const drawPlot = plot(plotEl, (g, w, h) => { // Applegate diagram: distance (up) against time
        const L = 52, B = 28, Tp = 22, R = 10, pw = w - L - R, ph = h - B - Tp, T = 4.6, t0 = t - T;
        const px = q => L + (q - t0) / T * pw, py = f => Tp + ph - f * ph;
        g.fillStyle = '#9bb8cd'; g.textAlign = 'left'; g.fillText('Applegate diagram: each line is one electron', L, 14);
        g.save(); g.beginPath(); g.rect(L, Tp, pw, ph); g.clip(); g.lineWidth = 1;
        for (let k = Math.floor((t0 - 4.5) * 18); k / 18 < t; k++) {
            const tb = k / 18, dv = KLY.alpha(X) * Math.sin(TAU * tb), v = 1 + dv;
            g.strokeStyle = dv > 0 ? `rgba(251,146,60,${0.35 + 5 * dv})` : `rgba(96,165,250,${0.35 - 5 * dv})`;
            g.beginPath(); g.moveTo(px(tb), py(0)); g.lineTo(px(tb + KLY.CYCLES * 1.1 / v), py(1.1)); g.stroke();
        }
        g.restore();
        g.strokeStyle = 'rgba(142,213,255,.35)'; g.strokeRect(L, Tp, pw, ph);
        g.fillStyle = '#9bb8cd'; g.textAlign = 'right'; g.fillText('Catcher', L - 4, Tp + 9); g.fillText('Gap', L - 4, Tp + ph);
        g.textAlign = 'center'; g.fillText('Time (RF periods), now at the right edge', L + pw / 2, h - 9);
    });

    const ui = panel(panelEl);
    ui.slider('RF drive (bunching parameter X)', { min: 0, max: 3.5, step: 0.01, value: X, format: v => v.toFixed(2) }, v => { X = v; update(); });
    const write = ui.readout();
    function update() {
        write([['RF current in the beam, I₁/I₀', (2 * besselJ1(X)).toFixed(2)], ['Ideal efficiency, J₁(X)', Math.max(0, 100 * besselJ1(X)).toFixed(0) + '%'], ['Bunching', X < 0.05 ? 'None' : X < 1.5 ? 'Underbunched' : X <= 2.2 ? 'Optimum (X = 1.84)' : 'Overbunched']]);
        frame(); drawPlot(); stage.invalidate();
    }
    let skip = 0;
    stage.onTick(dt => { t += dt * 0.55; frame(); if (++skip % 2) drawPlot(); });
    t = 7; update();
}

export function initMagnetron({ stageEl, panelEl }) {
    const stage = createStage(stageEl, { position: [1.3, 1.9, 12.6], target: [0.5, 0, 0], fov: 38, min: 4, max: 26, label: 'Interactive 3D cavity magnetron' });
    if (!stage) return;
    const { scene } = stage, sim = new Magnetron(), { rc, ra, N, n } = MAG;
    const DEPTH = 1.5, FACE = DEPTH / 2, HOLE = 0.36, RH = 3.0, SLOT = 0.1, OUT = 3.85;

    // Hole-and-slot anode
    const pol = (r, a) => [r * Math.cos(a), r * Math.sin(a)];
    const anode = new THREE.Shape(); anode.absarc(0, 0, OUT, 0, TAU);
    const inner = new THREE.Path();
    const cav = k => (k + 0.5) * TAU / N; // cavities sit between the vane tips
    for (let k = 0; k < N; k++) {
        const a = cav(k), d = Math.asin(SLOT / ra), h = Math.asin(SLOT / HOLE), c = pol(RH, a);
        const prev = cav(k - 1) + d; for (let i = 0; i <= 10; i++) { const p = pol(ra, prev + (a - d - prev) * i / 10); k === 0 && i === 0 ? inner.moveTo(...p) : inner.lineTo(...p); }
        for (let i = 0; i <= 28; i++) { const q = a + Math.PI + h + (TAU - 2 * h) * i / 28; inner.lineTo(c[0] + HOLE * Math.cos(q), c[1] + HOLE * Math.sin(q)); }
    }
    inner.closePath(); anode.holes.push(inner);
    const block = new THREE.Mesh(new THREE.ExtrudeGeometry(anode, { depth: DEPTH, bevelEnabled: false, curveSegments: 80 }), metal(COLORS.copper)); block.position.z = -FACE; scene.add(block);

    const cathode = cyl(rc * 0.98, rc * 0.98, DEPTH + 0.3, new THREE.MeshStandardMaterial({ color: 0xb4532a, emissive: 0xff5a1f, emissiveIntensity: 0.55, roughness: 0.6 }), 0, 0, 0, 56); cathode.rotation.x = HALF_PI; scene.add(cathode);
    const back = cyl(2.6, 3.1, 0.7, metal(0x4a5a70), 0, 0, -2, 64); back.rotation.x = HALF_PI; scene.add(back);
    const front = mesh(new THREE.TorusGeometry(3.3, 0.05, 10, 90), glow(COLORS.violet, 0.22), 0, 0, 2.2); scene.add(front);
    const B = new THREE.Group(); scene.add(B);
    for (const [x, y] of [[-2.9, 2.6], [2.9, 2.6], [-2.9, -2.6], [2.9, -2.6]]) B.add(arrow([x, y, 2.6], [x, y, 1], COLORS.violet, 0.35, 0.045)); // from the front pole to the back pole: into the page
    // Vane-tip charge (pi mode: neighbours opposite) and the cavity fields between them
    const tips = [], gaps = [];
    for (let k = 0; k < N; k++) {
        const w = TAU / N * 0.8, s = new THREE.Shape(); s.absarc(0, 0, ra + 0.16, k * TAU / N - w / 2, k * TAU / N + w / 2, false); s.absarc(0, 0, ra, k * TAU / N + w / 2, k * TAU / N - w / 2, true);
        const m = glow(COLORS.red, 0.6), q = new THREE.Mesh(new THREE.ShapeGeometry(s, 12), m); q.position.z = FACE + 0.02; scene.add(q); tips.push(m);
        const g = glow(COLORS.green, 0.4, { blending: THREE.AdditiveBlending }), d = mesh(new THREE.CircleGeometry(HOLE, 32), g, ...pol(RH, cav(k)), 0); scene.add(d); gaps.push(g);
    }
    const loop = tube([[...pol(RH, cav(0) - 0.05), 0.55], [...pol(RH + 0.3, cav(0)), 0.9], [...pol(OUT + 0.4, cav(0)), 0.5], [...pol(OUT + 1.6, cav(0)), 0.5]], 0.07, metal(0xd6b25e)); scene.add(loop);
    const out = wave(60); scene.add(out.obj);

    stage.label('Cathode (−)', [0, -0.2, 0.95], { dy: 0, color: 0xff7a3d });
    stage.label('Anode block (+)', [...pol(OUT, 2.35), FACE], { dy: -18, dx: -20, color: COLORS.copper });
    stage.label('Resonant cavity', [...pol(RH, cav(4)), FACE], { dy: 44, dx: -40, color: COLORS.green });
    stage.label('⊗ B, into the page', [2.9, -2.6, 1.6], { dy: 26, color: COLORS.violet });
    stage.label('RF out', [...pol(OUT + 1.6, cav(0)), 0.5], { dy: -16, color: COLORS.green });
    const spoke = new THREE.Object3D(); scene.add(spoke);
    const spokeTag = stage.label('Electron spoke', spoke, { dy: 0, color: COLORS.electron });

    // static E: from anode (+) to cathode (−)
    const E = new THREE.Group(); scene.add(E);
    for (let i = 0; i < 12; i++) { const a = i * TAU / 12 + 0.13; E.add(arrow([...pol(2.1, a), 0.8], [...pol(1.25, a), 0.8], COLORS.red, 0.18, 0.014)); }
    E.visible = false;

    const pts = particles(sim.max, 0.14, 0xffffff); scene.add(pts.points);
    const ui = panel(panelEl);
    ui.slider('Magnetic field, B / B_Hull', { min: 0.7, max: 2, step: 0.01, value: sim.b, format: v => v.toFixed(2) }, v => { sim.b = v; changed(); });
    ui.slider('RF field in the cavities', { min: 0, max: 1, step: 0.01, value: sim.rf, format: v => Math.round(v * 100) + '%' }, v => { sim.rf = v; changed(); });
    ui.toggle('Show static E field', false, v => { E.visible = v; stage.invalidate(); });
    const write = ui.readout();
    let since = 0;
    function report() {
        const total = sim.anode + sim.cathode, share = total > 60 ? sim.anode / total : 0;
        const state = sim.b < 1 ? 'Below cutoff: electrons cross directly' : sim.rf < 0.02 ? 'Cut off: electrons only circle' : share < 0.02 ? 'RF too weak to form spokes' : 'Oscillating, spokes feed the cavities';
        write([['State', state], ['Electrons reaching the anode', Math.round(share * 100) + '%'], ['Mode', `π (${N} cavities, ${n} spokes)`]]);
        spokeTag.show(sim.b > 1 && share > 0.05);
    }
    function frame() {
        const cos = Math.cos(n * MAG.wp * sim.t), on = sim.rf;
        sim.p.forEach((p, i) => {
            pts.pos.set([p.x, p.y, (((i * 7919) % 101) / 101 - 0.5) * 0.25 + 0.65], i * 3);
            const f = Math.min(1, (Math.hypot(p.x, p.y) - rc) / (ra - rc)); const b = 0.22 + 0.78 * Math.min(1, f * 1.6); pts.col.set([(0.13 + 0.7 * f) * b, (0.7 + 0.25 * f) * b, b], i * 3);
        });
        pts.commit(sim.p.length);
        tips.forEach((m, k) => { const q = cos * (k % 2 ? -1 : 1); m.color.set(q > 0 ? COLORS.red : COLORS.blue); m.opacity = 0.12 + 0.85 * Math.abs(q) * on; });
        gaps.forEach(m => { m.opacity = 0.05 + 0.55 * Math.abs(cos) * on; });
        // Spokes sit where the wave's azimuthal field pushes the drift outward and turn clockwise with it
        const a = -MAG.wp * sim.t + spokePhase; spoke.position.set(...pol(1.9, a), 0.9);
        const live = sim.b > 1 ? on : 0, [ux, uy] = pol(1, cav(0));
        out.set(u => { const s = OUT + 0.5 + u * 2.4, w = 0.32 * live * Math.sin(TAU * u * 2 - n * MAG.wp * sim.t); return [ux * s - uy * w, uy * s + ux * w, 0.5]; });
    }
    let spokePhase = 0;
    function findSpoke() { // measure the spoke angle from the particles themselves
        let c = 0, s = 0; for (const p of sim.p) if (Math.hypot(p.x, p.y) > 1.6) { const a = n * (Math.atan2(p.y, p.x) + MAG.wp * sim.t); c += Math.cos(a); s += Math.sin(a); }
        if (c || s) spokePhase = Math.atan2(s, c) / n;
    }
    const RATE = 120;
    // While playing, let the cloud reorganise on screen; when paused, jump to the settled state.
    function changed() { sim.anode = sim.cathode = 0; if (!stage.playing) { sim.clear(); warm(); } }
    function warm() { for (let i = 0; i < 700; i++) sim.step(0.1, RATE); sim.anode = sim.cathode = 0; for (let i = 0; i < 150; i++) sim.step(0.1, RATE); findSpoke(); frame(); report(); stage.invalidate(); }
    stage.onTick(dt => {
        const k = Math.max(1, Math.round(dt * 110)); for (let i = 0; i < k; i++) sim.step(0.1, RATE);
        frame(); since += dt; if (since > 0.6) { since = 0; findSpoke(); report(); sim.anode *= 0.7; sim.cathode *= 0.7; }
    });
    warm();
}
