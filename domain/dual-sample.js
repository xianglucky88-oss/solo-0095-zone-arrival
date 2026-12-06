import { splatProbe } from './fractional.js';

// 与原单次校准同一探针、同采样率。
export const DUAL_PROBE = [0, 0.4, -0.7, 0.8, -0.55, 0.2, 0.09, -0.14, 0.07, 0.18, -0.11, 0];
export const DUAL_RATE = 16000;
const LENGTH = 64;

function takePcm(arrival, { spikeAt2 = false, gain = 0.9, spikeAmp = 0.6, length = LENGTH } = {}) {
    const pcm = new Array(length).fill(0);
    splatProbe(pcm, arrival, DUAL_PROBE, gain);
    if (spikeAt2)
        pcm[2] += spikeAmp; // 甲首录第 2 样点的孤立峰：原始波形保留，但不构成合格相关峰证据
    return pcm.map(v => Number(v.toFixed(6)));
}

// 验收主素材：甲乙共用一条物理总线（共线），丙在独立总线。
// 两次发射零点为第 0、8 样点；证据峰为“换到传播样点后”的合格正峰读数。
export function dualSample() {
    return {
        version: 2,
        rate: DUAL_RATE,
        window: [0, 48],
        correlation: 0.68,
        minAmplitude: 0.12,
        maxDelay: 4,
        probe: DUAL_PROBE,
        buses: [
            {
                id: 'shared', name: '甲乙共线总线', gears: [1, 3],
                seats: [
                    {
                        id: 'jia', name: '甲', tolerance: 0.25,
                        takes: [
                            { label: '甲·首录', zero: 0, peak: 4.25, polarity: 1, tolerance: 0.25, pcm: takePcm(4.25, { spikeAt2: true }) },
                            { label: '甲·次录', zero: 8, peak: 12.25, polarity: 1, tolerance: 0.25, pcm: takePcm(12.25) },
                        ],
                    },
                    {
                        id: 'yi', name: '乙', tolerance: 0.25,
                        takes: [
                            { label: '乙·首录', zero: 0, peak: 5.25, polarity: 1, tolerance: 0.25, pcm: takePcm(5.25) },
                            { label: '乙·次录', zero: 8, peak: 13.25, polarity: 1, tolerance: 0.25, pcm: takePcm(13.25) },
                        ],
                    },
                ],
            },
            {
                id: 'solo', name: '丙独立总线', gears: [0],
                seats: [
                    {
                        id: 'bing', name: '丙', tolerance: 0,
                        takes: [
                            { label: '丙·首录', zero: 0, peak: 6.5, polarity: 1, tolerance: 0, pcm: takePcm(6.5, { gain: 0.9 }) },
                            { label: '丙·次录', zero: 8, peak: 14.5, polarity: 1, tolerance: 0, pcm: takePcm(14.5, { gain: 0.9 }) },
                        ],
                    },
                ],
            },
        ],
    };
}

// 深拷贝素材（素材均为 JSON 可序列化数据）。
export function cloneDocument(doc) {
    return JSON.parse(JSON.stringify(doc));
}

// 电平保护变体：甲两录同位不同幅，仅首录越过试听峰值上限。
export function levelVariant() {
    const doc = cloneDocument(dualSample());
    const shape = takePcm(4.25, { spikeAt2: true, gain: 1, spikeAmp: 0.6 });
    const strong = 1.8, weak = 0.5;
    const jia = doc.buses[0].seats[0];
    jia.takes[0].pcm = shape.map(v => Number((v * strong).toFixed(6)));
    jia.takes[1].pcm = shape.map(v => Number((v * weak).toFixed(6)));
    return doc;
}

// 取消甲的共同支持：甲两次传播峰容差区间不再相交，仅甲退出。
export function cancelJiaSupport() {
    const doc = cloneDocument(dualSample());
    const jia = doc.buses[0].seats[0];
    jia.takes[1].peak = 13.25; // zero=8 → 传播峰 5.25，支持 [5,5.5]，与首录 [4,4.5] 无交集
    return doc;
}

// 极性冲突变体：甲两次合格峰异号。
export function polarityConflictVariant() {
    const doc = cloneDocument(dualSample());
    doc.buses[0].seats[0].takes[1].polarity = -1;
    return doc;
}

// 全部席失去共同支持：无可测席，全套停发但保留证据。
export function allUnsupported() {
    const doc = cloneDocument(dualSample());
    for (const bus of doc.buses)
        for (const seat of bus.seats)
            seat.takes[1].peak = seat.takes[0].peak + 10;
    return doc;
}
