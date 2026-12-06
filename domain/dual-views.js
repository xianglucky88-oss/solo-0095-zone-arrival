import { plot } from './charts.js';
import { number } from './format.js';
import { jsonFile } from './format.js';
import { svg, text, line, rect } from './svg.js';

const fmt = v => (Number.isFinite(Number(v)) ? number(Number(v), 2) : '—');
const rangeText = range => Array.isArray(range) ? `[${fmt(range[0])}, ${fmt(range[1])}]` : '—';

function sessionArt(r) {
    const traces = r.spec.buses.flatMap(bus => bus.seats.flatMap(seat => seat.takes.map(take => ({
        label: `${bus.name}·${seat.name}·${take.label}（零点 ${take.zero ?? 0}）`,
        values: take.pcm ?? [],
        marks: [take.zero ?? 0],
    }))));
    return plot(traces, '各席两次试声录音与发射零点');
}
const STATUS_TEXT = { signed: '已签档', halted: '全套停发' };
const SEAT_REASON = {
    'missing-qualified-take': '两次合格峰不齐，补录',
    'polarity-conflict': '两次极性不一致，补录',
    'no-common-support': '无共同支持，补录',
    'no-qualified-peak': '无合格峰，补录',
    unmeasured: '未测',
};

// 每席两次试声在发射轴上的波形（x 为原录音样点，发射时刻 = 样点 - 零点）。
function firstArrivalArt(result) {
    const traces = [];
    for (const bus of result.spec.buses) {
        for (const seat of bus.seats) {
            const evaluated = result.seats.find(s => s.id === seat.id);
            seat.takes.forEach((take, i) => {
                const measured = evaluated?.takes?.[i];
                const mark = measured?.support?.peak ?? take.peak ?? null;
                traces.push({
                    label: `${seat.name}·试次${i + 1}（零点 ${take.zero ?? 0}）`,
                    values: take.pcm ?? [],
                    marks: mark != null ? [mark] : [],
                });
            });
        }
    }
    return plot(traces, '两次试声波形与合格峰（发射轴）');
}

function intervalChart(result) {
    const rows = result.plan.seats.filter(s => s.status === 'ready');
    const width = 680, rowH = 66, top = 40;
    const height = top + Math.max(1, rows.length) * rowH + 16;
    const x0 = 150, panelW = 470;
    const span = result.plan.evidenceSpan ?? [0, 1];
    const mapE = v => x0 + ((v - span[0]) / Math.max(1e-9, span[1] - span[0])) * panelW;
    const rMax = Math.max(0.5, ...rows.map(s => Math.max(Math.abs(s.residualRange[0]), Math.abs(s.residualRange[1]))));
    const mapR = v => x0 + panelW / 2 + (v / rMax) * (panelW / 2 - 8);
    let body = text(12, 22, '首达范围（蓝）与拨档后残差范围（红，目标 0）', 'currentColor');
    body += line(x0 + panelW / 2, top - 8, x0 + panelW / 2, height - 12, '#999', 1);
    rows.forEach((s, i) => {
        const y = top + i * rowH;
        body += text(12, y + 16, `${s.name}（拨档 ${s.gear}）`, 'currentColor');
        const [lo, hi] = s.firstArrival;
        body += rect(mapE(lo), y + 6, Math.max(2, mapE(hi) - mapE(lo)), 12, '#176d63', 0.85);
        body += text(x0, y + 34, `首达 ${rangeText(s.firstArrival)}`, '#176d63');
        const [rlo, rhi] = s.residualRange;
        body += rect(mapR(rlo), y + 44, Math.max(2, mapR(rhi) - mapR(rlo)), 12, '#c65d45', 0.9);
        body += text(x0 + panelW + 4, y + 55, `残差 ${rangeText(s.residualRange)}`, '#c65d45');
    });
    return { svg: svg(width, height, body, '首达与残差范围') };
}

