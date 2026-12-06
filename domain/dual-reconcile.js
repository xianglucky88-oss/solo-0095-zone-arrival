import { requireThat } from './guard.js';

// 样点质量：高路好点原样留存；坏点为削顶（达绝对过载门槛）或掉样（工单掉样位）。
export function classifyHigh(spec) {
    const good = new Array(spec.high.length).fill(false);
    const bad = new Array(spec.high.length).fill(false);
    const reason = new Array(spec.high.length).fill(null);
    for (let i = 0; i < spec.high.length; i++) {
        const dropped = spec.highDrops.has(i);
        const clipped = Math.abs(spec.high[i]) >= spec.highThreshold;
        if (dropped || clipped) {
            bad[i] = true;
            reason[i] = dropped ? 'drop' : 'clip';
        } else {
            good[i] = true;
        }
    }
    return { good, bad, reason };
}

// 低路可靠区：未掉样且未达该档绝对过载门槛的样点。
export function reliableLane(spec, lane) {
    const reliable = new Array(lane.pcm.length).fill(false);
    for (let j = 0; j < lane.pcm.length; j++)
        reliable[j] = !lane.drops.has(j) && Math.abs(lane.pcm[j]) < lane.threshold;
    return reliable;
}

// 以高路零点和长度为准，把低路整样点对位到高路同刻样点。
// 对位段为高路 [0, lane.length)；高路 i 对应低路 i + lane.offset。
export function laneAt(lane, highIndex) {
    const j = highIndex + lane.offset;
    return j >= 0 && j < lane.pcm.length ? j : null;
}

// 一个档位在共同可靠区的比对点：高路好点且低路同刻可靠。
export function comparisonPoints(spec, lane, marks) {
    const points = [];
    for (let i = 0; i < lane.length && i < spec.high.length; i++) {
        if (!marks.good[i])
            continue;
        const j = laneAt(lane, i);
        if (j === null)
            continue;
        points.push({ highIndex: i, laneIndex: j, high: spec.high[i], low: lane.pcm[j] });
    }
    return points;
}

// 一套全段相容的换算：用共同可靠区比对点最小二乘拟合 low -> high 的单一线性换算，
// 并逐点检查误差容限与高路峰谷差。返回 null 表示该档不相容。
export function fitConversion(points) {
    const n = points.length;
    let sl = 0, sh = 0, sll = 0, slh = 0;
    for (const p of points) {
        sl += p.low;
        sh += p.high;
        sll += p.low * p.low;
        slh += p.low * p.high;
    }
    const denom = n * sll - sl * sl;
    if (!(denom > 1e-12))
        return null;
    const scale = (n * slh - sl * sh) / denom;
    const bias = (sh - scale * sl) / n;
    return { scale, bias, convert: low => scale * low + bias };
}

export function checkLane(spec, lane, marks) {
    const reliable = reliableLane(spec, lane);
    const points = comparisonPoints(spec, lane, marks).filter(p => reliable[p.laneIndex]);
    const highs = points.map(p => p.high);
    const spread = highs.length ? Math.max(...highs) - Math.min(...highs) : 0;
    const fit = points.length ? fitConversion(points) : null;
    let maxError = 0;
    if (fit)
        for (const p of points)
            maxError = Math.max(maxError, Math.abs(fit.convert(p.low) - p.high));
    const compatible = !!fit
        && points.length >= spec.minPoints
        && spread >= spec.peakValley
        && maxError <= spec.tolerance;
    return {
        lane,
        reliable,
        points,
        spread,
        maxError,
        fit: compatible ? fit : null,
        compatible,
        reasons: compatible ? [] : [
            ...(points.length < spec.minPoints ? [`比对点不足 ${points.length}/${spec.minPoints}`] : []),
            ...(spread < spec.peakValley ? [`高路峰谷差不足 ${spread}`] : []),
            ...(maxError > spec.tolerance ? [`逐点误差超限 ${maxError}`] : []),
            ...(!fit ? ['换算无法拟合'] : []),
        ],
    };
}

// 高路坏点能否被某相容档可靠低路覆盖（同刻低路存在且可靠）。
export function coveredBy(checks, lane, highIndex) {
    const j = laneAt(lane, highIndex);
    return j !== null && checks.reliable[j];
}

export function assertPositiveGain(spec) {
    for (const lane of spec.lanes)
        requireThat(lane.gain > 0, '低路增益档须为正增益。');
}
