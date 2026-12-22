// Winston-Lutz in 3D: each measured 2D offset becomes a beam axis in the room. 1 unit = 1 mm (display scale is exaggerated).
import { THREE, COLORS, createStage, panel, metal, glass, glow, mesh, box, ball, line, rod, arrow, disposeGroup } from './stage.js';

const rad = d => d * Math.PI / 180;
export const GROUP = { gantry: 0x38a5ff, coll: 0xffc107, couch: 0xe879f9 };
const GANTRY = { 'G0°': 0, 'G90°': 90, 'G180°': 180, 'G270°': 270 };

/** Room directions for an image at gantry angle g (IEC 61217, returned in scene axes): lateral, longitudinal, beam. */
export function frame(g) {
    const a = rad(g);
    return { lat: [Math.cos(a), -Math.sin(a), 0], long: [0, 0, -1], beam: [-Math.sin(a), -Math.cos(a), 0] };
}
/** Least-squares point closest to every gantry beam axis, relative to the BB (Low et al. approach). */
export function radiationIsocentre(points) {
    const g = points.filter(p => p.group === 'gantry'); let sx = 0, sy = 0, sz = 0;
    // For equally spaced angles the normal equations are diagonal: x and y each see half the images.
    for (const p of g) { const f = frame(GANTRY[p.label]); sx += p.x * f.lat[0]; sy += p.x * f.lat[1]; sz += p.y * f.long[2]; }
    return [sx * 2 / g.length, sy * 2 / g.length, sz / g.length];
}

export function initWL({ stageEl, panelEl }) {
    const stage = createStage(stageEl, { position: [17, 10, 23], target: [0, 0, 0], fov: 36, min: 6, max: 60, label: 'Winston-Lutz beam axes around the BB in 3D', playable: true });
    if (!stage) return;
    const { scene } = stage;
    let gain = 8, only = 'all', points = null, spin = 0;
    scene.add(ball(1, new THREE.MeshPhysicalMaterial({ color: 0xd7e3ee, metalness: 0.9, roughness: 0.18, transparent: true, opacity: 0.35, depthWrite: false }), 0, 0, 0));
    scene.add(ball(0.09, glow(COLORS.green), 0, 0, 0));
    for (const [d, c] of [[[7, 0, 0], 0x6b8299], [[0, 7, 0], 0x6b8299], [[0, 0, 7], 0x6b8299]]) scene.add(line([d.map(v => -v), d], c, 0.35, true));
    stage.label('Left (+X)', [7.2, 0, 0], { dy: 0 }); stage.label('Up (+Z)', [0, 7.2, 0], { dy: -8 }); stage.label('Gantry (+Y)', [0, 0, -7.2], { dy: 0 });
    stage.label('BB centre', [0, 0, 0], { dy: 34, dx: -58, color: COLORS.green });

    // Small gantry head that circles the scene, as a reminder of which axis is which
    const ring = new THREE.Group(); scene.add(ring);
    ring.add(new THREE.Mesh(new THREE.TorusGeometry(8.4, 0.025, 8, 120), glow(0x8ed5ff, 0.35)));
    const head = new THREE.Group(); ring.add(head);
    head.add(box(1.5, 0.8, 1.3, metal(0x9db1c4), 0, 9, 0), box(0.8, 0.35, 0.8, metal(0x5d6f84), 0, 8.45, 0));
    const ray = mesh(new THREE.ConeGeometry(0.55, 16, 32, 1, true), glow(COLORS.photon, 0.07, { blending: THREE.AdditiveBlending }), 0, 0.2, 0); head.add(ray);

    const axes = new THREE.Group(); scene.add(axes); let tags = [];
    const isoTag = stage.label('Radiation isocentre', [0, 0, 0], { dy: -40, dx: 66, color: COLORS.iso });
    const ui = panel(panelEl);
    ui.choice('Show', { all: 'All', gantry: 'Gantry', coll: 'Collimator', couch: 'Couch' }, only, v => { only = v; draw(); });
    ui.slider('Offsets magnified', { min: 1, max: 30, value: gain, format: v => '×' + v }, v => { gain = v; draw(); });
    const write = ui.readout();

    function draw() {
        if (!points) return;
        disposeGroup(axes); tags.forEach(t => t.remove()); tags = [];
        const iso = radiationIsocentre(points), at = iso.map(v => v * gain), shift = Math.hypot(...iso);
        for (const p of points) {
            if (only !== 'all' && p.group !== only) continue;
            const g = GANTRY[p.label] ?? 0, f = frame(g), c = GROUP[p.group];
            const o = [0, 1, 2].map(i => (p.x * f.lat[i] + p.y * f.long[i]) * gain);
            const end = k => o.map((v, i) => v + f.beam[i] * k);
            axes.add(rod(end(-6), end(6), 0.035, glow(c, 0.9)), arrow(end(5.2), end(6.6), c, 0.45, 0.05), ball(0.11, glow(c), ...o));
            // Gantry labels go on the source side; collimator and couch axes all point down, so label those at the exit end
            const gantry = p.group === 'gantry', a = new THREE.Vector3(...end(gantry ? -6.4 : 6.7)); tags.push(stage.label(p.label, a, { dy: gantry ? -4 : 12, dx: gantry ? 0 : (o[0] < iso[0] * gain ? -34 : 34), color: c }));
        }
        axes.add(ball(0.2, new THREE.MeshStandardMaterial({ color: COLORS.iso, emissive: COLORS.iso, emissiveIntensity: 0.9 }), ...at), rod([0, 0, 0], at.map(v => v + 1e-4), 0.03, glow(COLORS.iso, 0.9)));
        isoTag.move(at);
        const s = (v, plus, minus) => `${Math.abs(v).toFixed(2)} mm ${Math.abs(v) < 0.005 ? '' : v > 0 ? plus : minus}`;
        write([['Radiation isocentre from BB', shift.toFixed(2) + ' mm'], ['X', s(iso[0], 'left', 'right')], ['Y', s(-iso[2], 'toward gantry', 'away from gantry')], ['Z', s(iso[1], 'up', 'down')]]);
        stage.invalidate();
    }
    stage.onTick(dt => { spin += dt * 0.35; head.rotation.z = -spin; });
    return p => { points = p; draw(); };
}