function busChart(result) {
    const width = 680, rowH = 54, top = 30;
    const height = top + result.plan.buses.length * rowH + 12;
    let body = text(12, 20, `目标 T=${fmt(result.plan.target)}，最坏残差=${fmt(result.plan.worstResidual)}，延时和=${result.plan.delaySum ?? '—'}`, 'currentColor');
    result.plan.buses.forEach((bus, i) => {
        const y = top + i * rowH;
        body += text(12, y + 20, `${bus.name}（${bus.id}）`, 'currentColor');
        const chips = bus.candidates.length ? bus.candidates : [null];
        chips.forEach((gear, j) => {
            const cx = 190 + j * 64;
            const chosen = bus.chosen === gear;
            body += rect(cx, y + 4, 46, 26, chosen ? '#176d63' : '#e6ecea', chosen ? 1 : 1);
            body += text(cx + 23, y + 22, gear === null ? '无档' : `档 ${gear}`, chosen ? '#ffffff' : '#33413d');
        });
        body += text(560, y + 22, bus.status === 'signed' ? `实拨 ${bus.chosen}` : bus.status === 'no-legal-gear' ? '无合法档' : '无可测席', '#c65d45');
    });
    return { svg: svg(width, height, body, '总线档候选与签档结果') };
}

function exportData(r) {
    return {
        version: 2,
        sampleRate: r.spec.rate,
        mode: 'dual-bus-signing',
        status: r.plan.status,
        haltReason: r.plan.haltReason,
        targetSample: r.plan.target,
        worstAbsoluteResidual: r.plan.worstResidual,
        busDelaySum: r.plan.delaySum,
        evidenceSpan: r.plan.evidenceSpan,
        correlationThreshold: r.spec.threshold,
        amplitudeFloor: r.spec.floor,
        budget: r.spec.budget,
        buses: r.plan.buses.map(b => ({
            id: b.id, name: b.name, candidates: b.candidates, signedGear: b.chosen, status: b.status,
        })),
        seats: r.plan.seats.map(s => ({
            id: s.id, name: s.name, busId: s.busId,
            status: s.status === 'ready' ? 'measured' : s.reason ?? 'unmeasured',
            polarity: s.polarity,
            firstArrivalRange: s.firstArrival,
            signedGear: s.gear,
            residualRange: s.residualRange,
            worstResidual: s.residualMax,
        })),
    };
}

