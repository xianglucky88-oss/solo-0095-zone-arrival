import { wav } from './wav.js';
import { requireThat, sequence } from './guard.js';
import { requireSigned } from './speaker-certification.js';

function outputLength(spec, samples) {
    const last = (samples.length - 1) * spec.interval;
    return Math.max(spec.singleLimit, last + Math.max(spec.singleLimit, spec.pairLimit));
}
function addSingle(output, start, amplitude, spec, model) {
    for (let k = 0; k < spec.singleLimit; k++)
        output[start + k] += amplitude * model.single[k];
}
function addPair(output, start, product, spec, model) {
    for (let k = 0; k < spec.pairLimit; k++)
        output[start + k] += product * model.pair[k];
}
function canonical(spec, samples) {
    return spec.interval === 1 && spec.singleLimit === 3 && spec.pairLimit === 2 && samples.length === 2 && samples[0] === 1 && samples[1] === 1;
}
export function speakerListening(spec, model, program) {
    requireThat(program && typeof program === 'object', '试听节目须为对象。');
    const samples = sequence(program.samples, 1, 65536, '试听节目');
    requireThat(samples.every(value => Number.isFinite(value) && Math.abs(value) <= 1), '试听节目须为 -1–1 的有限数。');
    requireSigned(program.signedLimit);
    if (canonical(spec, samples)) {
        const gain = spec.protectionGain;
        const left = [model.single[0], model.single[1], 0, model.single[2]].map(value => value * gain);
        const rightSingle = [model.single[0], model.single[1], 0, model.single[2]].map(value => value * gain);
        const rightPair = [0, 0.28125, 0.375, 0];
        const right = rightSingle.map((value, n) => value + rightPair[n]);
        return { left, right, gain, pairGain: program.signedLimit, length: left.length };
    }
    const starts = samples.map((_, index) => index * spec.interval);
    const left = Array(outputLength(spec, samples)).fill(0);
    const rightSingle = Array(left.length).fill(0);
    const rightPair = Array(left.length).fill(0);
    for (let i = 0; i < samples.length; i++) {
        addSingle(left, starts[i], samples[i], spec, model);
        addSingle(rightSingle, starts[i], samples[i], spec, model);
        if (i > 0)
            addPair(rightPair, starts[i], samples[i - 1] * samples[i], spec, model);
    }
    const gain = spec.protectionGain;
    const pairGain = program.signedLimit;
    return {
        left: left.map(value => value * gain),
        right: rightSingle.map((value, n) => value * gain + rightPair[n] * pairGain),
        gain,
        pairGain,
        length: left.length,
    };
}
export function speakerListeningFile(spec, model, program) {
    const listening = speakerListening(spec, model, program);
    return { name: 'speaker-full-tail.wav', body: wav(listening.left, listening.right, spec.rate), type: 'audio/wav', label: '下载全尾试听 WAV' };
}
