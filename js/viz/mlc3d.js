// MLC leaf bank above an imager. 1 unit = 1 cm, true to scale: source at y = 100, middle of the leaves at 49, imager at isocentre distance (y = 0).
import { THREE, COLORS, createStage, metal, plastic, glow, mesh, box, ball, line, arrow, disposeGroup } from './stage.js';
import { HALF, LEAVES, PLAN, leafErrors } from './mlc-model.js';

const MLC = 49, HIGH = 6.5, LONG = 15, ROUND = 8, K = (100 - MLC) / 100, MOVE = 0.55, STAY = 0.75, N = PLAN.pickets.length;
const at = (x, y, h) => { const k = (100 - h) / 1000; return [x * k, h, -y * k]; }; // mm at isocentre to scene
const TILT = Math.PI / 180;

/** Side view of a leaf with its rounded end at x = 0 and its body towards +x, one unit wide. */
function leafShape() {
    const s = new THREE.Shape(), h = HIGH / 2, back = y => ROUND - Math.sqrt(ROUND * ROUND - y * y);
    s.moveTo(LONG, -h); s.lineTo(back(h), -h); for (let i = 1; i <= 12; i++) { const y = -h + HIGH * i / 12; s.lineTo(back(y), y); } s.lineTo(LONG, h); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false }); g.translate(0, 0, -0.5); return g;
}

