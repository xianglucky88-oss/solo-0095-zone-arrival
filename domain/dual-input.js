import { integer, finite, sequence, requireThat } from './guard.js';
import { center, energy } from './signal.js';
import { correlate } from './correlation.js';
import { localMaxima } from './peaks.js';
import { estimate } from './interpolation.js';

// 双试声总线签档素材（version: 2）。
// 每条试声可直接携带合格峰证据 { zero, peak, polarity, tolerance }，
// 也可只给 pcm，由原相关门槛/峰形/亚样点峰位链实测得到。
export function dualInput(raw) {
    requireThat(raw && (raw.version === 2 || raw.mode === 'dual'), '双试声素材须为 version=2。');
    const rate = integer(raw.rate, 8000, 96000, '采样率');
    const [start, end] = sequence(raw.window ?? [0, 48], 2, 2, '搜索窗');
    integer(start, 0, 8191, '首样点');
    integer(end, start + 2, 8192, '末样点');
    const pcm = (values, label) => sequence(values, 1, 65536, label).map(v => finite(v, -16, 16, label));
    const probe = center(pcm(raw.probe, '参考脉冲'));
    requireThat(energy(probe) > 1e-8, '参考脉冲需要可测的变化。');
    const threshold = finite(raw.correlation ?? 0.68, 0.1, 1, '相关门槛');
    const floor = finite(raw.minAmplitude ?? 0.12, 0.01, 1, '直达增益门槛');
    const budget = integer(raw.maxDelay ?? raw.budget ?? 8, 0, 8192, '延时预算');

    const busIds = new Set();
    const seatIds = new Set();
    let takeCount = 0;
    const buses = sequence(raw.buses, 1, 8, '物理总线').map(row => {
        requireThat(typeof row?.id === 'string' && row.id.trim() && !busIds.has(row.id), '总线 id 须唯一且非空。');
        busIds.add(row.id);
        const busBudget = row.budget === undefined ? budget : integer(row.budget, 0, 8192, `总线 ${row.id} 预算`);
        let gears;
        if (row.gears !== undefined) {
            gears = sequence(row.gears, 1, 64, `总线 ${row.id} 档清单`).map(d => integer(d, 0, busBudget, `总线 ${row.id} 档`));
            requireThat(new Set(gears).size === gears.length, `总线 ${row.id} 档清单不得重复。`);
        }
        const seats = sequence(row.seats, 1, 8, `总线 ${row.id} 分区`).map(seat => {
            requireThat(typeof seat?.id === 'string' && seat.id.trim() && !seatIds.has(seat.id), '席 id 须全局唯一且非空。');
            seatIds.add(seat.id);
            const tolerance = seat.tolerance === undefined ? 0 : finite(seat.tolerance, 0, 4, `席 ${seat.id} 计时容差`);
            const takes = sequence(seat.takes, 2, 2, `席 ${seat.id} 两次试声`).map((take, ti) => {
                takeCount++;
                const zero = integer(take.zero ?? 0, 0, 65535, `席 ${seat.id} 试次 ${ti + 1} 发射零点`);
                const takeTolerance = take.tolerance === undefined ? tolerance : finite(take.tolerance, 0, 4, `席 ${seat.id} 试次 ${ti + 1} 容差`);
                const hasEvidence = Number.isFinite(Number(take.peak ?? take.arrival));
                let pcmData = null;
                if (take.pcm !== undefined) {
                    pcmData = pcm(take.pcm, `席 ${seat.id} 试次 ${ti + 1} 录音`);
                    requireThat(pcmData.length >= end + probe.length, `席 ${seat.id} 试次 ${ti + 1} 录音短于搜索窗加探针。`);
                }
                requireThat(hasEvidence || pcmData, `席 ${seat.id} 试次 ${ti + 1} 须提供合格峰证据或录音。`);
                const evidence = hasEvidence ? {
                    zero,
                    peak: Number.isFinite(Number(take.peak)) ? Number(take.peak) : Number(take.arrival) + zero,
                    arrival: take.arrival === undefined ? undefined : Number(take.arrival),
                    polarity: take.polarity ?? (Number.isFinite(Number(take.gain)) ? Math.sign(Number(take.gain)) : 1),
                    tolerance: takeTolerance,
                    qualified: take.qualified !== false,
                    label: take.label,
                } : null;
                return { index: ti, label: take.label ?? `试次 ${ti + 1}`, zero, tolerance: takeTolerance, pcm: pcmData, evidence };
            });
            return { id: seat.id, name: typeof seat.name === 'string' && seat.name.trim() ? seat.name.trim() : seat.id, tolerance, takes };
        });
        return { id: row.id, name: typeof row.name === 'string' && row.name.trim() ? row.name.trim() : row.id, budget: busBudget, gears, seats };
    });
    requireThat(takeCount <= 64, '试声总数超出运算预算。');
    return { version: 2, rate, start, end, probe, threshold, floor, budget, buses };
}

// 用原相关链测量一条仅给 PCM 的试声，返回录音轴细化峰与完整证据。
export function measureTake(spec, take) {
    if (take.evidence) {
        const e = take.evidence;
        return {
            zero: take.zero, tolerance: take.tolerance,
            reading: e.arrival === undefined
                ? { sample: e.peak, coarse: Math.round(e.peak), polarity: Math.sign(e.polarity) || 1, score: null, gain: null }
                : { sample: e.arrival + take.zero, coarse: Math.round(e.arrival + take.zero), polarity: Math.sign(e.polarity) || 1, score: null, gain: null },
            trace: [], peaks: [],
            support: {
                zero: take.zero,
                peak: e.arrival === undefined ? e.peak : e.arrival + take.zero,
                propagation: e.arrival === undefined ? e.peak - take.zero : e.arrival,
                polarity: Math.sign(e.polarity) || 1,
                tolerance: take.tolerance,
                low: (e.arrival === undefined ? e.peak - take.zero : e.arrival) - take.tolerance,
                high: (e.arrival === undefined ? e.peak - take.zero : e.arrival) + take.tolerance,
            },
        };
    }
    const trace = correlate(take.pcm, spec.probe, spec.start, spec.end);
    const peaks = localMaxima(trace, spec.threshold, spec.floor);
    const first = peaks[0];
    if (!first)
        return { zero: take.zero, tolerance: take.tolerance, reading: null, trace, peaks: peaks.map(p => p.point), support: null };
    const sample = estimate(trace, first.index);
    const polarity = Math.sign(first.point.gain) || Math.sign(first.point.score) || 1;
    const propagation = sample - take.zero;
    return {
        zero: take.zero, tolerance: take.tolerance,
        reading: { sample, coarse: first.point.lag, polarity, score: Math.abs(first.point.score), gain: first.point.gain },
        trace, peaks: peaks.map(p => p.point),
        support: { zero: take.zero, peak: sample, propagation, polarity, tolerance: take.tolerance, low: propagation - take.tolerance, high: propagation + take.tolerance },
    };
}
