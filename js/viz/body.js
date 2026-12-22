// Lofted, translucent human figure shared by the 3D diagrams. 1 unit = 10 cm, supine, head toward -z, pelvis at z = 0.
import { THREE } from './stage.js';

function loft(sections, n = 32, steps = 6) {
    const c = new THREE.CatmullRomCurve3(sections.map(s => new THREE.Vector3(s[1], s[2], s[0])), false, 'centripetal');
    const p = new THREE.CatmullRomCurve3(sections.map(s => new THREE.Vector3(s[3] || 0, s[4] || 0, s[0])), false, 'centripetal');
    const rows = (sections.length - 1) * steps, pos = [], idx = [];
    for (let i = 0; i <= rows; i++) {
        const r = c.getPoint(i / rows), o = p.getPoint(i / rows);
        for (let j = 0; j <= n; j++) {
            const a = j / n * 2 * Math.PI, k = v => Math.sign(v) * Math.abs(v) ** 0.88; // slightly squared ellipse
            pos.push(o.x + Math.max(0, r.x) * k(Math.cos(a)), o.y + Math.max(0, r.y) * k(Math.sin(a)), r.z);
            if (i < rows && j < n) { const q = i * (n + 1) + j; idx.push(q, q + 1, q + n + 1, q + 1, q + n + 2, q + n + 1); }
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    return g;
}

export function person({ color = 0xb9d4e6, opacity = 0.42 } = {}) {
    const group = new THREE.Group();
    const skin = new THREE.MeshStandardMaterial({ color, roughness: 0.6, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false, depthFunc: THREE.LessEqualDepth });
    const depth = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide, transparent: true });
    const geos = [loft([[1.5, 0.05, 0.05], [1.35, 1.35, 0.85], [0, 1.8, 1.15], [-1.7, 1.5, 1.0], [-3.6, 1.65, 1.15], [-5, 1.95, 1.05], [-5.8, 1.35, 0.8], [-6.2, 0.62, 0.6], [-6.6, 0.62, 0.68], [-7.2, 0.78, 0.95], [-8, 0.78, 0.98], [-8.6, 0.5, 0.6], [-8.8, 0.02, 0.02]])];
    for (const s of [-1, 1]) {
        geos.push(loft([[0.3, 0.5, 0.6, s * 0.85], [1.2, 0.85, 0.85, s * 0.88], [3.2, 0.72, 0.74, s * 0.85, -0.05], [4.9, 0.52, 0.56, s * 0.8, 0], [6.1, 0.54, 0.6, s * 0.78, -0.2], [8, 0.32, 0.36, s * 0.75, -0.3], [8.6, 0.36, 0.85, s * 0.78, 0.15], [8.85, 0.05, 0.1, s * 0.78, 0.2]]));
        geos.push(loft([[-5.5, 0.1, 0.1, s * 1.9], [-5.1, 0.5, 0.5, s * 2.05], [-3.3, 0.4, 0.42, s * 2.35, -0.25], [-2.2, 0.36, 0.38, s * 2.4, -0.4], [-0.2, 0.24, 0.26, s * 2.35, -0.45], [0.7, 0.36, 0.2, s * 2.3, -0.5], [1.1, 0.05, 0.05, s * 2.25, -0.5]]));
    }
    // A depth-only pass first, so overlapping limbs do not double up through the translucent skin. It runs after everything inside the body is drawn.
    for (const g of geos) { const d = new THREE.Mesh(g, depth); d.renderOrder = 5; const m = new THREE.Mesh(g, skin); m.renderOrder = 6; group.add(d, m); }
    group.userData.skin = skin;
    return group;
}