export function initMlc3D({ stageEl }) {
    const stage = createStage(stageEl, { position: [18, 74, 36], target: [0, 40, 0], fov: 36, min: 12, max: 330, label: 'Two banks of 60 MLC leaves stepping a slit across an imager, with the measured errors exaggerated' });
    if (!stage) return null;
    const { scene } = stage, gantry = new THREE.Group(), coll = new THREE.Group(), beam = new THREE.Group(), prints = new THREE.Group(), plan = new THREE.Group(); scene.add(gantry); gantry.add(coll, plan); coll.add(beam, prints);

    const body = leafShape(), mirror = body.clone().applyMatrix4(new THREE.Matrix4().makeRotationY(Math.PI)), bank = {};
    for (const [side, g] of [['A', body], ['B', mirror]]) { const m = bank[side] = new THREE.InstancedMesh(g, metal(0xffffff, { metalness: 0.55, roughness: 0.42 }), 60); m.frustumCulled = false; coll.add(m); }
    const steel = { A: new THREE.Color(0xa9c6da), B: new THREE.Color(0xc9b48f) }, bad = new THREE.Color(0xff6a3d);
    const source = ball(0.8, glow(COLORS.photon), 0, 100, 0);
    gantry.add(box(43, 1.6, 43, plastic(0xcfdbe4), 0, -1.1, 0), box(41, 0.1, 41, plastic(0x0b1522), 0, -0.24, 0), source);
    for (const i of [-1, 1]) for (const j of [-1, 1]) gantry.add(line([[0, 100, 0], [i * 11, 0, j * 20]], COLORS.photon, 0.16));
    for (const x of PLAN.pickets) for (const e of [-HALF, HALF]) plan.add(line([at(x + e, -204, 0.08), at(x + e, 204, 0.08)], 0xffffff, 0.5, true));
    const gravity = arrow([0, 0, 0], [0, -12, 0], 0xcbd5e1, 2.4, 0.28); scene.add(gravity);

    const tagA = new THREE.Object3D(), tagB = new THREE.Object3D(), tagP = new THREE.Object3D(), tagS = new THREE.Object3D(); coll.add(tagA, tagB); gantry.add(tagP, tagS);
    tagA.position.set(LONG - 1, MLC + HIGH / 2, 6); tagB.position.set(1 - LONG, MLC + HIGH / 2, 6); tagP.position.set(17, 0, 21.5); tagS.position.set(0, 100, 0);
    stage.label('Bank A (X2)', tagA, { color: 0xa9c6da }); stage.label('Bank B (X1)', tagB, { color: 0xc9b48f }); stage.label('Imager', tagP, { dy: 20 }); const sourceTag = stage.label('Source', tagS, { dx: 40, dy: 0, color: COLORS.photon }); const gravityTag = stage.label('Gravity', gravity, { dx: 40, dy: 8, color: 0xcbd5e1 });
    const fault = new THREE.Object3D(); coll.add(fault); const faultTag = stage.label('', fault, { color: 0xff6a3d, dy: -40, visible: false });

    let s = null, pos = null, view = 'leaves', framed = null, clock = 0, shown = -1;
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3();
    const tip = (side, i, x) => x + pos[side][i] + (side === 'A' ? 1 : -1) * PLAN.gap / 2; // mm at isocentre
    function setLeaves(x) {
        for (const side of ['A', 'B']) { LEAVES.forEach(([y, w], i) => bank[side].setMatrixAt(i, M.compose(V.set(tip(side, i, x) / 10 * K, MLC, -y / 10 * K), Q, S.set(1, 1, w / 10 * K * 0.93)))); bank[side].instanceMatrix.needsUpdate = true; }
        if (s.fault) fault.position.set(tip(s.fault.side, s.fault.i, x) / 10 * K + (s.fault.side === 'A' ? 2 : -2), MLC + HIGH / 2, -LEAVES[s.fault.i][0] / 10 * K);
    }
    const surface = (tris, material) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(tris, 3)); return new THREE.Mesh(g, material); };
    const quad = (v, a, b, c, d) => v.push(...a, ...b, ...c, ...a, ...c, ...d);
    /** Edges of the open slit in each row, in mm at isocentre. The beam reaches a little past the leaf tips: half the leaf gap on each side. */
    const rows = x => LEAVES.map(([y, w], i) => [y - w / 2, y + w / 2, tip('B', i, x) - PLAN.dlg / 2, tip('A', i, x) + PLAN.dlg / 2]).filter(r => r[3] > r[2]);
    function setBeam(k) {
        disposeGroup(beam); if (k === null) return; const v = [], r = rows(PLAN.pickets[k]), top = MLC + 14;
        r.forEach(([y0, y1, l, h], i) => { for (const x of [l, h]) quad(v, at(x, y0, 0.1), at(x, y1, 0.1), at(x, y1, top), at(x, y0, top)); const n = r[i + 1]; if (n) for (const j of [2, 3]) if (Math.abs(n[j] - r[i][j]) > 0.01) quad(v, at(r[i][j], y1, 0.1), at(n[j], y1, 0.1), at(n[j], y1, top), at(r[i][j], y1, top)); });
        if (r.length) for (const [y, q] of [[r[0][0], r[0]], [r[r.length - 1][1], r[r.length - 1]]]) quad(v, at(q[2], y, 0.1), at(q[3], y, 0.1), at(q[3], y, top), at(q[2], y, top));
        beam.add(surface(v, glow(COLORS.photon, 0.13, { blending: THREE.AdditiveBlending })));
    }
    function setPrints() { disposeGroup(prints); for (const x of PLAN.pickets) { const v = []; for (const [y0, y1, l, h] of rows(x)) quad(v, at(l, y0, 0.02), at(h, y0, 0.02), at(h, y1, 0.02), at(l, y1, 0.02)); prints.add(surface(v, glow(0xbfe6f7, 0.85))); } }

    /** One cycle: move to a picket, stop, beam on, and leave its strip on the imager. */
    function pose() {
        if (!s) return; const one = MOVE + STAY, t = clock % (one * N + 1.4), k = Math.min(N - 1, Math.floor(t / one)), f = Math.min(1, (t - k * one) / MOVE), from = PLAN.pickets[Math.max(0, k - 1)], ease = f * f * (3 - 2 * f), on = f >= 1 && t < one * N;
        setLeaves(from + (PLAN.pickets[k] - from) * ease); prints.children.forEach((p, i) => { p.visible = i < k || (i === k && f >= 1); });
        const key = on ? k : null; if (key !== shown) { shown = key; setBeam(key); }
    }
    const still = () => { clock = 3 * (MOVE + STAY) + MOVE + 0.1; pose(); prints.children.forEach(p => { p.visible = true; }); };
    function look(name) {
        view = name; const a = -s.gantry * TILT, turn = (x, y) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)], up = turn(0, 1), centre = h => [...turn(0, h), 0];
        const from = (h, d, along, front) => { const c = centre(h); return [[c[0] + up[0] * d * along + d * 0.12, c[1] + up[1] * d * along + d * 0.12, d * front], c]; };
        const side = s.gantry % 180 !== 0, [p, t] = name === 'whole' ? from(48, 172, 0.1, 0.95) : name === 'beam' ? [centre(100).map((v, i) => i === 2 ? 0.8 : v), centre(20)] : from(MLC - 6, side ? 54 : 44, 0.66, 0.7);
        source.visible = name !== 'beam'; sourceTag.show(name !== 'beam');
        // The gravity arrow stays upright and sits beside whatever is in view
        const g = name === 'whole' ? { 0: [-34, 40], 90: [46, 34], 180: [-34, -26], 270: [-46, 34] }[s.gantry] : (c => [c[0] + (side ? up[0] * 15 : -24), c[1] + (side ? 14 : 5)])(centre(MLC)); gravity.position.set(g[0], g[1], 0); gravity.visible = name !== 'beam' || side; gravityTag.show(gravity.visible);
        stage.setHome(p, t); stage.reset();
    }
    stage.onTick(dt => { clock += dt; pose(); });
    return {
        /** `errors` null means they are being kept from the learner: the leaves are then drawn where the plan wants them. */
        update({ errors, gantry: angle, scale }) {
            const e = errors, hide = !e; pos = hide ? { A: new Float64Array(60), B: new Float64Array(60) } : leafErrors(e, angle);
            for (const side of ['A', 'B']) for (let i = 0; i < 60; i++) pos[side][i] = Math.max(-28, Math.min(28, pos[side][i] * scale));
            const one = !hide && e.leafError ? { side: e.side, i: e.leaf - 1 } : null; s = { gantry: angle, fault: one };
            for (const side of ['A', 'B']) { for (let i = 0; i < 60; i++) bank[side].setColorAt(i, one && one.side === side && one.i === i ? bad : steel[side]); bank[side].instanceColor.needsUpdate = true; }
            faultTag.show(!!one); if (one) faultTag.set(`Pair ${e.leaf}, bank ${e.side}`);
            coll.rotation.y = hide ? 0 : Math.max(-20, Math.min(20, e.rotation * scale)) * TILT; gantry.rotation.z = -angle * TILT;
            setPrints(); shown = -1; if (stage.playing) pose(); else still(); if (framed !== angle) { framed = angle; look(view); } stage.invalidate();
        }, look
    };
}
