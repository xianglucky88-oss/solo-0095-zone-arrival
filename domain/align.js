import { peak } from './signal.js';

// 分数延时取样照旧：线性插值，越界按补零处理。
export function sampleAt(pcm, time) {
    if (time < 0)
        return 0;
    const index = Math.floor(time), weight = time - index;
    return (pcm[index] ?? 0) * (1 - weight) + (pcm[index + 1] ?? 0) * weight;
}

// 尾长照旧：最长一路的 ceil(录音长度 + 延时)，其余补零。
export function lineLength(pcm, delay) {
    return Math.ceil(pcm.length + delay);
}

export function mixLength(cabinets) {
    return Math.max(...cabinets.map(cabinet => lineLength(cabinet.pcm, cabinet.delay)));
}

// 各箱等权平均的全开混音；signs 为每只箱的整箱极性（+1 / -1）。
export function renderLine(cabinets, signs, length) {
    const out = new Array(length).fill(0);
    for (let i = 0; i < length; i++) {
        let sum = 0;
        for (let k = 0; k < cabinets.length; k++)
            sum += sampleAt(cabinets[k].pcm, i - cabinets[k].delay) * signs[k];
        out[i] = sum / cabinets.length;
    }
    return out;
}

// 防过载保护增益，两条声轨共用同一增益。
export function protectionGain(left, right, ceiling = .98) {
    const max = Math.max(peak(left), peak(right));
    return max > ceiling ? ceiling / max : 1;
}

export function applyGain(pcm, gain) {
    return pcm.map(value => value * gain);
}
