// Runs the VMAT optimiser off the main thread. After each iteration it waits until the page has drawn the last one, so neither side can fall behind.
import { EDGE, SAD, buildGrid, depth, project, tmr } from './planner.js';
import { ANGLES, Optimiser, Sampler } from './vmat-optimiser.js';

const cases = {}; let o = null, sampler = null, run = 0, playing = false, waiting = false, timer = 0, pause = 90, objectives = [];
function send(event) {
    const d = o.dose(o.x), dose = Float32Array.from(d, v => v / o.rx), limit = Object.fromEntries(objectives.filter(q => q.volume !== undefined).map(q => [q.key, q.dose]));
    const stats = sampler.read(d).map(({ above, ...s }) => ({ ...s, over: s.key in limit ? above(limit[s.key]) : null }));
    waiting = true; postMessage({ run, event, iteration: o.iteration, phase: o.phase, done: o.done, playing, cost: o.state.cost, terms: o.state.terms, dose, stats, apertures: o.apertures(), intensity: o.intensity() }, [dose.buffer]);
}
function advance() { if (!o || waiting) return; const { event } = o.step(); if (o.done) playing = false; send(event); }
function next() { clearTimeout(timer); if (playing && !waiting) timer = setTimeout(() => { if (playing) advance(); }, pause); }
const play = on => { playing = on && !o?.done; next(); };

/** Dose of each aperture by itself, so the page can add them up in delivery order. */
function parts() {
    const { S, vox } = o.grid, edge = x => { const t = Math.max(0, Math.min(3999.999, x * 100 + 2000)), i = t | 0; return EDGE[i] + (EDGE[i + 1] - EDGE[i]) * (t - i); }, seen = ANGLES.map(deg => vox.map(p => { const [q, t] = project(S, deg, p.x, p.y); return [q, tmr(depth(S, deg, p.x, p.y)) * (SAD / (SAD + t)) ** 2]; }));
    return o.apertures().map((a, k) => Float32Array.from(seen[k % ANGLES.length], ([q, open]) => a.w * open * (edge(q - a.lo) - edge(q - a.hi)) / o.rx));
}
onmessage = ({ data }) => {
    const { type } = data;
    if (type === 'start') { const c = cases[data.site] ??= (g => ({ grid: g, sampler: new Sampler(g) }))(buildGrid(data.site)); sampler = c.sampler; objectives = data.objectives; if (c.o) { o = c.o; o.setObjectives(objectives); o.restart(); } else o = c.o = new Optimiser(c.grid, objectives); run = data.run; playing = data.play; waiting = false; send('start'); }
    else if (type === 'drawn') { if (data.run === run) { waiting = false; next(); } }
    else if (type === 'play') play(data.on);
    else if (type === 'pace') { pause = data.ms; next(); }
    else if (type === 'step') { playing = false; clearTimeout(timer); if (!o.done) { waiting = false; advance(); } }
    else if (type === 'objectives') { objectives = data.objectives; o.setObjectives(objectives); playing = data.play; send('objectives'); }
    else if (type === 'parts') { if (o.apertures()) { const list = parts(); postMessage({ run, parts: list }, list.map(p => p.buffer)); } }
};
