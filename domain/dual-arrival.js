import { localMaxima } from './peaks.js';
import { correlate } from './correlation.js';
import { estimate } from './interpolation.js';
import { laneAt } from './dual-reconcile.js';

// 重建高路曲线：
// - 好点原样留存；
// - 坏点若被任一相容档的可靠低路覆盖，用该档全段相容换算补值（取覆盖档中位，保证确定性）；
// - 其余坏点取工单允许量化幅值；同点跨窗取值一致（按样点索引确定性选取）。
// 每个样点记录来源，供试听判间断与“零权重不读邻点”。
export function reconstruct(spec, marks, laneChecks) {
    const compatible = laneChecks.filter(c => c.compatible);
    const values = spec.high.slice();
    const source = spec.high.map((_, i) => (marks.good[i] ? 'high' : null));
    const gaps = [];

    for (let i = 0; i < spec.high.length; i++) {
        if (marks.good[i])
            continue;
        const candidates = [];
        for (const check of compatible) {
            const j = laneAt(check.lane, i);
            if (j !== null && check.reliable[j])
                candidates.push({ name: check.lane.name, value: check.fit.convert(check.lane.pcm[j]) });
        }
        if (candidates.length) {
            candidates.sort((a, b) => a.value - b.value);
            values[i] = candidates[Math.floor(candidates.length / 2)].value;
            source[i] = 'converted';
            continue;
        }
        // 无相容档或未被可靠低路覆盖：取工单所给非空有限量化幅值，同点跨窗一致。
        const allowed = [...spec.allowed].sort((a, b) => a - b);
        values[i] = allowed[i % allowed.length];
        source[i] = 'quantized';
        gaps.push(i);
    }
    return { values, source, gaps, hasCompatible: compatible.length > 0 };
}

// 无相容档只认高路好点：把非好点置零权重（不参与相关取峰，且不读邻点）。
export function zeroWeights(spec, marks) {
    return marks.good.map(g => (g ? 1 : 0));
}

// 沿用原相关和取峰：在搜索窗内对（可能带零权重的）高路曲线跑相关、局部极大与亚样点细化。
export function arrival(spec, probe, rebuilt, weights, window) {
    const [from, to] = window;
    const trace = weightedCorrelate(rebuilt, weights, probe, from, to);
    const peaks = localMaxima(trace, spec.correlation, spec.floor);
    if (!peaks.length)
        return { trace, peaks: [], reading: null, status: 'unmeasured' };
    const first = peaks[0];
    const reading = {
        sample: estimate(trace, first.index),
        coarse: first.point.lag,
        polarity: Math.sign(first.point.gain),
        score: Math.abs(first.point.score),
        gain: first.point.gain,
    };
    return { trace, peaks: peaks.map(p => p.point), reading, status: 'measured' };
}

// 零权重样点不读邻点：相关窗内含零权重样点时，该 lag 轨迹点不计分。
function weightedCorrelate(values, weights, probe, from, to) {
    const points = [];
    let probeEnergy = 0;
    const centeredProbe = center(probe);
    for (const v of centeredProbe)
        probeEnergy += v * v;
    for (let lag = from; lag <= to; lag++) {
        let usable = true;
        const window = [];
        for (let k = 0; k < probe.length; k++) {
            const idx = lag + k;
            if (idx >= values.length || weights[idx] === 0) {
                usable = false;
                break;
            }
            window.push(values[idx]);
        }
        if (!usable) {
            points.push({ lag, score: 0, gain: 0 });
            continue;
        }
        const cw = center(window);
        let inner = 0, available = 0;
        for (let k = 0; k < probe.length; k++) {
            inner += cw[k] * centeredProbe[k];
            available += cw[k] * cw[k];
        }
        points.push({
            lag,
            score: available > 1e-12 ? Math.max(-1, Math.min(1, inner / Math.sqrt(available * probeEnergy))) : 0,
            gain: inner / probeEnergy,
        });
    }
    return points;
}

const center = samples => {
    const offset = samples.reduce((s, v) => s + v, 0) / samples.length;
    return samples.map(v => v - offset);
};