export const dualViews = [
    {
        id: 'dual-session', label: '双试声素材',
        read: r => ({
            art: sessionArt(r),
            metrics: [['物理总线', r.spec.buses.length], ['席数', r.spec.buses.reduce((n, b) => n + b.seats.length, 0)], ['采样率', r.spec.rate + ' Hz'], ['延时预算', r.spec.budget]],
            columns: ['总线', '席', '试次', '发射零点', '亚样点容差', '录音长度'],
            rows: r.spec.buses.flatMap(b => b.seats.flatMap(s => s.takes.map(t => [b.name, s.name, t.label, t.zero, fmt(t.tolerance, 2), t.pcm?.length ?? 0]))),
        }),
    },
    {
        id: 'dual-first', label: '两次首达',
        read: r => ({
            art: firstArrivalArt(r),
            metrics: [['可测席', r.plan.seats.filter(s => s.status === 'ready').length], ['退出席', r.plan.seats.filter(s => s.status !== 'ready').length], ['证据跨度', r.plan.evidenceSpan ? rangeText(r.plan.evidenceSpan) : '—']],
            columns: ['席', '总线', '极性', '共同支持首达范围', '状态'],
            rows: r.seats.map(s => s.firstArrival.status === 'ready'
                ? [s.name, s.busName, s.firstArrival.polarity > 0 ? '正相' : '反相', rangeText(s.firstArrival.range), '支持']
                : [s.name, s.busName, '—', '—', SEAT_REASON[s.firstArrival.reason] ?? s.firstArrival.reason]),
        }),
    },
    {
        id: 'dual-bus', label: '总线签档',
        read: r => ({
            art: busChart(r),
            metrics: [['签档状态', STATUS_TEXT[r.plan.status] ?? r.plan.status], ['共用目标样点', fmt(r.plan.target)], ['最坏绝对残差', fmt(r.plan.worstResidual)], ['总线延时和', r.plan.delaySum ?? '—']],
            columns: ['物理总线', '候选档清单', '实拨档', '可测席数', '状态'],
            rows: r.plan.buses.map(b => [b.name, b.candidates.length ? b.candidates.join('、') : '（空）', b.chosen ?? '—', b.busSeats.length, { signed: '已签档', 'no-legal-gear': '无合法档·停发', 'no-measurable-seats': '无可测席' }[b.status] ?? b.status]),
            description: '先最小化全场各席首达全范围的最大绝对残差，再最小化总线延时和，平手按总线清单顺序比较档序列。',
        }),
    },
    {
        id: 'dual-residual', label: '拨档残差',
        read: r => ({
            art: intervalChart(r),
            metrics: [['目标样点', fmt(r.plan.target)], ['最坏残差', fmt(r.plan.worstResidual)], ['计残差席', r.plan.seats.filter(s => s.status === 'ready').length]],
            columns: ['席', '首达范围', '实拨档', '拨档后残差范围', '最大绝对残差', '状态'],
            rows: r.plan.seats.map(s => s.status === 'ready'
                ? [s.name, rangeText(s.firstArrival), s.gear, rangeText(s.residualRange), fmt(s.residualMax), '已对齐计残差']
                : [s.name, '—', '—', '—', '—', SEAT_REASON[s.reason] ?? s.reason]),
        }),
    },
    {
        id: 'dual-listening', label: '双试声试听',
        read: (r, options = {}) => {
            const ready = r.plan.seats.filter(s => s.status === 'ready');
            if (!ready.length)
                return { metrics: [['状态', '无可测席，停发']], files: [], description: '没有可测席，不生成试听。' };
            const seatId = options.seat && r.listening.has(options.seat) ? options.seat : ready[0].id;
            const bundle = r.listening.get(seatId);
            const takeIndex = Math.min(Math.max(0, Number(options.take ?? 0) || 0), bundle.takes.length - 1);
            const take = bundle.takes[takeIndex];
            return {
                art: plot([
                    { label: `${bundle.seatName}·${take.label} 左·原录`, values: take.leftScaled },
                    { label: `${bundle.seatName}·${take.label} 右·实拨档${bundle.gear}+极性校正`, values: take.rightScaled },
                ], '双试声对照（同一发射轴）'),
                metrics: [
                    ['当前席', bundle.seatName], ['当前试次', take.label], ['实拨延时档', bundle.gear],
                    ['实测极性', bundle.polarity > 0 ? '正相' : '反相（已校正）'],
                    ['四路共用增益', number(bundle.gain, 4)], ['保护后峰值', number(bundle.protectedMaxPeak, 4)],
                ],
                files: bundle.takes.map(t => ({
                    name: `dual-${bundle.seatId}-take${t.index + 1}.wav`,
                    body: t.wav,
                    type: 'audio/wav',
                    label: `下载 ${bundle.seatName}·${t.label} WAV（左原录／右拨档校正）`,
                })),
                description: '同一席两次试听共用发射轴，可在上方切换席与试次（同播放位置切换保持发射轴对齐）。四路（两试次×左右）共用防过载增益，声级差按同一比例保留；左声道原录保留发射前样本与孤立峰。',
            };
        },
    },
    {
        id: 'dual-export', label: '签档校准表',
        read: r => ({
            art: busChart(r),
            metrics: [['格式', 'version 2 JSON'], ['总线', r.plan.buses.length], ['可测席', r.plan.seats.filter(s => s.status === 'ready').length], ['状态', STATUS_TEXT[r.plan.status] ?? r.plan.status]],
            files: [jsonFile('bus-delay-signing', exportData(r), '下载总线签档 JSON')],
            description: '校准表保留采样率、共用目标、各总线实拨档与每席首达及拨档后残差范围；退出席与停发原因明确记录。',
        }),
    },
];
