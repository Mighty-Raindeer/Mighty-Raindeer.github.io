// Shielding barrier in 3D. Distances and wall thickness share one scale (1 unit = 1 m before fitting).
// Photon depths are sampled from the same first and later broad-beam TVLs the calculator uses, so the count that gets through is the transmission.
import { THREE, COLORS, createStage, panel, metal, glass, glow, mesh, box, cyl, ball, line, rod, dimension, particles, disposeGroup } from './stage.js';
import { person } from './body.js';

const MATERIAL = { concrete: 0x8d99a6, 'borated-concrete': 0x9a8fa8, steel: 0x7f9bb5, lead: 0x5f6b7a };

/** Number of tenth-value layers in x cm, and the depth in cm at which n of them end. */
const layers = (s, x) => x <= s.first ? x / s.first : 1 + (x - s.first) / s.later, depthAt = (s, n) => n <= 1 ? n * s.first : s.first + (n - 1) * s.later;

export function initShield({ stageEl, panelEl }) {
    const stage = createStage(stageEl, { position: [7, 7.5, 15], target: [1, 0.6, 0], fov: 38, min: 4, max: 60, label: 'Photons crossing a shielding barrier in 3D' });
    if (!stage) return;
    const { scene } = stage, dyn = new THREE.Group(); scene.add(dyn);
    let s = null, tags = [], geo = null, sent = 0, through = 0;
    const floor = new THREE.GridHelper(40, 40, 0x24507a, 0x18354f); floor.material.transparent = true; floor.material.opacity = 0.35; scene.add(floor);
    const MAX = 900, pts = particles(MAX, 0.2, 0xffffff); scene.add(pts.points); const live = [], sparks = [];
    const write = panel(panelEl).readout();

    function rebuild() {
        disposeGroup(dyn); tags.forEach(t => t.remove()); tags = []; live.length = sparks.length = 0; sent = through = 0;
        const wall = s.thickness / 100, total = s.distance + wall + 1.4, k = 12 / total; // scene units per metre
        const x0 = -5.2, xw = x0 + s.distance * k, w = Math.max(0.02, wall * k), xe = xw + w, H = Math.min(5, 3 * k), D = Math.min(8, 4.4 * k), y = Math.min(H * 0.42, 1.2 * k);
        geo = { x0, xw, xe, w, k, y, end: xe + Math.min(1.1, 1) * k };
        const tvls = layers(s, s.thickness), slabs = Math.min(12, Math.ceil(tvls)) || 1, base = new THREE.Color(MATERIAL[s.material]);
        for (let i = 0; i < slabs; i++) { // one slab per tenth-value layer
            const a = depthAt(s, i) / s.thickness, b = i === slabs - 1 ? 1 : depthAt(s, i + 1) / s.thickness; if (!(b > a)) continue;
            const c = base.clone().lerp(new THREE.Color(0xffb347), 0.55 * 0.35 ** i), m = box((b - a) * w * 0.985, H, D, new THREE.MeshStandardMaterial({ color: c, roughness: s.material === 'steel' || s.material === 'lead' ? 0.35 : 0.9, metalness: s.material === 'steel' || s.material === 'lead' ? 0.6 : 0, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide }), xw + (a + b) / 2 * w, H / 2, 0);
            dyn.add(m, new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 }))); dyn.children[dyn.children.length - 1].position.copy(m.position);
            if (slabs <= 6 && b - a > 0.05) tags.push(stage.label(`1/${(10 ** (i + 1)).toLocaleString('en-US')}`, [xw + b * w, H, 0], { dy: -14 - 0 * i, color: 0xffb347, visible: depthAt(s, i + 1) <= s.thickness + 1e-6 }));
        }
        // Source housing and diverging beam, opened to a half-angle that reaches about 0.6 of the wall height
        const src = ball(0.16, new THREE.MeshStandardMaterial({ color: COLORS.photon, emissive: COLORS.photon, emissiveIntensity: 1.2 }), x0, y, 0); dyn.add(src);
        const half = geo.half = Math.min(0.3, y * 0.8 / (s.distance * k)), len = xe - x0;
        const cone = mesh(new THREE.ConeGeometry(len * half, len, 40, 1, true), glow(COLORS.photon, 0.07, { blending: THREE.AdditiveBlending }), x0 + len / 2, y, 0); cone.rotation.z = Math.PI / 2; dyn.add(cone);
        const housing = cyl(0.42, 0.3, 0.7, metal(0x6f8196), x0 - 0.3, y, 0); housing.rotation.z = -Math.PI / 2; dyn.add(housing, cyl(0.1, 0.16, y, metal(0x4d5d70), x0 - 0.4, y / 2, 0));
        const p = person({ opacity: 0.6 }), ps = k * 0.095; p.scale.setScalar(ps); p.rotation.set(Math.PI / 2, 0, 0); p.position.set(geo.end, 8.7 * ps, 0); // standing
        const up = new THREE.Group(); up.add(p); up.rotation.y = 0; dyn.add(up);
        dyn.add(dimension([x0, 0.02, D / 2 + 0.4], [xw, 0.02, D / 2 + 0.4], [0, 0, 0.2]), dimension([xw, 0.02, D / 2 + 0.9], [xe, 0.02, D / 2 + 0.9], [0, 0, 0.2]));
        const T = (t, a, o) => tags.push(stage.label(t, a, o));
        T(`d = ${s.distance.toFixed(1)} m`, [(x0 + xw) / 2, 0, D / 2 + 0.4], { dy: 14 }); T(`${s.thickness.toFixed(1)} cm ${s.name.toLowerCase()} = ${tvls.toFixed(2)} TVL`, [(xw + xe) / 2, 0, D / 2 + 0.9], { dy: 30 });
        T('Source', [x0, y + 0.4, 0], { dy: -16, color: COLORS.photon }); T('Occupied side', [geo.end, 17.5 * ps, 0], { dy: -12, dx: 20 });
        if (!stage.playing) for (let i = 0; i < 160; i++) { spawn(); const q = live[live.length - 1]; q.x = x0 + Math.random() * (q.stop - x0); }
        frame(); report(); stage.invalidate();
    }
    const spawn = () => {
        const a = Math.random() * 2 * Math.PI, r = geo.half * 0.96 * Math.sqrt(Math.random()), depth = depthAt(s, -Math.log10(Math.random())); // cm along the wall
        const out = depth >= s.thickness; live.push({ x: geo.x0, dy: r * Math.cos(a), dz: r * Math.sin(a), out, stop: out ? geo.end : geo.xw + depth / s.thickness * geo.w });
    };
    function frame() {
        let n = 0; const put = (q, c) => { if (n >= MAX) return; const d = q.x - geo.x0; pts.pos.set([q.x, geo.y + q.dy * d, q.dz * d], n * 3); pts.col.set(c, n * 3); n++; };
        live.forEach(q => put(q, q.x > geo.xe ? [1, 0.35, 0.25] : [1, 0.8, 0.25])); sparks.forEach(q => put(q, [q.life, q.life * 0.4, q.life * 0.15])); pts.commit(n);
    }
    const report = () => write([['Photons at the barrier', sent.toLocaleString('en-US')], ['Got through', through.toLocaleString('en-US')], ['Counted transmission', sent ? (through / sent).toPrecision(2) : '—'], ['Calculated transmission', (10 ** -layers(s, s.thickness)).toPrecision(3)]]);
    let owed = 0, since = 0;
    stage.onTick(dt => {
        if (!s) return;
        owed += dt * 260; while (owed > 1) { owed--; if (live.length < 640) spawn(); }
        for (let i = live.length - 1; i >= 0; i--) {
            const q = live[i], was = q.x; q.x += dt * 9; if (was < geo.xw && q.x >= geo.xw) sent++;
            if (was < geo.xe && q.x >= geo.xe && q.out) through++;
            if (q.x >= q.stop) { q.x = q.stop; if (!q.out) { q.life = 1; sparks.push(q); } live.splice(i, 1); }
        }
        for (let i = sparks.length - 1; i >= 0; i--) if ((sparks[i].life -= dt * 1.6) <= 0) sparks.splice(i, 1);
        frame(); since += dt; if (since > 0.25) { since = 0; report(); }
    });
    return next => { s = next; rebuild(); };
}
