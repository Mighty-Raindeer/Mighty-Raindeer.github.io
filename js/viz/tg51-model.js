// TG-51 reference dosimetry, without any page code, so that it can be tested by itself.
// Photons: Almond et al., Med Phys 1999;26:1847 and the addendum, McEwen et al., Med Phys 2014;41:041501. Electrons: TG-51 only.

/** kQ = A + B x + C x^2 with x = %dd(10)x, for 63 to 86 (addendum Table I; B is in 1e-3 and C in 1e-5). kEcal and cavity radius (cm) from TG-51 Table III, where listed. */
export const CHAMBERS = {
    'PR-06C/G': { name: 'Capintec PR-06C/G', A: 0.9519, B: 2.432, C: -2.704, kEcal: 0.900, rCav: 0.320 },
    'A19': { name: 'Exradin A19', A: 0.9934, B: 1.384, C: -2.125 },
    'A12': { name: 'Exradin A12', A: 1.0146, B: 0.777, C: -1.666, kEcal: 0.906, rCav: 0.305 },
    'A12S': { name: 'Exradin A12S', A: 0.9692, B: 1.974, C: -2.448 },
    'A18': { name: 'Exradin A18', A: 0.9944, B: 1.286, C: -1.980 },
    'A1': { name: 'Exradin A1', A: 1.0029, B: 1.023, C: -1.803 },
    'A1SL': { name: 'Exradin A1SL', A: 0.9896, B: 1.410, C: -2.049 },
    'NE2561': { name: 'NE 2561', A: 0.9722, B: 1.977, C: -2.463 },
    'NE2571': { name: 'NE 2571', A: 0.9882, B: 1.486, C: -2.140, kEcal: 0.903, rCav: 0.315 },
    'PTW30010': { name: 'PTW 30010', A: 1.0093, B: 0.926, C: -1.771 },
    'PTW30011': { name: 'PTW 30011', A: 0.9676, B: 2.061, C: -2.528 },
    'PTW30012': { name: 'PTW 30012', A: 0.9537, B: 2.440, C: -2.750 },
    'PTW30013': { name: 'PTW 30013', A: 0.9652, B: 2.141, C: -2.623 },
    'PTW31013': { name: 'PTW 31013', A: 0.9725, B: 1.957, C: -2.498 },
    'FC65-G': { name: 'IBA FC65-G', A: 0.9708, B: 1.972, C: -2.480 },
    'FC65-P': { name: 'IBA FC65-P', A: 0.9828, B: 1.664, C: -2.296 },
    'FC23-C': { name: 'IBA FC23-C', A: 0.9820, B: 1.579, C: -2.166 },
    'CC25': { name: 'IBA CC25', A: 0.9551, B: 2.353, C: -2.687 },
    'CC13': { name: 'IBA CC13', A: 0.9515, B: 2.455, C: -2.768 },
    'CC08': { name: 'IBA CC08', A: 0.9430, B: 2.637, C: -2.884 },
};

/** Photon beam quality factor. Below 63 it runs in a straight line to 1.000 at 58 (Co-60), as the addendum says. Null outside 58 to 86. */
export function kQ(chamber, x) {
    const c = CHAMBERS[chamber], fit = v => c.A + c.B * 1e-3 * v + c.C * 1e-5 * v * v;
    if (!c || !(x >= 58 && x <= 86)) return null;
    return x >= 63 ? fit(x) : 1 + (x - 58) / 5 * (fit(63) - 1);
}
export const pTP = (celsius, kPa) => (273.2 + celsius) / 295.2 * 101.33 / kPa;
/** Two-voltage recombination correction for pulsed beams, TG-51 Eq. 12. */
export const pIon = (high, low, ratio) => (1 - ratio) / (high / low - ratio);
/** Polarity correction, Eq. 9, with both readings as sizes and `used` the reading at the polarity used for the measurement. */
export const pPol = (plus, minus, used) => (Math.abs(plus) + Math.abs(minus)) / (2 * Math.abs(used));
/** Electrons: reference depth (cm), Eq. 18, and k'R50 for Farmer-like chambers, Eq. 19, valid for R50 from 2 to 9 cm. */
export const dRef = r50 => 0.6 * r50 - 0.1;
export const kR50 = r50 => r50 >= 2 && r50 <= 9 ? 0.9905 + 0.0710 * Math.exp(-r50 / 3.67) : null;
