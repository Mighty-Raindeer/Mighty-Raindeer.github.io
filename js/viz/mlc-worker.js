// Simulates and measures picket fence images off the main thread. The analysis is handed the image only.
import { ANGLES, analyse, simulate } from './mlc-model.js';
const shoot = (errors, gantry, noise, seed) => simulate(errors, { gantry, noise, seed: seed * 10 + gantry / 90 });
onmessage = ({ data: { kind, stamp, errors, gantry, noise, seed } }) => {
    if (kind === 'image') { const image = shoot(errors, gantry, noise, seed); postMessage({ kind, stamp, image, result: analyse(image) }, [image.data.buffer]); }
    else postMessage({ kind, stamp, runs: ANGLES.map(a => { const r = analyse(shoot(errors, a, noise, seed)); return { ok: r.ok, bankA: r.bankA, bankB: r.bankB, shift: r.shift, gap: r.gap }; }) });
};
