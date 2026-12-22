// Virtual electron source at extended SSD. 1 unit = 10 cm; the reference surface (standard SSD) is y = 0.
import { THREE, COLORS, createStage, panel, metal, glass, glow, mesh, box, cyl, ball, line, rod, dimension, particles, disposeGroup } from './stage.js';

export function initElectron({ stageEl, panelEl }) {
    const stage = createStage(stageEl, { position: [15, 9, 21], target: [0, 4.6, 0], fov: 38, min: 4, max: 70, label: 'Electron beam diverging from its virtual source, at standard and extended SSD' });
    if (!stage) return;
    const { scene } = stage, dyn = new THREE.Group(); scene.add(dyn);
    let s = null, tags = [];
    // Drawn SSD is limited so extreme inputs cannot push the scene out of view
    const water = mesh(new THREE.BoxGeometry(6, 2.6, 6), new THREE.MeshPhysicalMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.22, roughness: 0.1, depthWrite: false })); scene.add(water);
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(water.geometry), new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.5 })); water.add(edge);
    const pts = particles(900, 0.15, COLORS.electron); scene.add(pts.points);
    const live = Array.from({ length: 900 }, () => ({ k: Math.random(), u: Math.random() * 2 - 1, v: Math.random() * 2 - 1, j: Math.random() }));
    const steel = metal(0xa9b8c9);
    const write = panel(panelEl).readout();

    function rebuild() {
        disposeGroup(dyn); tags.forEach(t => t.remove()); tags = [];
        const { f, gap, half, ssd0 } = s, src = f / 10, nominal = ssd0 / 10, g = Math.max(-0.9, gap / 10);
        const w = y => half / 10 * (src - y) / src;       // half width of the geometric field at height y
        water.position.y = -g - 1.3;
        // Applicator, fixed to the head, with its cutout 5 cm above the reference surface
        const a = w(0.5), rim = Math.max(1.6, a + 0.5);
        for (const k of [-1, 1]) { dyn.add(box(2 * rim, 0.16, rim - a, steel, 0, 0.58, k * (a + rim) / 2), box(rim - a, 0.16, 2 * a, steel, k * (a + rim) / 2, 0.58, 0)); for (const j of [-1, 1]) dyn.add(rod([k * rim, 0.6, j * rim], [k * rim * 1.25, 4.3, j * rim * 1.25], 0.05, steel)); }
        for (const k of [-1, 1]) dyn.add(box(2.5 * rim + 0.2, 0.14, 0.25, steel, 0, 4.3, k * rim * 1.25), box(0.25, 0.14, 2.5 * rim, steel, k * rim * 1.25, 4.3, 0));
        // Beam pyramid from the virtual source
        const corner = (y, i, j) => [i * w(y), y, j * w(y)], v = [], low = -g;
        for (const [i, j, k, l] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) v.push(0, src, 0, ...corner(low, i, j), ...corner(low, k, l));
        const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
        dyn.add(new THREE.Mesh(bg, glow(COLORS.electron, 0.09, { blending: THREE.AdditiveBlending })));
        for (const i of [-1, 1]) for (const j of [-1, 1]) dyn.add(line([[0, src, 0], corner(low, i, j)], COLORS.electron, 0.55));
        const field = (y, c, o) => { const p = mesh(new THREE.PlaneGeometry(2 * w(y), 2 * w(y)), glow(c, o)); p.rotation.x = -Math.PI / 2; p.position.y = y + 0.01; const b = w(y); dyn.add(p, line([[-b, y, -b], [b, y, -b], [b, y, b], [-b, y, b], [-b, y, -b]], c, 1)); };
        field(0, COLORS.green, 0.22); field(low, COLORS.blue, 0.4);
        dyn.add(ball(0.16, new THREE.MeshStandardMaterial({ color: COLORS.iso, emissive: COLORS.iso, emissiveIntensity: 1 }), 0, src, 0), ball(0.12, glow(0xcbd5e1, 0.8), 0, nominal, 0));
        // Dimensions
        const X = Math.max(3.6, rim * 1.25 + 0.8);
        dyn.add(dimension([X, src, 0], [X, 0, 0], [0.2, 0, 0]), dimension([-X, nominal, 0], [-X, 0, 0], [0.2, 0, 0]));
        if (Math.abs(g) > 0.02) dyn.add(dimension([X, 0, 0], [X, low, 0], [0.2, 0, 0], COLORS.blue));
        const T = (t, p, o) => tags.push(stage.label(t, p, o));
        T('Virtual source', [0, src, 0], { dy: src > nominal ? -20 : 0, dx: src > nominal ? 0 : 74, color: COLORS.iso }); T(`Nominal source, ${ssd0} cm`, [0, nominal, 0], { dy: src > nominal ? 0 : -20, dx: src > nominal ? 90 : 0, color: 0xcbd5e1 });
        T(`f = ${f.toFixed(1)} cm`, [X, src * 0.55, 0], { dy: 0, dx: 48 }); T(`${ssd0} cm`, [-X, nominal * 0.45, 0], { dy: 0, dx: -34 });
        T(`Gap ${gap.toFixed(1)} cm`, [X, low / 2, 0], { dy: 0, dx: 52, color: COLORS.blue }); T('Reference surface', [-w(0), 0, w(0)], { dy: 6, dx: -80, color: COLORS.green });
        T('Treatment surface', [-w(low), low, w(low)], { dy: 24, dx: -60, color: COLORS.blue });
        const tall = Math.max(src, nominal), mid = (tall - 2.2) / 2, away = (tall + 5) * 1.6;
        stage.setHome([away * 0.5, mid + away * 0.2, away * 0.84], [0, mid, 0]);
        write([['Field at reference surface', `${(2 * half).toFixed(1)} cm`], ['Field at treatment surface', `${(2 * half * (f + gap) / f).toFixed(1)} cm`], ['Inverse-square factor', ((f / (f + gap)) ** 2).toFixed(3)],
            ['Virtual source is', Math.abs(f - ssd0) < 0.5 ? 'at the nominal source' : f < ssd0 ? `${(ssd0 - f).toFixed(0)} cm below the nominal source` : `${(f - ssd0).toFixed(0)} cm above the nominal source: check the readings`]]);
        place(); stage.invalidate();
    }
    function place() {
        const src = s.f / 10, g = Math.max(-0.9, s.gap / 10), h = s.half / 10;
        live.forEach((p, i) => { const y = src - p.k * (src + g), w = h * (src - y) / src; pts.pos.set([p.u * w, y, p.v * w], i * 3); const c = 0.35 + 0.65 * p.k; pts.col.set([c, c, c], i * 3); });
        pts.commit(live.length);
    }
    stage.onTick(dt => { if (!s) return; const v = dt * 6 / (s.f / 10 + 1); live.forEach(p => { p.k += v; if (p.k > 1) { p.k -= 1; p.u = Math.random() * 2 - 1; p.v = Math.random() * 2 - 1; } }); place(); });
    let framed = null;
    return next => { s = next; rebuild(); const far = Math.max(s.f, s.ssd0); if (framed === null || Math.abs(far - framed) > 25) { framed = far; stage.reset(); } };
}
