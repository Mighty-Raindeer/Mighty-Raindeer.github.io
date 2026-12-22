// To-scale C-arm linac. 1 scene unit = 10 cm, isocentre at the origin.
// Axes follow IEC 61217 seen from the foot of the couch: +x = IEC X, +y = IEC Z (up), -z = IEC Y (toward the gantry).
import { THREE, COLORS, createStage, panel, metal, plastic, glass, glow, mesh, box, cyl, ball, line, rod, tube, dimension, particles, disposeGroup } from './stage.js';
import { person } from './body.js';

const at = s => 10 - s / 10;              // height of a plane s cm downstream of the target
const HALF_PI = Math.PI / 2;
// Lathe start/length: each leaves a quarter open toward the default camera
const CUT_Y = [0.53 * Math.PI, 1.5 * Math.PI], CUT_Z = [0.84 * Math.PI, 1.42 * Math.PI];

export const PARTS = {
    gun: ['Electron gun', 'Thermionic emission from a heated cathode, injected in microsecond pulses synchronised with the RF. A grid (triode gun) or the cathode voltage (diode gun) sets the beam current.'],
    guide: ['Accelerating waveguide', 'Standing-wave, side-coupled copper structure. Neighbouring accelerating cavities are half an RF wavelength long (about 5 cm at 3 GHz) and carry opposite fields; each bunch crosses a cavity exactly when its field points the right way.'],
    rf: ['RF power source', 'A klystron (amplifier) or magnetron (oscillator) supplies megawatt microwave pulses near 3 GHz through a pressurised rectangular waveguide and circulator.'],
    magnet: ['270° bending magnet', 'The beam loops over the top and crosses its own path before heading down. Different energies spread out at the middle of the bend, where the energy slit sits, then recombine at the target. That is why it is called achromatic.'],
    target: ['X-ray target', 'Tungsten backed by copper, a few millimetres thick (drawn oversized). Electrons stopping here produce bremsstrahlung. It defines the photon source, 100 cm from isocentre, and is retracted for electron beams.'],
    primary: ['Primary collimator', 'Fixed tungsten block with a conical opening. It sets the largest possible field and absorbs photons heading outside the useful cone.'],
    carousel: ['Carousel: filter / foils', 'Rotates the right device into the beam: a flattening filter for flat photon beams, an open port for FFF, or scattering foils that widen the electron pencil beam.'],
    chamber: ['Monitor ion chambers', 'Two independent sealed transmission chambers. They count monitor units, watch flatness and symmetry, and end the beam at the set MU.'],
    mirror: ['Field-light mirror', 'Thin, nearly radiotransparent mirror at 45°. The lamp sits to the side at the same optical distance as the target, so the light field matches the radiation field.'],
    yjaws: ['Upper (Y) jaws', 'Tungsten blocks about 8 cm thick. They travel on an arc so the inner face stays aligned with the diverging beam.'],
    xjaws: ['Lower (X) jaws', 'The second jaw pair, at right angles to the first. Sitting further from the source, it gives a slightly sharper geometric penumbra.'],
    mlc: ['Multileaf collimator', '60 leaf pairs, 120 leaves in all: 5 mm wide at isocentre in the central 20 cm, 10 mm outside that. Each leaf has its own motor. This is what shapes IMRT and VMAT fields.'],
    applicator: ['Electron applicator', 'Electrons scatter in air, so the field is trimmed close to the skin. The final cutout sits about 5 cm above the surface at 100 cm SSD.'],
    iso: ['Isocentre', 'Where the gantry, collimator and couch rotation axes meet, 100 cm from the source. The room lasers cross here.'],
    couch: ['Treatment couch and patient', 'Carbon-fibre top with translations and yaw (plus pitch and roll on six-axis couches). The patient lies head toward the gantry.'],
    epid: ['Electronic portal imager', 'Amorphous-silicon panel opposite the beam. Used for MV setup imaging, Winston-Lutz tests and patient-specific QA.'],
    gantry: ['Gantry', 'Rotates the whole beam line around the patient. The counterweight and beam stop opposite the head balance it.']
};

export const TOUR = [
    { part: 'gun', pos: [10, 13.5, -8], target: [0, 10.8, -14.5] },
    { part: 'rf', pos: [17, 2, -5], target: [0, 0, -19] },
    { part: 'guide', pos: [11, 13, -3], target: [0, 10.8, -7] },
    { part: 'magnet', pos: [7.5, 13, 3.5], target: [0, 11.4, 0.2] },
    { part: 'target', pos: [3.6, 11, 3.2], target: [0, 9.9, 0] },
    { part: 'primary', pos: [4, 10, 3.6], target: [0, 9.5, 0] },
    { part: 'carousel', pos: [4.5, 9.8, 4], target: [0, 8.7, 0] },
    { part: 'chamber', pos: [4.2, 9, 4], target: [0, 8.3, 0] },
    { part: 'mirror', pos: [4.6, 8.4, 4.4], target: [0, 7.8, 0] },
    { part: 'yjaws', pos: [5.4, 7.6, 5.2], target: [0, 6.7, 0] },
    { part: 'xjaws', pos: [5.2, 7, 6], target: [0, 5.9, 0] },
    { part: 'mlc', pos: [4.6, 2.6, 5.4], target: [0, 4.9, 0] },
    { part: 'iso', pos: [9, 3.5, 9], target: [0, 0, 0] }
];

