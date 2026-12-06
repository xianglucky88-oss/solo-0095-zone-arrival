// 分数采样线性插值，与原校准试听的 at() 同一约定；越界按补零处理。
export function atSample(pcm, time) {
    const index = Math.floor(time);
    const weight = time - index;
    return (pcm[index] ?? 0) * (1 - weight) + (pcm[index + 1] ?? 0) * weight;
}

// 把信号按分数位置写入缓冲（线性 splat），用于构造分数延迟的试声素材。
export function splatProbe(buffer, start, probe, gain = 1) {
    for (let k = 0; k < probe.length; k++) {
        const position = start + k;
        const i0 = Math.floor(position);
        const w = position - i0;
        buffer[i0] = (buffer[i0] ?? 0) + probe[k] * gain * (1 - w);
        buffer[i0 + 1] = (buffer[i0 + 1] ?? 0) + probe[k] * gain * w;
    }
    return buffer;
}
