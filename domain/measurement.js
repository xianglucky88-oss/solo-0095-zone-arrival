import { correlate } from './correlation.js';
import { localMaxima } from './peaks.js';
import { estimate } from './interpolation.js';
export function measure(spec, zone) {
    const trace = correlate(zone.pcm, spec.probe, spec.start, spec.end);
    const peaks = localMaxima(trace, spec.threshold, spec.floor);
    const first = peaks[0];
    const reading = first ? { sample: estimate(trace, first.index), coarse: first.point.lag, polarity: Math.sign(first.point.gain), score: Math.abs(first.point.score), gain: first.point.gain } : null;
    return { ...zone, trace, peaks: peaks.map(p => p.point), reading };
}
