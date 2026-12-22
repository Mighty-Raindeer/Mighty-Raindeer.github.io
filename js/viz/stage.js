// Shared 3D stage for the study-guide diagrams: renderer, lighting, labels, picking and controls.
// Vendored three.js r170 (assets/vendor/three) so the diagrams have no CDN dependency.
import * as THREE from '../../assets/vendor/three/three.module.min.js';
import { OrbitControls } from '../../assets/vendor/three/OrbitControls.js';

export { THREE };

export const COLORS = {
    electron: 0x22d3ee, photon: 0xfbbf24, iso: 0xff6b3d, accent: 0x5dd6ff,
    steel: 0x8fa3b8, dark: 0x3a4a5e, copper: 0xd08a4e, tungsten: 0x6f7c8c,
    red: 0xf87171, blue: 0x60a5fa, green: 0x4ade80, violet: 0xc084fc
};

export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

export function metal(color = COLORS.steel, extra = {}) {
    return new THREE.MeshStandardMaterial({ color, metalness: 0.75, roughness: 0.38, side: THREE.DoubleSide, ...extra });
}
export function plastic(color, extra = {}) {
    return new THREE.MeshStandardMaterial({ color, metalness: 0.05, roughness: 0.65, side: THREE.DoubleSide, ...extra });
}
export function glass(color, opacity = 0.15, extra = {}) {
    return new THREE.MeshStandardMaterial({
        color, metalness: 0.1, roughness: 0.4, transparent: true, opacity,
        depthWrite: false, side: THREE.DoubleSide, ...extra
    });
}
export function glow(color, opacity = 1, extra = {}) {
    return new THREE.MeshBasicMaterial({
        color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1, side: THREE.DoubleSide, toneMapped: false, ...extra
    });
}

export function mesh(geometry, material, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    return m;
}
export const box = (w, h, d, mat, x, y, z) => mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z);
export const cyl = (r1, r2, h, mat, x, y, z, seg = 40) => mesh(new THREE.CylinderGeometry(r1, r2, h, seg), mat, x, y, z);
export const ball = (r, mat, x, y, z) => mesh(new THREE.SphereGeometry(r, 32, 20), mat, x, y, z);

export function line(points, color = 0xffffff, opacity = 0.6, dashed = false) {
    const g = new THREE.BufferGeometry().setFromPoints(points.map(p => Array.isArray(p) ? new THREE.Vector3(...p) : p));
    const opts = { color, transparent: true, opacity };
    const l = new THREE.Line(g, dashed
        ? new THREE.LineDashedMaterial({ ...opts, dashSize: 0.25, gapSize: 0.18 })
        : new THREE.LineBasicMaterial(opts));
    if (dashed) l.computeLineDistances();
    return l;
}
export function tube(points, radius, mat, segments = 80, closed = false) {
    const curve = new THREE.CatmullRomCurve3(points.map(p => Array.isArray(p) ? new THREE.Vector3(...p) : p), closed);
    return new THREE.Mesh(new THREE.TubeGeometry(curve, segments, radius, 12, closed), mat);
}
/** Thin cylinder between two points. */
export function rod(a, b, radius, mat) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
    const m = cyl(radius, radius, d.length(), mat, 0, 0, 0, 14);
    m.position.copy(A).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    return m;
}
export function arrow(from, to, color, headLength = 0.35, radius = 0.05) {
    const g = new THREE.Group(), mat = glow(color);
    const A = new THREE.Vector3(...from), B = new THREE.Vector3(...to), d = B.clone().sub(A), len = d.length();
    d.normalize();
    const neck = A.clone().addScaledVector(d, Math.max(0, len - headLength));
    g.add(rod(A.toArray(), neck.toArray(), radius, mat));
    const head = mesh(new THREE.ConeGeometry(radius * 3, headLength, 16), mat);
    head.position.copy(B).addScaledVector(d, -headLength / 2);
    head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
    g.add(head);
    return g;
}
/** Dimension line with end ticks. `tick` is the tick direction. */
export function dimension(a, b, tick, color = 0x9bb8cd) {
    const g = new THREE.Group(), t = new THREE.Vector3(...tick);
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
    g.add(line([A, B], color, 0.9));
    for (const p of [A, B]) g.add(line([p.clone().sub(t), p.clone().add(t)], color, 0.9));
    return g;
}

