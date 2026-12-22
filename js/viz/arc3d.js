// 3D view of beams going round the patient, shared by the technique and VMAT optimiser pages. 1 unit = 10 cm, isocentre at the origin.
import { THREE, createStage, metal, glow, mesh, box, disposeGroup } from './stage.js';
import { person } from './body.js';
import { SAD, PITCH, axes } from './planner.js';

/**
 * The gantry ring round the patient. `wash` is the canvas holding the dose colours.
 * update() takes { site, grid, plan, gantry, color } and, for an arc, may say which control points are `delivered` and how tall each `bar` is.
 */
export function createArcView({ stageEl, wash, playable = true }) {
    const stage = createStage(stageEl, { playable, position: [6.5, 6.5, 15.5], target: [0, 0.7, 0], fov: 40, min: 3, max: 45, label: 'Beams, fluence and dose around the patient in 3D' }); if (!stage) return null;
    stage.play(false);
    const { scene } = stage, dyn = new THREE.Group(), body = new THREE.Group(), head = new THREE.Group(); scene.add(dyn, body, head);
    head.add(box(1.7, 1.3, 1.7, metal(0x9db1c4), 0, 6.1, 0), box(1.1, 0.25, 1.1, metal(0x4d5f75), 0, 5.35, 0));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(6.9, 0.03, 8, 140), glow(0x8ed5ff, 0.3)); scene.add(ring);
    const tex = new THREE.CanvasTexture(wash); tex.colorSpace = THREE.SRGBColorSpace;
    const plane = mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })); plane.renderOrder = 2; scene.add(plane);
    for (const [t, a] of [['0°', 0], ['90°', 90], ['180°', 180], ['270°', 270]]) { const r = a * Math.PI / 180; stage.label(t, [7.4 * Math.sin(r), 7.4 * Math.cos(r), 0], { dy: 0, color: 0x9bb8cd }); }
    // Page cm (x, y down, isocentre at S.iso) → scene units, isocentre at the origin
    const P = (S, x, y, z = 0) => [(x - S.iso[0]) / 10, -(y - S.iso[1]) / 10, z];
    let site = '', tags = [];
    function anatomy(S, g) {
        disposeGroup(body); tags.forEach(t => t.remove()); tags = []; tex.dispose();
        const hn = site === 'headneck', p = person({ opacity: 0.17 }), k = hn ? 1.12 : 1; p.scale.setScalar(k); p.position.set(0, S.iso[1] / 10, hn ? 6.35 * k : 0); body.add(p);
        const couch = box(5, 0.3, 22, metal(0x22303f, { metalness: 0.2, transparent: true, opacity: 0.8 }), 0, S.iso[1] / 10 - (hn ? 0.95 : 1.35), hn ? 6 : 2); body.add(couch);
        for (const s of [S.ptv, ...S.oars]) {
            const long = { ptv: hn ? 3.5 : 3, rectum: 5, cord: 12, bladder: 3 }[s.key] || 2.4, pts = [];
            if (s.key === 'ptv' && hn) { // concave target: extrude its real outline
                const sh = new THREE.Shape(), ring = []; for (let a = 0; a < 360; a += 4) { const t = a * Math.PI / 180, x = 4 * Math.cos(t), y = 2.9 * Math.sin(t); if (s.inside(x * 0.999, y * 0.999)) ring.push([t, x, y]); }
                ring.sort((u, v) => ((u[0] + 5 * Math.PI / 2 - Math.PI) % (2 * Math.PI)) - ((v[0] + 5 * Math.PI / 2 - Math.PI) % (2 * Math.PI)));
                for (const [, x, y] of ring) pts.push([x, y]); const b = []; for (let a = 0; a < 360; a += 4) { const t = a * Math.PI / 180, x = 1.9 * Math.cos(t), y = 2.6 + 2.3 * Math.sin(t); if ((x / 4) ** 2 + (y / 2.9) ** 2 <= 1) b.push([x, y]); }
                const last = pts[pts.length - 1]; b.sort((u, v) => (u[0] - v[0]) * (last[0] < 0 ? 1 : -1)); pts.push(...b);
                pts.forEach(([x, y], i) => { const q = P(S, x, y); i ? sh.lineTo(q[0], q[1]) : sh.moveTo(q[0], q[1]); });
                const g = new THREE.ExtrudeGeometry(sh, { depth: 0.7, bevelEnabled: false }); g.translate(0, 0, -0.35); body.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: s.color, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide })));
            } else { const m = mesh(new THREE.SphereGeometry(1, 32, 20), new THREE.MeshStandardMaterial({ color: s.color, roughness: 0.5, transparent: true, opacity: s.key === 'ptv' ? 0.65 : 0.4, depthWrite: false }), ...P(S, ...s.c)); m.scale.set(s.r[0] / 10, s.r[1] / 10, long / 10); body.add(m); }
        }
        plane.scale.set(g.nx * PITCH / 10, g.ny * PITCH / 10, 1); plane.position.set(...P(S, 0, 0));
        stage.setHome(hn ? [8, 7.5, 12.5] : [6.5, 6.5, 15.5], [0, 0.7, 0]);
    }
    /** One beam: a fan coloured by fluence, plus a skyline of the fluence itself. */
    function beam(S, b, peak, col, strength, only) {
        const { u, v } = axes(b.deg), at = (w, s) => P(S, S.iso[0] + u[0] * (s - SAD) + v[0] * w * s / SAD, S.iso[1] + u[1] * (s - SAD) + v[1] * w * s / SAD);
        const pos = [], rgb = [], c = new THREE.Color(col), HZ = 2.5, segs = only ? [[only.lo, only.hi, only.w]] : b.fluence.map((f, j) => [b.lo + j * b.size, b.lo + (j + 1) * b.size, f]);
        for (const [a, z, f] of segs) {
            const q = Math.min(1, f / peak); if (q < 0.02) continue;
            for (const h of [-1, 1]) { // two faces, ±2.5 cm along the patient at isocentre
                const n = [at(a, 47), at(z, 47), at(z, 118), at(a, 118)], k = [0.47, 0.47, 1.18, 1.18].map(m => h * HZ / 10 * m); n.forEach((p, i) => { p[2] = k[i]; });
                for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(...n[i]); const f2 = i > 1 ? 0.25 : 1; rgb.push(c.r * q * f2, c.g * q * f2, c.b * q * f2); }
            }
            const bar = new THREE.Mesh(new THREE.BoxGeometry((z - a) * 0.047 * 0.9, 0.05 + 0.75 * q, 0.22), metal(col, { metalness: 0.2, emissive: col, emissiveIntensity: 0.35 })), m = at((a + z) / 2, 47 - 3.8 * q);
            bar.position.set(...m); bar.rotation.z = -b.deg * Math.PI / 180; dyn.add(bar);
        }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
        const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: strength, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })); m.renderOrder = 3; dyn.add(m);
    }
    return {
        stage,
        update({ site: name, grid, plan: p, gantry, color: col, delivered, bar }) {
            const S = grid.S; if (site !== name) { const first = !site; site = name; anatomy(S, grid); if (!first) stage.reset(); }
            disposeGroup(dyn); plane.visible = !!p; tex.needsUpdate = true; const angle = gantry % 360; head.rotation.z = -angle * Math.PI / 180;
            if (p) {
                const peak = Math.max(...p.beams.flatMap(b => p.tech === 'vmat' ? b.ap.map(a => a.w) : b.fluence)), done = gantry >= 360, passed = delivered || (b => done || b.deg <= angle);
                if (p.tech === 'vmat') { // current control point, with a trail of the monitor units already delivered
                    const now = p.beams[Math.min(p.beams.length - 1, Math.floor(angle / 6))], sum = bar || (b => b.ap.reduce((a, q) => a + q.w * (q.hi - q.lo), 0)), top = Math.max(...p.beams.map(sum));
                    for (const b of p.beams) { const a = b.deg * Math.PI / 180, on = passed(b), h = 0.08 + 0.8 * sum(b) / top, t = box(0.34, h, 0.18, glow(on ? col : 0x35506a, on ? 0.85 : 0.4), Math.sin(a) * (6.95 + h / 2), Math.cos(a) * (6.95 + h / 2), 0); t.rotation.z = -a; dyn.add(t); }
                    now.ap.forEach(a => beam(S, now, peak, col, 0.42, a));
                } else for (const b of p.beams) if (passed(b)) beam(S, b, peak, col, p.tech === '3dcrt' ? 0.3 : 0.34);
            }
            stage.invalidate();
        }
    };
}
