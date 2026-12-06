import { requireThat, integer, finite, sequence } from './guard.js';

// 工单：高增益试声可能削顶或掉样，到声台以同次低增益录音补证首达。
// 以同采样率高路的零点和长度为准；工单给低路有限整样点对位、正增益档、
// 两路绝对过载门槛、掉样位、允许量化幅值与比对容限。
export function order(raw) {
    requireThat(raw && typeof raw === 'object', '工单须为对象。');
    const rate = integer(raw.rate, 8000, 96000, '采样率');
    const high = finiteSequence(raw.high, 16, 65536, '高路录音');

    // 低路：每个正增益档一条同次录音。
    const lanes = sequence(raw.lanes, 1, 4, '低路档位').map((lane, li) => {
        requireThat(lane && typeof lane === 'object', `低路档 ${li} 须为对象。`);
        const gain = finite(lane.gain, 1e-6, 1e6, `低路档 ${li} 增益`);
        const pcm = finiteSequence(lane.pcm, 16, 65536, `低路档 ${li} 录音`);
        // 有限整样点对位：offset 为高路零点对应到低路的整样点，length 为对位段长度（样点）。
        const offset = integer(lane.offset, -65535, 65535, `低路档 ${li} 对位偏移`);
        const length = integer(lane.length, 2, high.length, `低路档 ${li} 对位长度`);
        const threshold = finite(lane.threshold, 1e-6, 1e6, `低路档 ${li} 绝对过载门槛`);
        const drops = integerSet(lane.drops, `低路档 ${li} 掉样位`);
        return { name: typeof lane.name === 'string' && lane.name.trim() ? lane.name : `低路${li + 1}`, gain, pcm, offset, length, threshold, drops };
    });

    return {
        rate,
        high,
        highThreshold: finite(raw.highThreshold, 1e-6, 1e6, '高路绝对过载门槛'),
        highDrops: integerSet(raw.highDrops, '高路掉样位'),
        lanes,
        // 相容判定参数：共同可靠区最少比对点、高路峰谷差、换算逐点误差容限。
        minPoints: integer(raw.minPoints, 2, 4096, '最少比对点'),
        peakValley: finite(raw.peakValley, 1e-9, 1e6, '高路峰谷差'),
        tolerance: finite(raw.tolerance, 0, 1e6, '换算误差容限'),
        // 未被可靠低路覆盖的坏点，可取工单所给非空有限量化幅值集合。
        allowed: finiteSet(raw.allowedAmplitudes, '允许量化幅值'),
        // 取峰沿用原相关与峰判据。
        correlation: finite(raw.correlation, .1, 1, '相关门槛'),
        floor: finite(raw.minAmplitude, .01, 1, '直达增益门槛'),
    };
}

function finiteSequence(value, min, max, label) {
    return sequence(value, min, max, label).map((v, i) => finite(v, -1e6, 1e6, `${label}[${i}]`));
}

function integerSet(value, label) {
    if (value === undefined || value === null)
        return new Set();
    const list = sequence(value, 0, 65536, label);
    const out = new Set();
    for (const v of list) {
        requireThat(Number.isInteger(v) && v >= 0 && v <= 65535, `${label}须为非负整样点。`);
        out.add(v);
    }
    return out;
}

function finiteSet(value, label) {
    const list = sequence(value, 1, 4096, label);
    const out = new Set();
    for (const v of list) {
        requireThat(Number.isFinite(v) && v !== 0, `${label}须为非空有限值。`);
        out.add(v);
    }
    return out;
}