// ── Beam-line path (gantry frame, x = 0): straight, up and over through 270°, then down onto the target ──
const RUN = 10.75, R = 0.62;              // height of the horizontal run, bend radius
export function beamPath(dispersion = 0, n = 90) {
    const pts = [];
    for (let i = 0; i <= n; i++) {
        const a = i / n * 1.5 * Math.PI;                 // 0 → 270°
        const off = dispersion * Math.sin(Math.PI * i / n) ** 2; // zero at entry and exit, largest at the slit
        pts.push([0, RUN + R - (R + off) * Math.cos(a), R + (R + off) * Math.sin(a) - 0]);
    }
    // The centre of the bend is at z = R, so the exit (270°) lands at z = 0, on the collimator axis.
    return pts;
}

// 120-leaf layout: [centre at isocentre, width], cm along IEC Y
export const LEAVES = (() => {
    const l = [];
    for (let i = 0; i < 10; i++) l.push([-19.5 + i, 1]);
    for (let i = 0; i < 40; i++) l.push([-9.75 + i * 0.5, 0.5]);
    for (let i = 0; i < 10; i++) l.push([10.5 + i, 1]);
    return l;
})();

/** Leaf opening [x1, x2] in cm at isocentre for each leaf row. */
export function leafPositions(shape, fx, fy) {
    return LEAVES.map(([y]) => {
        if (Math.abs(y) > fy / 2) return [0, 0];
        if (shape === 'open') return [-fx / 2, fx / 2];
        const u = y / (fy / 2);
        let a, b;
        if (shape === 'circle') { b = Math.sqrt(Math.max(0, 1 - u * u)); a = -b; }
        else { // a kidney-shaped target
            const w = Math.sqrt(Math.max(0, 1 - u * u));
            b = 0.95 * w; a = -0.8 * w + 0.72 * Math.exp(-((u / 0.42) ** 2));
        }
        return [a * fx / 2, b * fx / 2];
    });
}

