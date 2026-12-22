// TG-43 isodose surfaces for a line source. 1 unit = 1 cm, source along the x axis.
// The dose engine is the page's own calculator, passed in as radiusAt(level, theta).
import { THREE, COLORS, createStage, panel, metal, glass, glow, mesh, cyl, ball, line, rod, disposeGroup } from './stage.js';

export const LEVELS = [[100, 0xff3b3b], [50, 0xff8800], [20, 0xffee00], [10, 0x88ff00], [5, 0x00ffff], [2, 0x3b9dff], [1, 0x5b6bff]];

export function initBrachy({ stageEl, panelEl }) {
    const stage = createStage(stageEl, { position: [5.6, 5.2, 10.5], target: [0, 0, 0], fov: 38, min: 1.2, max: 40, label: 'Isodose surfaces around a brachytherapy source in 3D', playable: false });
    if (!stage) return;
    const { scene } = stage, dyn = new THREE.Group(), seed = new THREE.Group(), pick = new THREE.Group(); scene.add(dyn, seed, pick);
    let data = null, cut = 270, shown = new Set([100, 50, 20, 10, 5]);
    const grid = new THREE.GridHelper(12, 12, 0x3c668c, 0x1f3e5c); grid.material.transparent = true; grid.material.opacity = 0.35; scene.add(grid);
    scene.add(line([[-6, 0, 0], [6, 0, 0]], 0x9bb8cd, 0.5, true), line([[0, 0, 0], [0, 1, 0]], COLORS.iso, 1));
    scene.add(ball(0.06, glow(COLORS.iso), 0, 1, 0));
    stage.label('Reference: 1 cm, 90°', [0, 1, 0], { dy: -70, dx: -70, color: COLORS.iso });
    stage.label('θ = 0° (seed axis)', [6, 0, 0], { dy: -10 });
    const pointTag = stage.label('', [0, 0, 0], { dy: -30, dx: 60, color: COLORS.green });

    const ui = panel(panelEl);
    const chips = document.createElement('div'); chips.className = 'viz-chips'; chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', 'Isodose surfaces');
    LEVELS.forEach(([p, c]) => {
        const b = Object.assign(document.createElement('button'), { type: 'button', className: 'viz-chip', textContent: p + '%' }); b.style.borderLeft = '4px solid #' + new THREE.Color(c).getHexString();
        b.setAttribute('aria-pressed', shown.has(p)); b.addEventListener('click', () => { shown.has(p) ? shown.delete(p) : shown.add(p); b.setAttribute('aria-pressed', shown.has(p)); draw(); }); chips.appendChild(b);
    });
    panelEl.appendChild(chips); chips.style.gridColumn = 'span 2';
    ui.slider('Cut away', { min: 0, max: 270, step: 5, value: 360 - cut, format: v => v + '°' }, v => { cut = 360 - v; draw(); });

    function draw() {
        if (!data) return;
        disposeGroup(dyn);
        for (const [pct, c] of LEVELS) {
            if (!shown.has(pct)) continue;
            const prof = []; for (let a = 0; a <= 180; a += 3) { const r = data.radiusAt(pct, a), t = a * Math.PI / 180; prof.push(new THREE.Vector2(Math.max(0, r * Math.sin(t)), -r * Math.cos(t))); }
            const open = cut < 360, start = Math.PI * 0.12 + (360 - cut) * Math.PI / 360, len = cut * Math.PI / 180;
            const m = new THREE.Mesh(new THREE.LatheGeometry(prof, 72, start, len), new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, metalness: 0, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false }));
            m.rotation.z = Math.PI / 2; m.renderOrder = 10 - LEVELS.findIndex(l => l[0] === pct); dyn.add(m); // draw outer shells last-in, inner first
            if (open) for (const q of [start, start + len]) { const e = line(prof.map(p => new THREE.Vector3(p.x * Math.sin(q), p.y, p.x * Math.cos(q))), c, 1); e.rotation.z = Math.PI / 2; dyn.add(e); }
        }
        stage.invalidate();
    }
    function drawSeed() {
        disposeGroup(seed); const L = data.length, r = data.hdr ? 0.045 : 0.04;
        const shell = glass(0xdfe8f0, 0.32, { metalness: 0.9, roughness: 0.15 }), core = new THREE.MeshStandardMaterial({ color: 0xffc83d, emissive: 0xffa000, emissiveIntensity: 0.8 });
        const cap = mesh(new THREE.CapsuleGeometry(r, L + 0.07, 10, 24), shell); cap.rotation.z = Math.PI / 2; seed.add(cap);
        const c = cyl(r * 0.6, r * 0.6, L, core, 0, 0, 0, 24); c.rotation.z = Math.PI / 2; seed.add(c);
        if (data.hdr) seed.add(rod([-L / 2 - 0.06, 0, 0], [-6, 0, 0], 0.025, metal(0xa9b8c9))); // drive cable of an HDR source
    }
    return {
        source(d) { data = d; drawSeed(); draw(); },
        point(r, theta, dose) { // drawn in the vertical plane, like the 2D view
            disposeGroup(pick); const t = theta * Math.PI / 180, p = [r * Math.cos(t), r * Math.sin(t), 0];
            pick.add(line([[0, 0, 0], p], COLORS.green, 0.9), ball(0.07, glow(COLORS.green), ...p));
            pointTag.move(p); pointTag.set(`${dose} cGy/h`); stage.invalidate();
        }
    };
}
