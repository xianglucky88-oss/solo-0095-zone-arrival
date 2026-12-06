// 双试声试听渲染。
// 同一席的两次试听共用发射轴：左声道为原录（保留发射前与补偿尾部，不截断），
// 右声道加该总线实拨整数档延时并按实测极性校正；补零与分数采样沿用原约定。
// 同一席四路（两次试次 × 左右）共用一个防过载增益，切换试次不改变增益与声级比。

import { peak } from './signal.js';
import { atSample } from './fractional.js';
import { wav } from './wav.js';

export const AUDITION_CEILING = 0.98;

// 四路（或任意多轨）共用保护增益：只有超过上限才整体压到上限，否则增益 1。
export function protectGain(stems, ceiling = AUDITION_CEILING) {
    const peaks = stems.map(stem => peak(stem));
    const maxPeak = Math.max(0, ...peaks);
    const gain = maxPeak > ceiling ? ceiling / maxPeak : 1;
    return { gain, maxPeak, peaks };
}

// 单条试声的左右声道（原始录音轴）。长度按 pcm.length + gear 对齐，尾部补零。
export function renderTakeChannels(pcm, { gear = 0, polarity = 1 } = {}) {
    const delay = Math.max(0, Number(gear) || 0);
    const correction = polarity < 0 ? -1 : 1; // 实测反相则右声道校正回正相
    const length = pcm.length + delay;
    const left = new Array(length);
    const right = new Array(length);
    for (let i = 0; i < length; i++) {
        left[i] = pcm[i] ?? 0;
        right[i] = correction * atSample(pcm, i - delay);
    }
    return { left, right, length, delay, correction };
}

// 发射轴映射：发射后时间 t 对应原录音样点 zero + t。
export function axisIndex(take, emissionTime) {
    return take.zero + emissionTime;
}

export function axisSample(pcm, take, emissionTime) {
    const index = axisIndex(take, emissionTime);
    const i = Math.floor(index);
    if (index !== i)
        return atSample(pcm, index);
    return pcm[i] ?? 0;
}

// 把一条录音折到共用发射轴上（x 为发射后样点），供同轴波形/切换对齐使用。
export function emissionAxis(pcm, zero) {
    const tMin = -zero;
    const values = pcm.map((value, i) => ({ t: i - zero, value }));
    return { tMin, tMax: pcm.length - 1 - zero, values };
}

// 为一席构建两次试次的试听包：四路共用增益、各自立体声 PCM 与 WAV。
export function buildSeatAudition(seatRow, seatDoc, plan, rate) {
    const gear = plan.assignment?.[seatRow.busId] ?? seatRow.gear ?? 0;
    const polarity = seatRow.polarity || 1;
    const takes = (seatDoc?.takes ?? []).map((take, index) => {
        const pcm = take.pcm ?? [];
        const channels = renderTakeChannels(pcm, { gear, polarity });
        return {
            index,
            label: take.label ?? `试次 ${index + 1}`,
            zero: take.zero ?? 0,
            tolerance: take.tolerance ?? seatDoc?.tolerance ?? 0,
            pcm,
            gear,
            polarity,
            ...channels,
        };
    });
    if (!takes.length)
        return null;

    // 四路 = 两次试次的左原录与右校准，共用一个防过载增益。
    const stems = takes.flatMap(t => [t.left, t.right]);
    const protection = protectGain(stems);
    for (const take of takes) {
        take.gain = protection.gain;
        take.leftScaled = take.left.map(v => v * protection.gain);
        take.rightScaled = take.right.map(v => v * protection.gain);
        take.leftPeak = peak(take.leftScaled);
        take.rightPeak = peak(take.rightScaled);
        take.rawLeftPeak = peak(take.left);
        take.rawRightPeak = peak(take.right);
        take.wav = wav(take.leftScaled, take.rightScaled, rate);
    }

    // 强弱比例：以首录左声道原始峰值为基准，两条试次左声道峰值比在共同增益后不变。
    const ratios = takes.map(t => t.rawLeftPeak > 1e-12 ? t.rawLeftPeak / takes[0].rawLeftPeak : null);
    return {
        seatId: seatRow.id,
        seatName: seatRow.name,
        busId: seatRow.busId,
        gear,
        polarity,
        rate,
        gain: protection.gain,
        ceiling: AUDITION_CEILING,
        protectedMaxPeak: Math.max(...takes.flatMap(t => [t.leftPeak, t.rightPeak])),
        rawMaxPeak: protection.maxPeak,
        levelRatios: ratios,
        takes,
    };
}

// 整份结果的试听索引（仅可测席）。
export function buildListening(result, rate) {
    const byId = new Map(result.spec.buses.flatMap(b => b.seats.map(s => [s.id, s])));
    const auditions = new Map();
    for (const row of result.plan.seats) {
        if (row.status !== 'ready')
            continue;
        const seatDoc = byId.get(row.id);
        const bundle = buildSeatAudition(row, seatDoc, result.plan, rate);
        if (bundle)
            auditions.set(row.id, bundle);
    }
    return auditions;
}
