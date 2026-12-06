// 试听：任一侧同刻实际依赖缺实录或换算值有歧义的样点，则两侧静音并标间断。
// 零权重不读邻点：间断判定只看该刻自身来源，不向相邻样点扩散。
export function listening(rebuilt, weights) {
    const left = [], right = [], breaks = [];
    for (let i = 0; i < rebuilt.values.length; i++) {
        const ambiguous = rebuilt.source[i] === 'quantized' || weights[i] === 0;
        if (ambiguous) {
            left.push(0);
            right.push(0);
            breaks.push(i);
        } else {
            // 高路好点（实录）与相容档换算值均可试听；两侧用同一重建曲线对照。
            left.push(rebuilt.values[i]);
            right.push(rebuilt.values[i]);
        }
    }
    return { left, right, breaks, continuous: breaks.length === 0 };
}