export function initLinac({ stageEl, panelEl, onPart }) {
    const stage = createStage(stageEl, { position: [26, 11, 20], target: [0, 2.6, -5], fov: 36, min: 3, max: 70, label: 'Interactive 3D model of a medical linear accelerator' });
    if (!stage) return null;
    const { scene } = stage;
    const state = { mode: 'ff', gantry: 0, coll: 0, couch: 0, fx: 10, fy: 10, shape: 'kidney', cover: 'ghost', epid: false };
    const part = {};
    const P = (id, ...o) => { part[id] = stage.part({ id, title: PARTS[id][0], info: PARTS[id][1] }, ...o); };

    const floor = mesh(new THREE.CircleGeometry(30, 64), new THREE.MeshStandardMaterial({ color: 0x0c1c30, roughness: 0.95, transparent: true, opacity: 0.85 }), 0, -13.2, -4);
    floor.rotation.x = -HALF_PI; scene.add(floor);
    const grid = new THREE.GridHelper(60, 30, 0x24507a, 0x16334f); grid.position.set(0, -13.15, -4); grid.material.transparent = true; grid.material.opacity = 0.35; scene.add(grid);

    // ── Stand (fixed) ────────────────────────────────────────────────────────
    const stand = new THREE.Group(); scene.add(stand);
    const standShell = box(15, 25, 5, glass(0x9fc3dd, 0.1), 0, -0.7, -20.5); stand.add(standShell);
    const kly = new THREE.Group(); kly.position.set(0, -4, -20.5); stand.add(kly);
    kly.add(cyl(1.5, 1.7, 2.2, metal(0x55657a), 0, -3.4, 0), cyl(0.7, 0.7, 5, metal(COLORS.copper), 0, 0, 0), cyl(1.15, 1.15, 1.7, metal(0x7b8da3), 0, 3.2, 0));
    [-1.5, -0.5, 0.5, 1.5].forEach(y => { const t = mesh(new THREE.TorusGeometry(0.95, 0.2, 14, 36), metal(COLORS.copper), 0, y, 0); t.rotation.x = HALF_PI; kly.add(t); });
    const wg = metal(0xc79a6b);
    stand.add(box(0.72, 0.34, 2.6, wg, 0, -2.2, -18.7), box(0.72, 2.4, 0.34, wg, 0, -1.1, -17.5), cyl(0.7, 0.7, 0.5, metal(0xa9b8c9), 0, 0, -17.2).rotateX(HALF_PI));
    P('rf', kly);

    // ── Gantry (rotates about z) ─────────────────────────────────────────────
    const gantry = new THREE.Group(); scene.add(gantry);
    const shellMat = glass(0xcfe6f5, 0.1);
    const profile = new THREE.Shape(); // side view: horizontal = z, vertical = y
    profile.moveTo(3.4, 5); profile.lineTo(3.4, 11.6); profile.quadraticCurveTo(3.4, 13.6, 1.4, 13.6); profile.lineTo(-15.5, 12.9);
    profile.quadraticCurveTo(-17, 12.7, -17, 11); profile.lineTo(-17, -11); profile.quadraticCurveTo(-17, -12.4, -15.5, -12.4);
    profile.lineTo(-5, -12.4); profile.lineTo(-4.4, -8.5); profile.lineTo(-11.5, -7.5); profile.quadraticCurveTo(-12.6, -7.2, -12.6, -6);
    profile.lineTo(-12.6, 7.4); profile.quadraticCurveTo(-12.6, 9.1, -11, 9.1); profile.lineTo(-3.4, 9.1); profile.lineTo(-3.4, 5); profile.closePath();
    const shell = new THREE.Mesh(new THREE.ExtrudeGeometry(profile, { depth: 6.8, bevelEnabled: true, bevelSize: 0.25, bevelThickness: 0.25, bevelSegments: 3, curveSegments: 10 }), shellMat);
    shell.rotation.y = -HALF_PI; shell.position.x = 3.4; gantry.add(shell);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(shell.geometry, 30), new THREE.LineBasicMaterial({ color: 0x8ed5ff, transparent: true, opacity: 0.22 }));
    edges.rotation.copy(shell.rotation); edges.position.copy(shell.position); gantry.add(edges);
    const weight = box(5.4, 3, 7.5, metal(0x33445a), 0, -10.6, -10.8); gantry.add(weight);
    P('gantry', weight);

    // Feed from the rotary joint to the guide
    gantry.add(box(0.72, 0.34, 1.6, wg, 0, 0, -16.2), box(0.72, 10.2, 0.34, wg, 0, 5, -15.5), box(0.72, 0.34, 5.2, wg, 0, 9.95, -13), box(0.72, 0.7, 0.34, wg, 0, 10.1, -10.4));

    // Accelerating guide: 25 half-wavelength cavities, cut away toward +x
    const N = 25, PITCH = 0.5, Z0 = -13.6;
    const guide = new THREE.Group(); guide.position.y = RUN; gantry.add(guide);
    const prof = [];
    for (let i = 0; i < N; i++) {
        const z = Z0 + i * PITCH;
        prof.push([0.09, z - 0.05], [0.09, z + 0.05], [0.4, z + 0.09], [0.4, z + PITCH - 0.09]);
    }
    prof.push([0.09, Z0 + N * PITCH - 0.05], [0.09, Z0 + N * PITCH + 0.05], [0.5, Z0 + N * PITCH + 0.05], [0.5, Z0 - 0.05], [0.09, Z0 - 0.05]);
    const zLathe = (points, mat, cut = true) => {
        const g = new THREE.LatheGeometry(points.map(p => new THREE.Vector2(p[0], p[1])), 40, ...(cut ? CUT_Z : [0, 2 * Math.PI]));
        const m = new THREE.Mesh(g, mat); m.rotation.x = HALF_PI; return m;
    };
    guide.add(zLathe(prof, metal(COLORS.copper)));
    const cavities = [];
    for (let i = 0; i < N; i++) {
        const z = Z0 + (i + 0.5) * PITCH;
        const m = glow(0xffffff, 0.35, { blending: THREE.AdditiveBlending });
        const c = cyl(0.36, 0.36, PITCH - 0.16, m, 0, 0, z, 24); c.rotation.x = HALF_PI; guide.add(c); cavities.push(m);
        if (i < N - 1) { // side-coupling cavities, alternating top and bottom
            const s = cyl(0.15, 0.15, 0.3, metal(0xb87440), 0, (i % 2 ? -1 : 1) * 0.6, z + PITCH / 2, 20); s.rotation.x = HALF_PI; guide.add(s);
        }
    }
    P('guide', guide);

    const gun = new THREE.Group(); gun.position.set(0, RUN, Z0 - 0.1); gantry.add(gun);
    gun.add(zLathe([[0.09, 0], [0.3, -0.25], [0.62, -0.5], [0.62, -1.5], [0.3, -1.7], [0.1, -1.7]], metal(0xb8c6d4)));
    const cathode = cyl(0.24, 0.24, 0.1, new THREE.MeshStandardMaterial({ color: 0xff7a3d, emissive: 0xff5a1f, emissiveIntensity: 1.6 }), 0, 0, -1.15); cathode.rotation.x = HALF_PI;
    gun.add(cathode); P('gun', gun);

    // 270° magnet: three sector poles behind and in front of the loop, plus the energy slit
    const magnet = new THREE.Group(); gantry.add(magnet);
    for (let k = 0; k < 3; k++) {
        const s = new THREE.Shape(), a0 = -HALF_PI + k * HALF_PI + 0.1, a1 = a0 + HALF_PI - 0.2;
        s.absarc(0, 0, R + 0.42, a0, a1, false); s.absarc(0, 0, 0.16, a1, a0, true); s.closePath();
        const g = new THREE.ExtrudeGeometry(s, { depth: 0.34, bevelEnabled: false, curveSegments: 18 });
        for (const x of [-0.12, 0.46]) {
            const m = new THREE.Mesh(g, x < 0 ? metal(0x4d6ea3) : glass(0x7fb2ff, 0.16));
            // shape (u, v) → (z, y); extrusion → -x
            m.rotation.y = -HALF_PI; m.position.set(x, RUN + R, R); magnet.add(m);
        }
    }
    const slit = metal(COLORS.tungsten);
    // Mid-bend (135°) is where the energies are furthest apart
    const mid = r => [0, RUN + R - r * Math.cos(0.75 * Math.PI), R + r * Math.sin(0.75 * Math.PI)];
    magnet.add(rod(mid(R + 0.13), mid(R + 0.4), 0.07, slit), rod(mid(R - 0.13), mid(R - 0.4), 0.07, slit));
    P('magnet', magnet);
    const eLine = glow(COLORS.electron, 0.9);
    const eBeam = new THREE.Group(); gantry.add(eBeam);
    eBeam.add(rod([0, RUN, Z0 - 1.1], [0, RUN, R], 0.018, eLine));
    [[-0.1, 0xf87171, 0.55], [0, COLORS.electron, 0.95], [0.1, 0x60a5fa, 0.55]].forEach(([d, c, o]) => eBeam.add(tube(beamPath(d), d ? 0.012 : 0.022, glow(c, o), 120)));
    eBeam.add(rod([0, RUN + R, 0], [0, at(0), 0], 0.02, eLine));

    // ── Treatment head ───────────────────────────────────────────────────────
    const head = new THREE.Group(); gantry.add(head);
    const yLathe = (pts, mat) => new THREE.Mesh(new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(...p)), 48, ...CUT_Y), mat);
    const target = new THREE.Group(); target.add(cyl(0.17, 0.17, 0.04, metal(0xd9e2ea), 0, at(0) - 0.02, 0), cyl(0.17, 0.17, 0.08, metal(COLORS.copper), 0, at(0) - 0.08, 0), box(0.9, 0.05, 0.16, metal(COLORS.steel), -0.6, at(0) - 0.05, 0));
    head.add(target); P('target', target);
    const cone = s => s / 10 * 0.25;     // primary collimator: 14° half-angle
    const primary = yLathe([[cone(2), at(2)], [1.5, at(2)], [1.5, at(8)], [cone(8), at(8)], [cone(2), at(2)]], metal(COLORS.tungsten));
    head.add(primary); P('primary', primary);

    const carousel = new THREE.Group(); carousel.position.set(-0.95, at(12.8), 0); head.add(carousel);
    const plate = new THREE.Shape(); plate.absarc(0, 0, 1.55, 0, 2 * Math.PI);
    for (let k = 0; k < 3; k++) { const h = new THREE.Path(), a = k * 2 * Math.PI / 3; h.absarc(0.95 * Math.cos(a), 0.95 * Math.sin(a), 0.44, 0, 2 * Math.PI); plate.holes.push(h); }
    const plateMesh = new THREE.Mesh(new THREE.ExtrudeGeometry(plate, { depth: 0.08, bevelEnabled: false, curveSegments: 40 }), metal(0x7d8fa5)); plateMesh.rotation.x = HALF_PI; plateMesh.position.y = 0.04; carousel.add(plateMesh);
    // Port 0: flattening filter. Port 1: open (FFF). Port 2: scattering foils.
    const port = k => [0.95 * Math.cos(k * 2 * Math.PI / 3), 0.95 * Math.sin(k * 2 * Math.PI / 3)];
    const filter = mesh(new THREE.LatheGeometry([[0.001, 0.26], [0.05, 0.22], [0.14, 0.12], [0.26, 0.04], [0.4, 0], [0.001, 0]].map(p => new THREE.Vector2(...p)), 40), metal(0xe0924a), port(0)[0], 0.02, port(0)[1]);
    carousel.add(filter);
    carousel.add(cyl(0.42, 0.42, 0.015, metal(0xe8d48a), port(2)[0], 0.05, port(2)[1]), cyl(0.16, 0.16, 0.04, metal(0xf2e3a8), port(2)[0], -0.05, port(2)[1]));
    P('carousel', carousel);

    const chamber = new THREE.Group();
    [16.4, 17.3].forEach(s => { chamber.add(cyl(0.62, 0.62, 0.03, glass(0xf5c76b, 0.55), 0, at(s), 0)); const t = mesh(new THREE.TorusGeometry(0.66, 0.05, 12, 48), metal(0xc6d3df), 0, at(s), 0); t.rotation.x = HALF_PI; chamber.add(t); });
    head.add(chamber); P('chamber', chamber);
    const mirror = new THREE.Group();
    const mir = box(1.15, 0.02, 1.62, glass(0xa5f3fc, 0.5, { metalness: 0.9, roughness: 0.05 }), 0, at(23), 0); mir.rotation.x = Math.PI / 4;
    mirror.add(mir, ball(0.13, new THREE.MeshStandardMaterial({ color: 0xfff3c4, emissive: 0xffe08a, emissiveIntensity: 1.2 }), 0, at(23), -1.9));
    head.add(mirror); P('mirror', mirror);

    // ── Collimator (rotates about the beam axis) ─────────────────────────────
    const coll = new THREE.Group(); head.add(coll);
    // Block whose inner face lies on the ray from the source through ±half (cm at isocentre).
    const jawPair = (s0, s1, axis) => {
        const s = (s0 + s1) / 2, t = (s1 - s0) / 10, depth = 1.35, across = 2.5;
        const g = new THREE.BoxGeometry(axis === 'x' ? depth : across, t, axis === 'x' ? across : depth);
        g.translate(axis === 'x' ? depth / 2 : 0, 0, axis === 'x' ? 0 : depth / 2);
        const make = sign => {
            const holder = new THREE.Group(), m = new THREE.Mesh(g, metal(COLORS.tungsten));
            if (sign < 0) m.rotation.y = Math.PI; holder.add(m); coll.add(holder);
            holder.userData.set = half => { // half: jaw edge in cm at isocentre
                const e = half / 100 * s / 10, a = Math.atan(half / 100);
                holder.position.set(axis === 'x' ? sign * e : 0, at(s), axis === 'z' ? sign * e : 0);
                if (axis === 'x') holder.rotation.z = sign * a; else holder.rotation.x = -sign * a;
            };
            return holder;
        };
        return [make(-1), make(1)];
    };
    const yj = jawPair(28, 35.8, 'z'), xj = jawPair(36.7, 44.5, 'x');
    P('yjaws', ...yj); P('xjaws', ...xj);

    const S_MLC = 51, LEAF_L = 1.5;
    const leafMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.58, 1), metal(0xaebccb), LEAVES.length * 2);
    leafMesh.frustumCulled = false; coll.add(leafMesh); P('mlc', leafMesh);
    const applicator = new THREE.Group(); head.add(applicator);
    const steel = metal(0xa9b8c9);
    const frame = (s, half, w) => { const g = new THREE.Group(); for (const k of [-1, 1]) { g.add(box(2 * half + 2 * w, 0.12, w, steel, 0, at(s), k * (half + w / 2)), box(w, 0.12, 2 * half, steel, k * (half + w / 2), at(s), 0)); } return g; };
    applicator.add(frame(60, 1.05, 0.5), frame(78, 0.8, 0.4));
    for (const i of [-1, 1]) for (const j of [-1, 1]) applicator.add(rod([i * 1.4, at(60), j * 1.4], [i * 0.95, at(95), j * 0.95], 0.05, steel));
    const cutout = new THREE.Group(); applicator.add(cutout); P('applicator', applicator);

    // ── EPID, isocentre, couch ───────────────────────────────────────────────
    const epid = new THREE.Group(); gantry.add(epid);
    epid.add(box(4.3, 0.35, 4.3, plastic(0xdbe6ee), 0, -5, 0), box(4, 0.03, 4, plastic(0x1d2b3b), 0, -4.8, 0), rod([0, -5.2, -1.8], [0, -8.2, -12], 0.25, metal(0x8fa3b8)));
    P('epid', epid);
    const iso = new THREE.Group(); scene.add(iso);
    iso.add(ball(0.13, new THREE.MeshStandardMaterial({ color: COLORS.iso, emissive: COLORS.iso, emissiveIntensity: 0.9 }), 0, 0, 0));
    for (const d of [[4, 0, 0], [0, 4, 0], [0, 0, 4]]) iso.add(line([d.map(v => -v), d], 0xff5a4a, 0.55));
    P('iso', iso);

    const couch = new THREE.Group(); scene.add(couch);
    couch.add(box(5.2, 0.5, 23, plastic(0x22303f), 0, -1.75, 8.5));
    couch.add(box(4, 1, 9, metal(0x5b6c80), 0, -2.6, 14), box(3.4, 9.3, 5, metal(0x3d4d61), 0, -7.8, 15), cyl(5.6, 5.6, 0.2, metal(0x46586d), 0, -13, 0, 64));
    couch.add(box(3.4, 0.6, 15, metal(0x3d4d61), 0, -12.7, 8));
    const patient = person(); patient.position.set(0, -0.3, 0); couch.add(patient); // head-first supine, target mid-pelvis
    P('couch', couch);

    const sad = dimension([4.6, 10, 0], [4.6, 0, 0], [0.25, 0, 0]); gantry.add(sad);
    const sadMid = new THREE.Object3D(); sadMid.position.set(4.6, 5, 0); gantry.add(sadMid);
    stage.label('SAD 100 cm', sadMid, { dy: 0, dx: 46, color: 0x9bb8cd });

    // ── Beam volume: swept from the source through the actual aperture ───────
    const beam = new THREE.Group(); coll.add(beam);
    const sweep = (polys, s0, s1, mat) => { // polys: closed outlines in cm at isocentre
        const v = [];
        const pt = ([x, y], s) => [x * s / 1000, at(s), -y * s / 1000];
        for (const poly of polys) for (let i = 0; i < poly.length; i++) {
            const a = poly[i], b = poly[(i + 1) % poly.length];
            const A = pt(a, s0), B = pt(b, s0), C = pt(b, s1), D = pt(a, s1);
            v.push(...A, ...B, ...C, ...A, ...C, ...D);
        }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
        return new THREE.Mesh(g, mat);
    };
    const circle = r => Array.from({ length: 48 }, (_, i) => [r * Math.cos(i * Math.PI / 24), r * Math.sin(i * Math.PI / 24)]);
    let open = [];
    /** Outline of the MLC opening, stepping leaf by leaf. */
    const outline = () => {
        const rows = LEAVES.map(([y, w], i) => [y - w / 2, y + w / 2, ...open[i]]).filter(r => r[3] - r[2] > 0.01);
        return rows.length ? [...rows.flatMap(r => [[r[3], r[0]], [r[3], r[1]]]), ...rows.slice().reverse().flatMap(r => [[r[2], r[1]], [r[2], r[0]]])] : [];
    };
    const electronMode = () => state.mode === 'e';
    const CUT_HALF = 5;                    // 10×10 electron cutout
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), SC = new THREE.Vector3();

    function rebuild() {
        const e = electronMode(), fx = e ? 20 : state.fx, fy = e ? 20 : state.fy;
        open = e ? LEAVES.map(() => [-20, 20]) : leafPositions(state.shape, fx, fy);
        yj[0].userData.set(fy / 2); yj[1].userData.set(fy / 2); xj[0].userData.set(fx / 2); xj[1].userData.set(fx / 2);
        const k = S_MLC / 1000;
        LEAVES.forEach(([y, w], i) => [-1, 1].forEach((sign, j) => {
            const tip = open[i][j] * k;
            V.set(tip + sign * LEAF_L / 2, at(S_MLC), -y * k); SC.set(LEAF_L, 1, w * k * 0.93);
            leafMesh.setMatrixAt(i * 2 + j, M.compose(V, Q, SC));
        }));
        leafMesh.instanceMatrix.needsUpdate = true; leafMesh.computeBoundingSphere();

        disposeGroup(beam);
        const colour = e ? COLORS.electron : COLORS.photon;
        const mat = o => glow(colour, o, { blending: THREE.AdditiveBlending });
        if (e) {
            beam.add(sweep([circle(3)], 1, 12.8, mat(0.2)), sweep([circle(20)], 12.8, 58, mat(0.05)), sweep([circle(9)], 58, 95, mat(0.06)));
            const sq = [[-CUT_HALF, -CUT_HALF], [CUT_HALF, -CUT_HALF], [CUT_HALF, CUT_HALF], [-CUT_HALF, CUT_HALF]];
            beam.add(sweep([sq], 95, 102, mat(0.35)));
        } else {
            const rect = [[-fx / 2, -fy / 2], [fx / 2, -fy / 2], [fx / 2, fy / 2], [-fx / 2, fy / 2]], shape = outline();
            beam.add(sweep([circle(25)], 0.5, 28, mat(0.09)), sweep([rect], 32, 50, mat(0.14)));
            if (shape.length) {
                beam.add(sweep([shape], 50, state.epid ? 148 : 128, mat(0.13)));
                const foot = line([...shape, shape[0]].map(([x, y]) => [x / 10, 0, -y / 10]), COLORS.photon, 1); beam.add(foot);
            }
        }
        disposeGroup(cutout);
        const h = CUT_HALF / 10 * 0.95; [-1, 1].forEach(s => cutout.add(box(2.3, 0.18, 1.15 - h, metal(0x8893a0), 0, at(95), s * (h + 1.15) / 2), box(1.15 - h, 0.18, 2 * h, metal(0x8893a0), s * (h + 1.15) / 2, at(95), 0)));
        applicator.visible = e; target.position.x = e ? -0.95 : 0;
        epid.visible = state.epid;
        couch.position.y = e ? -0.9 : 0; // electrons: skin at 100 cm SSD
        readout();
        stage.invalidate();
    }

    let carouselGoal = 0;
    function applyMode() { carouselGoal = { ff: 0, fff: 1, e: 2 }[state.mode] * 2 * Math.PI / 3; if (!stage.playing) carousel.rotation.y = carouselGoal; live.length = 0; rebuild(); }
    function applyAngles() {
        gantry.rotation.z = -THREE.MathUtils.degToRad(state.gantry);
        coll.rotation.y = applicator.rotation.y = THREE.MathUtils.degToRad(state.coll);
        couch.rotation.y = THREE.MathUtils.degToRad(state.couch);
        stage.invalidate();
    }
    function applyCover() {
        const o = { solid: 0.96, ghost: 0.1, off: 0 }[state.cover];
        for (const m of [shell, standShell]) { m.visible = o > 0; m.material.opacity = o; m.material.depthWrite = o > 0.5; m.material.transparent = o < 0.9; m.material.needsUpdate = true; }
        edges.visible = state.cover === 'ghost'; stage.invalidate();
    }

    // ── Particles ────────────────────────────────────────────────────────────
    const ep = particles(700, 0.17, COLORS.electron); gantry.add(ep.points);
    const pp = particles(1400, 0.13, 0xffffff); head.add(pp.points);
    const path = [...Array.from({ length: 60 }, (_, i) => [0, RUN, Z0 - 1.1 + i / 60 * (R - Z0 + 1.1)]), ...beamPath(0, 60), [0, RUN + R * 0.5, 0], [0, at(0), 0]].map(p => new THREE.Vector3(...p));
    const curve = new THREE.CurvePath(); for (let i = 1; i < path.length; i++) if (path[i].distanceTo(path[i - 1]) > 1e-6) curve.add(new THREE.LineCurve3(path[i - 1], path[i]));
    const LEN = curve.getLength(), LUT = Array.from({ length: 801 }, (_, i) => curve.getPointAt(i / 800));
    const zStart = Z0 - 1.1;
    const live = [];                       // photons or scattered electrons in the head
    let clock = 0, owed = 0;
    const SPEED = 3.2;                     // drawn speed of light, units/s
    const BUNCH = 2 * PITCH;               // one bunch per RF wavelength (two cavities)
    const blocked = (p, s) => {            // is the particle inside the open aperture at depth s?
        const x = p.dx * 100, y = p.dy * 100; // position projected to isocentre, cm
        if (electronMode()) return s > 94 && s < 97 && Math.max(Math.abs(p.x), Math.abs(p.y)) * 10 > CUT_HALF;
        if (!p.j && s > 28) { p.j = 1; if (Math.abs(y) > state.fy / 2 || Math.abs(x) > state.fx / 2) { p.stopAt = Math.abs(y) > state.fy / 2 ? 29 : 37.5; } }
        if (p.stopAt && s > p.stopAt) return true;
        if (!p.m && s > 48.5) { p.m = 1; const i = LEAVES.findIndex(([c, w]) => Math.abs(y - c) <= w / 2); if (i < 0 || x < open[i][0] || x > open[i][1]) return true; }
        return false;
    };
    const spawn = () => {
        const a = Math.random() * 2 * Math.PI; let r;
        if (electronMode()) r = Math.sqrt(-2 * Math.log(1 - Math.random())) * 0.012;
        // Bremsstrahlung is forward-peaked; the flattening filter evens it out across the cone.
        else if (state.mode === 'fff') r = Math.min(0.25, -Math.log(1 - Math.random() * 0.9) * 0.085);
        else r = 0.25 * Math.sqrt(Math.random());
        live.push({ x: 0, y: 0, s: 0.5, dx: r * Math.cos(a), dy: r * Math.sin(a) });
    };
    stage.onTick(dt => {
        clock += dt;
        carousel.rotation.y += (carouselGoal - carousel.rotation.y) * Math.min(1, dt * 5);
        // Standing wave: neighbouring cavities are 180° apart. Bunches move at c, so they always meet an accelerating field.
        const phase = 2 * Math.PI * SPEED * clock / BUNCH;
        cavities.forEach((m, i) => {
            const f = Math.cos(phase) * (i % 2 ? -1 : 1);
            m.color.set(f > 0 ? COLORS.electron : 0xf43f5e); m.opacity = 0.05 + 0.3 * Math.abs(f);
        });
        let n = 0;
        const offset = (Z0 + PITCH / 2 - zStart) + SPEED * clock; // a bunch is centred in cavity 0 at phase 0
        for (let d = offset % BUNCH; d < LEN; d += BUNCH) for (let k = 0; k < 14; k++) {
            const t = d + (((k * 7919) % 13) / 13 - 0.5) * 0.14; if (t < 0 || t > LEN) continue;
            const q = LUT[Math.round(t / LEN * 800)], j = 0.02;
            ep.pos.set([q.x + (((k * 31) % 11) / 11 - 0.5) * j * 2, q.y + (((k * 17) % 7) / 7 - 0.5) * j * 2, q.z], n * 3);
            const c = d < 1.2 ? 0.5 : 1; ep.col.set([c, c, c], n * 3); n++;
        }
        ep.commit(n);
        // photons / scattered electrons
        owed += dt * (electronMode() ? 170 : 420); while (owed > 1) { owed--; if (live.length < 1300) spawn(); }
        const maxS = electronMode() ? 103 : state.epid ? 148 : 128;
        for (let i = live.length - 1; i >= 0; i--) {
            const p = live[i], ds = dt * 62; // cm
            p.s += ds;
            if (electronMode()) { // multiple scattering in the foils, then in air
                const sigma = (p.s > 12.8 && !p.f) ? (p.f = 1, 0.06) : 0.0035 * Math.sqrt(ds);
                p.dx += sigma * (Math.random() + Math.random() + Math.random() - 1.5) * 2; p.dy += sigma * (Math.random() + Math.random() + Math.random() - 1.5) * 2;
            }
            p.x += p.dx * ds / 10; p.y += p.dy * ds / 10;
            if (p.s > maxS || blocked(p, p.s)) live.splice(i, 1);
        }
        const c = Math.cos(coll.rotation.y), s = Math.sin(coll.rotation.y), e = electronMode();
        live.forEach((p, i) => { // collimator frame → head frame
            const x = p.x, z = -p.y; pp.pos.set([x * c + z * s, at(p.s), -x * s + z * c], i * 3);
            pp.col.set(e ? [0.13, 0.83, 0.93] : [1, 0.76, 0.2], i * 3);
        });
        pp.commit(live.length);
    });

    // ── Controls ─────────────────────────────────────────────────────────────
    const ui = panel(panelEl), deg = v => v + '°', cm = v => v + ' cm';
    ui.choice('Beam', { ff: 'Photon', fff: 'FFF', e: 'Electron' }, state.mode, v => { state.mode = v; applyMode(); });
    const shape = ui.choice('MLC shape', { open: 'Open', circle: 'Circle', kidney: 'Conformal' }, state.shape, v => { state.shape = v; rebuild(); });
    ui.choice('Covers', { solid: 'On', ghost: 'Ghost', off: 'Off' }, state.cover, v => { state.cover = v; applyCover(); });
    ui.slider('Gantry', { min: 0, max: 360, value: 0, format: deg }, v => { state.gantry = v; applyAngles(); });
    ui.slider('Collimator', { min: -90, max: 90, value: 0, format: v => (v + 360) % 360 + '°' }, v => { state.coll = v; applyAngles(); });
    ui.slider('Couch', { min: -90, max: 90, value: 0, format: v => (v + 360) % 360 + '°' }, v => { state.couch = v; applyAngles(); });
    const jx = ui.slider('X jaws at isocentre', { min: 2, max: 40, value: state.fx, format: cm }, v => { state.fx = v; rebuild(); });
    const jy = ui.slider('Y jaws at isocentre', { min: 2, max: 40, value: state.fy, format: cm }, v => { state.fy = v; rebuild(); });
    ui.toggle('Extend portal imager', false, v => { state.epid = v; rebuild(); });
    const write = ui.readout();
    function readout() {
        const e = electronMode();
        [jx, jy].forEach(s => { s.input.disabled = e; }); shape.el.style.opacity = jx.el.style.opacity = jy.el.style.opacity = e ? 0.45 : 1;
        const area = e ? 100 : LEAVES.reduce((a, [y, w], i) => a + Math.max(0, open[i][1] - open[i][0]) * w, 0);
        write([
            ['Target', e ? 'Retracted' : 'In beam'],
            ['Carousel port', { ff: 'Flattening filter', fff: 'Open', e: 'Scattering foils' }[state.mode]],
            ['Jaw setting', e ? '20 × 20 cm (preset)' : `${state.fx} × ${state.fy} cm`],
            [e ? 'Cutout area at skin' : 'Open area at isocentre', area.toFixed(0) + ' cm²'],
            ['X jaw gap in the head', ((e ? 20 : state.fx) * 0.406).toFixed(1) + ' cm']
        ]);
    }

    let tag = null;
    stage.onSelect(p => {
        tag?.remove(); tag = null;
        if (!p) return;
        const c = new THREE.Vector3();
        if (p.id === 'mlc') tag = stage.label(p.title, (() => { const o = new THREE.Object3D(); o.position.set(0.9, at(S_MLC), 0); coll.add(o); return o; })(), { dy: -34 });
        else {
            new THREE.Box3().setFromObject(p.objects[0]).getCenter(c);
            const parent = p.objects[0].parent, o = new THREE.Object3D(); parent.worldToLocal(c); o.position.copy(c); parent.add(o);
            tag = stage.label(p.title, o, { dy: -34 });
        }
        onPart?.(p.id);
    });
    applyAngles(); applyCover(); applyMode();
    if (!stage.playing) { // still frame for reduced motion
        cavities.forEach((m, i) => { m.color.set(i % 2 ? 0xf43f5e : COLORS.electron); m.opacity = 0.45; });
    }
    return {
        stage,
        focus(id, fly = true) {
            const t = TOUR.find(t => t.part === id);
            if (state.gantry && fly && t) { /* the tour views assume gantry 0 */ const s = panelEl.querySelectorAll('input[type=range]')[0]; s.value = 0; s.dispatchEvent(new Event('input')); }
            if (state.cover === 'solid') { state.cover = 'ghost'; applyCover(); panelEl.querySelectorAll('[aria-label="Covers"] button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === 'ghost')); }
            if (fly && t) stage.flyTo(t.pos, t.target);
            if (id === 'epid' && !state.epid) { panelEl.querySelector('input[type=checkbox]').click(); }
            if (part[id]) stage.select(part[id]);
        },
        overview() { stage.select(null); stage.reset(); }
    };
}