let dotTexture;
/** Round, glowing particles. Set positions/colours through the returned arrays, then call commit(n). */
export function particles(count, size, color = 0xffffff, additive = true) {
    if (!dotTexture) {
        const c = document.createElement('canvas'); c.width = c.height = 64;
        const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
        g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,.85)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = g; x.fillRect(0, 0, 64, 64);
        dotTexture = new THREE.CanvasTexture(c);
    }
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3), col = new Float32Array(count * 3).fill(1);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setDrawRange(0, 0);
    const points = new THREE.Points(geo, new THREE.PointsMaterial({
        size, color, map: dotTexture, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending
    }));
    points.frustumCulled = false;
    return {
        points, pos, col,
        commit(n) { geo.setDrawRange(0, n); geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true; }
    };
}

export function disposeGroup(group) {
    group.traverse(o => { o.geometry?.dispose(); if (o.material) [].concat(o.material).forEach(m => m.dispose()); });
    group.clear();
}

function buildEnvironment(renderer) {
    const s = new THREE.Scene();
    s.background = new THREE.Color(0x0b1a2c);
    const panel = (w, h, x, y, z, c, i) => {
        const m = mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i), side: THREE.DoubleSide }), x, y, z);
        m.lookAt(0, 0, 0); s.add(m);
    };
    panel(12, 8, 0, 12, 2, 0xffffff, 5);
    panel(8, 10, 12, 3, 6, 0xcfeaff, 3);
    panel(8, 10, -12, 2, 5, 0x5dd6ff, 1.6);
    panel(16, 4, 0, -10, 0, 0x2d4c74, 1);
    const pm = new THREE.PMREMGenerator(renderer);
    const tex = pm.fromScene(s, 0.04).texture;
    pm.dispose();
    return tex;
}

/**
 * Create a stage inside `el`.
 * @returns null when WebGL is unavailable (a message is shown in place of the scene).
 */
