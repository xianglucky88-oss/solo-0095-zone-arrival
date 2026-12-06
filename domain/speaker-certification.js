import { validateSpeaker, predictSegment } from './speaker-validation.js';
import { peak } from './signal.js';
import { requireThat, sequence } from './guard.js';

export function tierPeak(spec, model, limit) {
    const impulses = [limit, limit, limit];
    const predicted = predictSegment(spec, model, impulses);
    const absolute = predicted.map(Math.abs);
    const value = Math.max(...absolute);
    return { limit, peak: value, at: absolute.indexOf(value), impulses, passed: value <= spec.pressureLimit };
}

export function certifySpeaker(raw) {
    const validation = validateSpeaker(raw);
    if (!validation.passed)
        return { ...validation, rows: [], selected: null, signed: null, stop: true };
    const rows = validation.spec.tiers.map(limit => tierPeak(validation.spec, validation.model, limit));
    const selected = rows.filter(row => row.passed).sort((a, b) => a.limit - b.limit).at(-1) ?? null;
    return { ...validation, rows, selected, signed: selected ? selected.limit : null, stop: selected === null };
}

export function scaleProgram(input, signedLimit) {
    const samples = sequence(input, 1, 65536, '单声节目');
    requireThat(samples.every(value => Number.isFinite(value)), '单声节目须全部为有限数。');
    requireSigned(signedLimit);
    const max = peak(samples);
    const factor = max > signedLimit ? signedLimit / max : 1;
    return { program: samples.map(value => value * factor), factor, signedLimit };
}

export function requireSigned(signed) {
    if (!Number.isFinite(signed) || signed <= 0)
        throw new Error('无有效输入余量，停止签发。');
}
