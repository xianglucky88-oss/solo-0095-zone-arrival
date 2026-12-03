import { center, dot, energy } from './signal.js';
export function correlate(signal, probe, from, to) {
    const probeEnergy = energy(probe), points = [];
    for (let lag = from; lag <= to; lag++) {
        const window = center(signal.slice(lag, lag + probe.length)), inner = dot(window, probe), available = energy(window);
        points.push({ lag, score: available > 1e-12 ? Math.max(-1, Math.min(1, inner / Math.sqrt(available * probeEnergy))) : 0, gain: inner / probeEnergy });
    }
    return points;
}