export function createStage(el, { position, target = [0, 0, 0], fov = 38, min = 3, max = 80, label = '3D diagram', playable = true } = {}) {
    el.classList.add('viz-stage');
    let renderer;
    try {
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    } catch (err) {
        el.classList.add('viz-unavailable');
        el.textContent = 'This 3D diagram needs WebGL, which is turned off or unavailable in this browser.';
        return null;
    }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    const canvas = renderer.domElement;
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', label + '. Drag or use the arrow keys to rotate, plus and minus to zoom.');
    el.appendChild(canvas);

    const scene = new THREE.Scene();
    scene.environment = buildEnvironment(renderer);
    scene.environmentIntensity = 0.75;
    scene.add(new THREE.HemisphereLight(0xcfeaff, 0x0b1a2c, 0.9));
    const key = new THREE.DirectionalLight(0xffffff, 1.7); key.position.set(12, 20, 16); scene.add(key);
    const rim = new THREE.DirectionalLight(0x5dd6ff, 0.9); rim.position.set(-14, 6, -12); scene.add(rim);

    const camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 400);
    const controls = new OrbitControls(camera, canvas);
    Object.assign(controls, { enableDamping: true, dampingFactor: 0.09, minDistance: min, maxDistance: max, enableZoom: false });
    // Let the page scroll: wheel zoom only after the reader clicks in, and vertical swipes still pan the page.
    canvas.style.touchAction = 'pan-y';
    canvas.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') controls.enableZoom = true; });
    canvas.addEventListener('pointerleave', () => { controls.enableZoom = false; });

    const home = { position: new THREE.Vector3(...position), target: new THREE.Vector3(...target) };
    camera.position.copy(home.position); controls.target.copy(home.target); controls.update();

    const ticks = [];
    let dirty = true, visible = true, playing = playable && !reducedMotion, last = 0, flight = null;
    // Narrow stages see less horizontally, so back the camera off to keep the subject in frame.
    let fit = 1;
    const stage = {
        el, scene, camera, controls, renderer, canvas,
        get playing() { return playing; },
        invalidate() { dirty = true; },
        onTick(fn) { ticks.push(fn); },
        play(on) { playing = on; syncPlay(); dirty = true; },
        flyTo(pos, tgt, ms = 900) {
            const T = new THREE.Vector3(...tgt), P = new THREE.Vector3(...pos).sub(T).multiplyScalar(fit).add(T);
            if (reducedMotion) { camera.position.copy(P); controls.target.copy(T); controls.update(); dirty = true; return; }
            flight = { t: 0, ms, p0: camera.position.clone(), t0: controls.target.clone(), p1: P, t1: T };
        },
        reset() { stage.flyTo(home.position.toArray(), home.target.toArray()); },
        setHome(pos, tgt) { home.position.set(...pos); home.target.set(...tgt); }
    };

    // ── Labels ───────────────────────────────────────────────────────────────
    const layer = document.createElement('div'); layer.className = 'viz-labels'; layer.setAttribute('aria-hidden', 'true');
    const leaders = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); leaders.classList.add('viz-leaders');
    el.append(leaders, layer);
    const labels = new Set();
    const v = new THREE.Vector3();
    /** Attach an HTML label to an object or point; dx/dy offset it in pixels from its anchor. */
    stage.label = (text, anchor, { color, dx = 0, dy = -16, className = '', visible: vis = true } = {}) => {
        const node = document.createElement('span'); node.className = 'viz-label ' + className; node.textContent = text; node.style.display = 'none'; // until first placed
        if (color !== undefined) node.style.setProperty('--c', '#' + new THREE.Color(color).getHexString());
        layer.appendChild(node);
        const ln = document.createElementNS('http://www.w3.org/2000/svg', 'line'); leaders.appendChild(ln);
        const L = {
            node, ln, dx, dy, visible: vis,
            anchor: anchor.isObject3D ? anchor : new THREE.Vector3(...(anchor.toArray ? anchor.toArray() : anchor)),
            set(t) { if (node.textContent !== t) { node.textContent = t; L.w = 0; dirty = true; } },
            move(p) { L.anchor = new THREE.Vector3(...p); dirty = true; },
            show(s) { L.visible = s; dirty = true; },
            remove() { node.remove(); ln.remove(); labels.delete(L); }
        };
        labels.add(L);
        return L;
    };
    function layoutLabels(w, h) {
        const placed = [];
        for (const L of labels) {
            let on = L.visible;
            if (on) {
                if (L.anchor.isObject3D) L.anchor.getWorldPosition(v); else v.copy(L.anchor);
                v.project(camera);
                on = v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05;
            }
            L.node.style.display = on ? '' : 'none';
            L.ln.style.display = on ? '' : 'none';
            if (!on) continue;
            if (!L.w) { L.w = L.node.offsetWidth; L.h = L.node.offsetHeight; }
            const ax = (v.x + 1) / 2 * w, ay = (1 - v.y) / 2 * h;
            let x = Math.min(w - L.w / 2 - 6, Math.max(L.w / 2 + 6, ax + L.dx)), y = ay + L.dy;
            const step = L.dy > 0 ? 1 : -1;
            for (let i = 0; i < 14; i++) {
                const hit = placed.find(p => Math.abs(p.x - x) < (p.w + L.w) / 2 + 4 && Math.abs(p.y - y) < (p.h + L.h) / 2 + 2);
                if (!hit) break;
                y = hit.y + step * ((hit.h + L.h) / 2 + 3);
            }
            y = Math.min(h - L.h / 2 - 4, Math.max(L.h / 2 + 4, y));
            placed.push({ x, y, w: L.w, h: L.h });
            L.node.style.transform = `translate(${(x - L.w / 2).toFixed(1)}px,${(y - L.h / 2).toFixed(1)}px)`;
            const far = Math.hypot(x - ax, y - ay) > 12;
            L.ln.style.display = far ? '' : 'none';
            if (far) {
                L.ln.setAttribute('x1', ax); L.ln.setAttribute('y1', ay);
                L.ln.setAttribute('x2', x); L.ln.setAttribute('y2', y + (y < ay ? L.h / 2 : -L.h / 2));
            }
        }
    }

    // ── Picking ──────────────────────────────────────────────────────────────
    const parts = new Map(); // object -> part
    const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
    let hovered = null, selected = null, onSelect = null, onHover = null;
    const tint = (part, level) => part && part.objects.forEach(o => o.traverse(m => {
        if (!m.isMesh || !m.material.emissive) return;
        if (!m.userData.ownMat) { m.material = m.material.clone(); m.userData.ownMat = true; m.userData.em = m.material.emissive.clone(); m.userData.ei = m.material.emissiveIntensity; }
        if (level) { m.material.emissive.set(COLORS.accent); m.material.emissiveIntensity = level; }
        else { m.material.emissive.copy(m.userData.em); m.material.emissiveIntensity = m.userData.ei; }
    }));
    stage.part = (data, ...objects) => {
        const part = { ...data, objects };
        objects.forEach(o => parts.set(o, part));
        return part;
    };
    stage.select = part => {
        if (selected && selected !== part) tint(selected, 0);
        selected = part; tint(part, 0.45); dirty = true;
        onSelect?.(part);
    };
    stage.onSelect = fn => { onSelect = fn; };
    stage.onHover = fn => { onHover = fn; };
    function pick(e) {
        if (!parts.size) return null;
        const r = canvas.getBoundingClientRect();
        mouse.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2);
        ray.setFromCamera(mouse, camera);
        for (const hit of ray.intersectObjects([...parts.keys()], true)) {
            let o = hit.object, shown = true, part = null;
            for (; o; o = o.parent) { if (!o.visible) shown = false; if (!part && parts.has(o)) part = parts.get(o); }
            if (shown && part) return part;
        }
        return null;
    }
    let down = null;
    canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; flight = null; });
    canvas.addEventListener('pointermove', e => {
        if (e.buttons) return;
        const p = pick(e);
        if (p === hovered) return;
        if (hovered && hovered !== selected) tint(hovered, 0);
        hovered = p; if (p && p !== selected) tint(p, 0.25);
        canvas.style.cursor = p ? 'pointer' : 'grab';
        onHover?.(p); dirty = true;
    });
    canvas.addEventListener('pointerup', e => {
        if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) { const p = pick(e); if (p) stage.select(p); }
        down = null;
    });

    // ── Keyboard and toolbar ────────────────────────────────────────────────
    const orbitBy = (az, pol, zoom = 1) => {
        const s = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
        s.theta += az; s.phi = Math.min(Math.PI - 0.05, Math.max(0.05, s.phi + pol));
        s.radius = Math.min(max * fit, Math.max(min, s.radius * zoom));
        camera.position.setFromSpherical(s).add(controls.target); controls.update(); dirty = true;
    };
    canvas.addEventListener('keydown', e => {
        const k = { ArrowLeft: [-0.12, 0], ArrowRight: [0.12, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1], '+': [0, 0, 0.88], '=': [0, 0, 0.88], '-': [0, 0, 1.14] }[e.key];
        if (k) { e.preventDefault(); orbitBy(...k); }
    });
    const bar = document.createElement('div'); bar.className = 'viz-toolbar';
    const button = (text, title, fn) => {
        const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.title = title; b.setAttribute('aria-label', title);
        b.addEventListener('click', fn); bar.appendChild(b); return b;
    };
    let playBtn;
    function syncPlay() { if (playBtn) { playBtn.textContent = playing ? '❚❚' : '▶'; playBtn.title = playing ? 'Pause' : 'Play'; playBtn.setAttribute('aria-label', playBtn.title); } }
    if (playable) { playBtn = button('', '', () => stage.play(!playing)); syncPlay(); }
    button('+', 'Zoom in', () => orbitBy(0, 0, 0.82));
    button('−', 'Zoom out', () => orbitBy(0, 0, 1.2));
    button('⟲', 'Reset view', () => stage.reset());
    if (el.requestFullscreen) button('⛶', 'Full screen', () => document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen());
    el.appendChild(bar);

    // ── Loop ─────────────────────────────────────────────────────────────────
    let W = 0, H = 0;
    function resize() {
        const w = el.clientWidth, h = el.clientHeight;
        if (!w || !h || (w === W && h === H)) return;
        W = w; H = h;
        const f = Math.max(1, 1.45 / (w / h));
        camera.position.sub(controls.target).multiplyScalar(f / fit).add(controls.target);
        fit = f; controls.maxDistance = max * fit;
        renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
        leaders.setAttribute('viewBox', `0 0 ${w} ${h}`); dirty = true;
    }
    new ResizeObserver(resize).observe(el);
    new IntersectionObserver(es => { visible = es[es.length - 1].isIntersecting; dirty = true; }, { rootMargin: '80px' }).observe(el);
    controls.addEventListener('change', () => { dirty = true; });
    renderer.setAnimationLoop(now => {
        const real = Math.min(0.5, (now - last) / 1000 || 0), dt = Math.min(0.05, real); last = now;
        if (!visible) return;
        if (flight) {
            flight.t = Math.min(1, flight.t + real * 1000 / flight.ms);
            const k = flight.t * flight.t * (3 - 2 * flight.t);
            camera.position.lerpVectors(flight.p0, flight.p1, k); controls.target.lerpVectors(flight.t0, flight.t1, k);
            if (flight.t >= 1) flight = null; dirty = true;
        }
        controls.update();
        if (playing) { ticks.forEach(fn => fn(dt)); dirty = true; }
        if (!dirty || !W) return;
        dirty = false;
        renderer.render(scene, camera); layoutLabels(W, H);
    });
    resize();
    return stage;
}

