import { peak } from './signal.js';
function at(pcm, time) {
    const index = Math.floor(time), w = time - index;
    return (pcm[index] ?? 0) * (1 - w) + (pcm[index + 1] ?? 0) * w;
}
export function mixes(measured, plan) {
    const active = plan.rows.flatMap((row, i) => row.delay === null ? [] : [{ row, pcm: measured[i].pcm }]);
    if (!active.length)
        return { before: [], after: [], gain: 1, channels: 0 };
    const length = Math.max(...active.map(x => Math.ceil(x.pcm.length + x.row.delay)));
    const before = [], after = [];
    for (let i = 0; i < length; i++) {
        before.push(active.reduce((sum, x) => sum + (x.pcm[i] ?? 0), 0) / active.length);
        after.push(active.reduce((sum, x) => sum + at(x.pcm, i - x.row.delay) * (x.row.invert ? -1 : 1), 0) / active.length);
    }
    const max = Math.max(peak(before), peak(after)), gain = max > .98 ? .98 / max : 1;
    return { before: before.map(x => x * gain), after: after.map(x => x * gain), gain, channels: active.length };
}
