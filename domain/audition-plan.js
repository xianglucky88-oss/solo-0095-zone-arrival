import { mixLength, renderLine } from './align.js';

// 半开窗 [start, end) 的均方根幅度。
export function windowRms(pcm, window) {
    let sum = 0, count = 0;
    for (let i = window.start; i < window.end; i++) {
        const value = pcm[i] ?? 0;
        sum += value * value;
        count++;
    }
    return Math.sqrt(sum / count);
}

// 参考箱（输入次序第 0 只）保持原极性，其余只能整箱翻相。
function enumerateSigns(count) {
    const variable = count - 1, total = 2 ** variable, rows = [];
    for (let mask = 0; mask < total; mask++) {
        const signs = [1];
        for (let k = 0; k < variable; k++)
            signs.push(mask & (1 << k) ? -1 : 1);
        rows.push(signs);
    }
    return rows;
}

// 先少翻箱，再最大化最差窗口与其下限的比值，最后按输入次序优先保留原接线。
function rank(a, b) {
    if (a.feasible !== b.feasible)
        return a.feasible ? -1 : 1;
    if (a.flips !== b.flips)
        return a.flips - b.flips;
    if (a.worstRatio !== b.worstRatio)
        return b.worstRatio - a.worstRatio;
    for (let i = 0; i < a.signs.length; i++) {
        if (a.signs[i] !== b.signs[i])
            return b.signs[i] - a.signs[i]; // +1（原接线）排在 -1 前
    }
    return 0;
}

export function planAudition(spec) {
    const length = mixLength(spec.cabinets);
    const candidates = enumerateSigns(spec.cabinets.length).map(signs => {
        const pcm = renderLine(spec.cabinets, signs, length);
        const flips = signs.slice(1).filter(sign => sign === -1).length;
        const windowRows = spec.windows.map(window => {
            const rms = windowRms(pcm, window);
            return { name: window.name, start: window.start, end: window.end, floor: window.floor, rms, ratio: rms / window.floor };
        });
        const worstRatio = Math.min(...windowRows.map(row => row.ratio));
        return { signs, flips, pcm, length, windows: windowRows, worstRatio, feasible: windowRows.every(row => row.rms >= row.floor) };
    });
    candidates.sort(rank);
    const feasible = candidates.filter(candidate => candidate.feasible);
    const best = feasible[0] ?? null;
    const original = candidates.find(candidate => candidate.signs.every(sign => sign === 1));
    // 无解只听原接线：试拨表仍给出预测原接线，改线试听置空。
    const selected = best ?? original;
    return {
        length,
        candidates,
        original,
        selected,
        feasible: feasible.length > 0,
        options: candidates.map(candidate => ({ signs: candidate.signs, flips: candidate.flips, worstRatio: candidate.worstRatio, feasible: candidate.feasible })),
    };
}