// ── Control-panel helpers ────────────────────────────────────────────────────
export function panel(el) {
    el.classList.add('viz-panel');
    const wrap = (text, control) => {
        const l = document.createElement('div'); l.className = 'viz-field';
        const s = document.createElement('span'); s.className = 'viz-field-name'; s.textContent = text; l.append(s, control); el.appendChild(l);
        return l;
    };
    return {
        slider(text, { min, max, step = 1, value, format = x => x }, fn) {
            const l = document.createElement('label'); l.className = 'viz-field';
            const s = document.createElement('span'); s.className = 'viz-field-name'; s.textContent = text;
            const o = document.createElement('output'); s.appendChild(o);
            const i = Object.assign(document.createElement('input'), { type: 'range', min, max, step, value });
            const show = () => { o.textContent = format(+i.value); };
            i.addEventListener('input', () => { show(); fn(+i.value); });
            l.append(s, i); el.appendChild(l); show();
            return { el: l, input: i, get value() { return +i.value; }, set(v) { i.value = v; show(); }, refresh: show };
        },
        choice(text, options, value, fn) {
            const g = document.createElement('div'); g.className = 'viz-choice'; g.setAttribute('role', 'group'); g.setAttribute('aria-label', text);
            const set = v => [...g.children].forEach(b => b.setAttribute('aria-pressed', b.dataset.v === v));
            Object.entries(options).forEach(([v, t]) => {
                const b = document.createElement('button'); b.type = 'button'; b.dataset.v = v; b.textContent = t;
                b.addEventListener('click', () => { set(v); fn(v); }); g.appendChild(b);
            });
            set(value); return { el: wrap(text, g), set };
        },
        toggle(text, value, fn) {
            const l = document.createElement('label'); l.className = 'viz-check';
            const i = Object.assign(document.createElement('input'), { type: 'checkbox', checked: value });
            i.addEventListener('change', () => fn(i.checked)); l.append(i, text); el.appendChild(l);
            return { el: l, input: i };
        },
        readout() {
            const d = document.createElement('dl'); d.className = 'viz-readout'; el.appendChild(d);
            return rows => { d.innerHTML = rows.map(([k, x]) => `<div><dt>${k}</dt><dd>${x}</dd></div>`).join(''); };
        }
    };
}
