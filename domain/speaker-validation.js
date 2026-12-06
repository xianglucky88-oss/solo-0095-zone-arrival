import { finite, integer, requireThat, sequence } from './guard.js';
import { peak } from './signal.js';

const impulse = (values, label) => sequence(values, 1, 128, label).map(value => {
    requireThat(Number.isFinite(value) && Math.abs(value) <= 1, `${label}须为 -1–1 范围内的有限数。`);
    return value;
});
const pressure = (values, min, max, label) => sequence(values, min, max, label).map(value => {
    requireThat(Number.isFinite(value) && Math.abs(value) <= 2, `${label}须为 -2–2 范围内的有限数。`);
    return value;
});

export function speakerInput(raw) {
    requireThat(raw && typeof raw === 'object', '验箱工单须为对象。');
    const kind = raw.kind ?? raw.type;
    requireThat(kind === 'speaker-validation', '仅接受 kind="speaker-validation" 的验箱工单。');
    requireThat(raw.version === 1, '验箱工单仅接受 version=1。');
    const rate = integer(raw.rate, 8000, 96000, '采样率');
    const interval = integer(raw.interval, 1, 32, '发声间隔');
    const singleLimit = integer(raw.singleLength, 1, 128, '单次作用长度上限');
    const pairLimit = integer(raw.pairLength, 1, 128, '成对作用长度上限');
    const first = impulse(raw.segments?.[0]?.impulses, '首段输入');
    const second = impulse(raw.segments?.[1]?.impulses, '第二段输入');
    const third = impulse(raw.segments?.[2]?.impulses, '第三段输入');
    requireThat(first.length === 1 && first[0] !== 0, '首段须在零点包含一个已知非零脉冲。');
    requireThat(second.length === 2, '第二段须含两个发声位置。');
    requireThat(third.length === 2, '第三段须含两个发声位置。');
    requireThat(second[0] !== 0 && second[1] !== 0, '第二段须含两个非零脉冲。');
    requireThat(third[0] !== 0 && third[1] !== 0, '第三段须含两个非零脉冲。');
    requireThat(third[0] * third[1] < 0, '第三段后一对脉冲的第二脉冲须异号。');
    const length = Math.max(singleLimit, interval + Math.max(singleLimit, pairLimit));
    const observed = [0, 1, 2].map(i => pressure(raw.segments?.[i]?.pressure, length, 256, '有符号声压').slice(0, length));
    const tiers = sequence(raw.tiers, 1, 32, '输入档').map(value => finite(value, 0, 1, '输入档')).filter(value => value > 0);
    const pressureLimit = finite(raw.pressureLimit, 0, 1, '声压限');
    const tolerance = raw.tolerance ?? 0;
    finite(tolerance, 0, 1, '容差');
    const protectionGain = raw.protectionGain ?? 1.5;
    requireThat(Number.isFinite(protectionGain) && protectionGain > 0 && protectionGain <= 16, '保护增益须为大于 0 且不超过 16 的有限数。');
    return { kind, version: 1, rate, interval, singleLimit, pairLimit, length, impulses: [first, second, third], observed, tiers, pressureLimit, tolerance, protectionGain };
}

export function fitSpeakerModel(spec) {
    const [first, second] = spec.impulses;
    const single = spec.observed[0].map(value => value / first[0]).slice(0, spec.singleLimit);
    const pairProduct = second[0] * second[1];
    const pair = spec.observed[1].map((value, n) => {
        const linear = second[0] * single[n] + (n >= spec.interval ? second[1] * single[n - spec.interval] : 0);
        return n >= spec.interval && n < spec.interval + spec.pairLimit ? (value - linear) / pairProduct : 0;
    }).slice(spec.interval, spec.interval + spec.pairLimit);
    requireThat([...single, ...pair].every(Number.isFinite), '响应数据不足，无法确定同形响应。');
    return { single, pair };
}

export function predictSegment(spec, model, impulses) {
    const output = Array(spec.length).fill(0);
    const starts = impulses.map((_, index) => index * spec.interval);
    for (const [index, amplitude] of impulses.entries()) {
        if (amplitude === 0)
            continue;
        const start = starts[index];
        for (let k = 0; k < spec.singleLimit && start + k < output.length; k++)
            output[start + k] += amplitude * model.single[k];
    }
    for (let index = 1; index < impulses.length; index++) {
        const product = impulses[index - 1] * impulses[index];
        if (product === 0)
            continue;
        const start = starts[index];
        for (let k = 0; k < spec.pairLimit && start + k < output.length; k++)
            output[start + k] += product * model.pair[k];
    }
    return output;
}

export function validateSpeaker(raw) {
    const spec = speakerInput(raw);
    const model = fitSpeakerModel(spec);
    const checks = spec.impulses.map((impulses, segment) => {
        const predicted = predictSegment(spec, model, impulses);
        const observedOverload = spec.observed[segment].some(value => Math.abs(value) > 1);
        const predictedOverload = predicted.some(value => Math.abs(value) > 1);
        let mismatch = predicted.findIndex(value => !Number.isFinite(value));
        if (mismatch < 0)
            for (let n = 0; n < predicted.length; n++) {
                if (Math.abs(predicted[n] - spec.observed[segment][n]) > spec.tolerance) {
                    mismatch = n;
                    break;
                }
            }
        const reasons = [];
        if (observedOverload || predictedOverload)
            reasons.push('过载');
        if (mismatch >= 0)
            reasons.push(`第 ${mismatch} 样点超容差`);
        return { segment, predicted, observed: spec.observed[segment], passed: reasons.length === 0, reasons };
    });
    return { spec, model, checks, passed: checks.every(check => check.passed), modelPeak: peak([...model.single, ...model.pair]) };
}
