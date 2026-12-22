// Electron applicator, insert and scatter in water. 1 unit = 1 cm; y = 0 is 100 cm from the source and the insert's lower face is at y = 5.
import { THREE, COLORS, createStage, metal, glass, glow, mesh, box, line, rod, particles, disposeGroup } from './stage.js';
import { STEP, beam, equilibriumRadius, inside, lateralBuildup, rays } from './cutout-model.js';
import { colour } from './slice.js';

const SOURCE = 100, PLATE = 5, THICK = 1.5, TOP = 15, SEGS = 26, OPEN = 230, BLOCKED = 90;
/** Repeatable random numbers, so the tracks do not jump around while a control is dragged. */
function random(seed) { return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const normal = r => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
const outline = (shape, n = 72) => shape.type === 'circle'
    ? Array.from({ length: n }, (_, i) => { const t = i / n * 2 * Math.PI; return [shape.x + shape.r * Math.cos(t), shape.y + shape.r * Math.sin(t)]; }) : shape.pts;

export function initCutout3D({ stageEl }) {
    const stage = createStage(stageEl, { position: [7, 5, 25], target: [0, 0.5, 0], fov: 36, min: 6, max: 130, label: 'Electron applicator with a shaped insert above a water phantom, with electron tracks and a dose slice' });
    if (!stage) return null;
    const { scene } = stage, dyn = new THREE.Group(), trackGroup = new THREE.Group(); scene.add(dyn, trackGroup);
    const steel = () => metal(0xa9b8c9), tags = [];
    const water = mesh(new THREE.BoxGeometry(1, 1, 1), glass(0x3b82f6, 0.13)); scene.add(water);
    water.add(new THREE.LineSegments(new THREE.EdgesGeometry(water.geometry), new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.5 })));
    const slice = document.createElement('canvas'), tex = new THREE.CanvasTexture(slice); tex.colorSpace = THREE.SRGBColorSpace;
    const sheet = mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, toneMapped: false, depthWrite: false })); scene.add(sheet);
    const dots = particles(OPEN, 0.5, COLORS.electron); scene.add(dots.points);
    let s = null, tracks = [], framed = '', view = 'scatter';
    const show = { tracks: true, blocked: true, dose: true };

    const scale = y => (SOURCE - y) / SOURCE; // beam divergence from the nominal source
    function rebuild() {
        disposeGroup(dyn); tags.forEach(t => t.remove()); tags.length = 0;
        const { shape, applicator, energy, ssd, point, eq, stats, broad } = s, half = applicator / 2, surface = SOURCE - ssd, b = beam(energy), req = equilibriumRadius(energy);
        const depth = (b.broad.length - 1) * STEP, wide = half + 3.5, at = (x, y, h) => [x * scale(h), h, -y * scale(h)];
        water.scale.set(2 * wide, depth, 2 * wide); water.position.set(0, surface - depth / 2, 0);

        // Insert: a metal plate with the opening cut through it, drawn at its real distance from the source
        const k = scale(PLATE), rim = half * k + 1.2, plate = new THREE.Shape([[-rim, -rim], [rim, -rim], [rim, rim], [-rim, rim]].map(p => new THREE.Vector2(...p)));
        plate.holes.push(new THREE.Path(outline(shape).map(([x, y]) => new THREE.Vector2(x * k, y * k))));
        const insert = new THREE.Mesh(new THREE.ExtrudeGeometry(plate, { depth: THICK, bevelEnabled: false }), metal(0xb9a37f, { roughness: 0.5 }));
        insert.rotation.x = -Math.PI / 2; insert.position.y = PLATE; dyn.add(insert);
        // Applicator frame
        const ring = (y, inner, outer, h) => { const w = outer - inner; for (const i of [-1, 1]) dyn.add(box(2 * outer, h, w, steel(), 0, y, i * (inner + outer) / 2), box(w, h, 2 * inner, steel(), i * (inner + outer) / 2, y, 0)); };
        ring(PLATE + THICK / 2, rim, rim + 0.7, THICK + 0.5); ring(TOP, half * scale(TOP) + 0.9, rim + 1.6, 0.6);
        for (const i of [-1, 1]) for (const j of [-1, 1]) dyn.add(rod([i * (rim + 0.35), PLATE + THICK, j * (rim + 0.35)], [i * (rim + 1.1), TOP, j * (rim + 1.1)], 0.22, steel()));

        // Beam through the opening
        const edge = outline(shape), wall = [], loop = h => edge.concat([edge[0]]).map(([x, y]) => at(x, y, h));
        edge.forEach((p, i) => { const q = edge[(i + 1) % edge.length], a = at(...p, PLATE), c = at(...q, PLATE), d = at(...p, surface), e = at(...q, surface); wall.push(...a, ...d, ...c, ...c, ...d, ...e); });
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(wall, 3));
        dyn.add(new THREE.Mesh(g, glow(COLORS.electron, 0.12, { blending: THREE.AdditiveBlending })), line(loop(surface + 0.03), COLORS.electron, 1), line(loop(PLATE + THICK + 0.03), COLORS.electron, 0.8));
        // Circles on the surface: equilibrium radius and equivalent field
        const circle = (r, c, dashed, h) => dyn.add(line(Array.from({ length: 73 }, (_, i) => at(point[0] + r * Math.cos(i / 36 * Math.PI), point[1] + r * Math.sin(i / 36 * Math.PI), h)), c, 1, dashed));
        circle(req, COLORS.green, true, surface + 0.05); if (eq) circle(eq, COLORS.photon, false, surface + 0.07);

        // Calculation axis with the two depths of maximum dose
        const P = h => at(...point, surface).map((v, i) => i === 1 ? h : v); dyn.add(line([P(PLATE + THICK + 1), P(surface - depth)], 0xffffff, 0.75, true));
        const disc = (z, c, r) => { const m = mesh(new THREE.TorusGeometry(r, 0.07, 10, 48), glow(c)); m.rotation.x = Math.PI / 2; m.position.set(...P(surface - z)); dyn.add(m); };
        disc(broad.dmax, 0xcbd5e1, 0.75); if (stats) disc(stats.dmax, COLORS.accent, 0.55);
        const T = (t, p, o) => tags.push(stage.label(t, p, o)), X = wide;
        T('Insert', [-rim, PLATE + THICK, rim], { dx: -46, dy: -18, color: 0xb9a37f }); T(`${applicator} × ${applicator} applicator`, [rim + 1.1, TOP, rim + 1.1], { dx: 60, dy: 16 });
        T(surface < -0.05 ? `Water surface, SSD ${ssd.toFixed(1)} cm` : 'Water surface, SSD 100 cm', [-X, surface, X], { dx: -30, dy: 20, color: COLORS.blue });
        T(`Broad-beam dmax ${broad.dmax.toFixed(1)} cm`, P(surface - broad.dmax), { dx: 128, dy: 26, color: 0xcbd5e1 }); if (stats) T(`dmax here ${stats.dmax.toFixed(1)} cm`, P(surface - stats.dmax), { dx: 118, dy: -18, color: COLORS.accent });
        T(`Equilibrium radius ${req.toFixed(1)} cm`, at(point[0] - req, point[1], surface + 0.05), { dx: -84, dy: -22, color: COLORS.green });

        // Dose slice through the calculation point
        const nx = 96, nz = b.broad.length, img = new ImageData(nx, nz), top = Math.max(...b.broad);
        for (let i = 0; i < nx; i++) { const set = rays(shape, [((i + 0.5) / nx * 2 - 1) * wide / scale(surface), point[1]], 60); for (let j = 0; j < nz; j++) img.data.set(colour(b.broad[j] * Math.max(0, lateralBuildup(set, b.sigma[j])) / top), (j * nx + i) * 4); }
        const small = document.createElement('canvas'); small.width = nx; small.height = nz; small.getContext('2d').putImageData(img, 0, 0);
        if (slice.width !== nx * 4 || slice.height !== nz * 4) { slice.width = nx * 4; slice.height = nz * 4; tex.dispose(); }
        const c = slice.getContext('2d'); c.clearRect(0, 0, slice.width, slice.height); c.imageSmoothingQuality = 'high'; c.drawImage(small, 0, 0, slice.width, slice.height); tex.needsUpdate = true;
        sheet.scale.set(2 * wide, depth, 1); sheet.position.set(0, surface - depth / 2, -point[1] * scale(surface));

        buildTracks(req, b, surface);
        const size = `${applicator}|${energy}|${Math.round((ssd - 100) / 4)}`; if (framed !== size) { framed = size; look(view); }
        apply(); stage.invalidate();
    }

    /** Camera positions: close on the water, the whole applicator, or looking down the beam. */
    function look(name) {
        view = name; const { applicator, ssd, energy } = s, mid = (PLATE + SOURCE - ssd) / 2 - 1.5 - energy / 10 - (ssd - 100) * 0.12, d = 21 + (ssd - 100) * 0.9 + energy * 0.45, D = 27 + applicator * 1.75;
        const [p, t] = { scatter: [[d * 0.3, mid + d * 0.16, d * 0.94], [0, mid, 0]], whole: [[D * 0.5, D * 0.4 + 2, D * 0.8], [0, 3.5 - (ssd - 100) / 2, 0]], beam: [[0.01, 30 + applicator * 1.6, 0.6], [0, 0, 0]] }[name];
        stage.setHome(p, t); stage.reset();
    }

    // Tracks are drawn, not simulated: random paths whose sideways spread at each depth follows the measured sigma(z)
    function buildTracks(req, b, surface) {
        disposeGroup(trackGroup); tracks = [];
        const { shape, applicator, point } = s, half = applicator / 2, rnd = random(7), top = b.broad.indexOf(Math.max(...b.broad)), peak = b.broad[top];
        const xs = outline(shape), box4 = [0, 1].map(i => [Math.min(...xs.map(p => p[i])), Math.max(...xs.map(p => p[i]))]);
        const make = open => {
            let u, v, tries = 0;
            do {
                if (open) { u = box4[0][0] + rnd() * (box4[0][1] - box4[0][0]); v = box4[1][0] + rnd() * (box4[1][1] - box4[1][0]); }
                else { const r = req * Math.sqrt(rnd()), a = rnd() * 2 * Math.PI; u = point[0] + r * Math.cos(a); v = point[1] + r * Math.sin(a); }
            } while (++tries < 60 && (inside(shape, u, v) !== open || Math.abs(u) > half || Math.abs(v) > half));
            if (tries >= 60) return null;
            const q = rnd() * 0.97 + 0.02; let end = top; while (end < b.broad.length - 1 && b.broad[end] / peak > q) end++;
            const range = Math.max(0.4, end * STEP), g = [normal(rnd), normal(rnd), normal(rnd), normal(rnd)], w = (rnd() - 0.5) * 3, pts = [];
            if (open) pts.push([u * scale(TOP - 1), TOP - 1, -v * scale(TOP - 1)]);
            let spread = 0;
            for (let i = 0; i <= SEGS; i++) {
                const z = range * i / SEGS, t = z / STEP, n = Math.min(b.sigma.length - 2, Math.floor(t)), here = (b.sigma[n] + (b.sigma[n + 1] - b.sigma[n]) * Math.min(1, t - n)) * Math.min(1, z / 0.8) / Math.SQRT2;
                spread = Math.max(spread, here); const c = Math.cos(w * z / range), d = Math.sin(w * z / range);
                pts.push([u * scale(surface) + spread * (c * g[0] + d * g[1]), surface - z, -v * scale(surface) + spread * (c * g[2] + d * g[3])]);
            }
            return pts;
        };
        const draw = (list, color, opacity) => {
            const v = []; list.forEach(p => { for (let i = 1; i < p.length; i++) v.push(...p[i - 1], ...p[i]); });
            const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
            const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false })); trackGroup.add(l); return l;
        };
        tracks = Array.from({ length: OPEN }, () => make(true)).filter(Boolean);
        draw(tracks, COLORS.electron, 0.34).userData.kind = 'tracks';
        const lost = Array.from({ length: BLOCKED }, () => make(false)).filter(Boolean);
        if (lost.length) {
            draw(lost, COLORS.red, 0.55).userData.kind = 'blocked';
            const stops = lost.map(p => [p[0], [p[0][0] * scale(TOP - 1) / scale(surface), TOP - 1, p[0][2] * scale(TOP - 1) / scale(surface)], [p[0][0] * scale(PLATE + THICK) / scale(surface), PLATE + THICK, p[0][2] * scale(PLATE + THICK) / scale(surface)]]).map(p => [p[1], p[2]]);
            draw(stops, COLORS.red, 0.5).userData.kind = 'blocked';
        }
        tracks.forEach(p => { p.k = rnd(); }); place();
    }
    function place() {
        if (!show.tracks) { dots.commit(0); return; }
        tracks.forEach((p, i) => { const t = p.k * (p.length - 1), n = Math.min(p.length - 2, Math.floor(t)), f = t - n, a = p[n], b = p[n + 1]; dots.pos.set([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f], i * 3); });
        dots.commit(tracks.length);
    }
    function apply() { trackGroup.children.forEach(l => { l.visible = show[l.userData.kind]; }); sheet.visible = show.dose; place(); }
    stage.onTick(dt => { if (!s) return; tracks.forEach(p => { // the first segment is the long flight through air
        p.k += dt * (p.k * (p.length - 1) < 1 ? 1.1 / (p.length - 1) : 0.45); if (p.k >= 1) p.k = 0; }); place(); });
    return { update(next) { s = next; rebuild(); }, look, toggle(kind, on) { show[kind] = on; apply(); stage.invalidate(); } };
}
