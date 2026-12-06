import { jsonFile, number } from './format.js';
import { wav } from './wav.js';
import { plot } from './charts.js';
import { milliseconds } from './clock.js';
import { calibrationFile, audioFile, sharedPlanFile, theaterAuditionFile, acceptanceReportFile } from './artifacts.js';
import {
    solveSharedCompensation, auditionChannels, overlapPoints,
    alignedStereo, padded,
} from './shared-plan.js';
import { theaterWorkOrder } from './theater-case.js';
import { buildTheaterReport } from './theater-report.js';
import { sample } from './sample.js';
import { calibrate } from './pipeline.js';

// 普通分区首达校准的内置示例结果：即使素材编辑器载入了剧场工单，
// 前十个普通工作流仍展示同一套照旧的分区校准。
const ordinaryResult = calibrate(sample());

// 剧场同箱共用补偿的内置验收工单：页面默认展示它；
// 若素材编辑器载入了剧场工单（product.load 分派），则视图改从载入结果生成。
const builtinOrder = theaterWorkOrder();
const builtinSolution = solveSharedCompensation(builtinOrder);
const builtinReport = buildTheaterReport(builtinOrder);

function theaterContext(r) {
    if (r?.kind === 'theater' && r.solution) {
        return { order: r.order ?? r.solution.cfg, solution: r.solution, report: r.report };
    }
    return { order: builtinOrder, solution: builtinSolution, report: builtinReport };
}

function theaterBlockedView(ctx) {
    const sol = ctx.solution;
    return {
        metrics: [['签署状态', '停签（先补录）'], ['原因', sol.message]],
        columns: ['席位', '首达检测'],
        rows: sol.seats.map(s => [s.name, s.firstArrival ? `第 ${s.firstArrival.sample} 样点` : '无首达']),
        art: plot([{ label: '无可用补偿档', values: [0] }], '存在无首达席位：补录后重新载入工单'),
        files: [],
        description: sol.message,
    };
}

function theaterSelectedAudition(options, ctx) {
    const { order, solution: sol } = ctx;
    const seatId = options?.theaterSeat ?? order.defaultSeat;
    const programId = options?.theaterProgram ?? order.defaultProgram;
    const seat = order.seats.find(s => s.id === seatId) ?? order.seats[0];
    const program = order.programs.find(p => p.id === programId) ?? order.programs[0];
    const reportSeat = sol.seats.find(s => s.id === seat.id);
    const aud = auditionChannels({ program: program.samples, seat, plan: sol.plan });
    return {
        seat, program, reportSeat, aud,
        overlapsBefore: overlapPoints(program.samples, aud.before, seat.response),
        overlapsAfter: overlapPoints(program.samples, aud.after, reportSeat.compensated),
        aligned: alignedStereo(aud),
        length: Math.max(aud.before.length, aud.after.length),
    };
}

export const views = [
    ['session', '会话素材', r => ({ metrics: [['分区数', r.spec.zones.length], ['采样率', r.spec.rate + ' Hz']], columns: ['分区', '录音采样点'], rows: r.measured.map(z => [z.name, z.pcm.length]) })],
    ['first', '首达检测', r => ({ art: plot(r.measured.map(z => ({ label: z.name, values: z.trace.map(p => p.score), marks: z.reading ? [z.reading.coarse - r.spec.start] : [] })), '归一化有符号相关'), columns: ['分区', '首达采样点', '相关绝对值'], rows: r.measured.map(z => [z.name, z.reading?.coarse, number(z.reading?.score, 4)]) })],
    ['refine', '细化采样', r => ({ columns: ['分区', '整数样点', '估计样点', '到达毫秒'], rows: r.measured.map(z => [z.name, z.reading?.coarse, number(z.reading?.sample, 4), number(milliseconds(z.reading?.sample, r.spec.rate), 4)]) })],
    ['polarity', '极性判读', r => ({ columns: ['分区', '首达符号', '有符号增益'], rows: r.measured.map(z => [z.name, z.reading?.polarity === -1 ? '反相' : z.reading ? '正相' : '未知', number(z.reading?.gain, 4)]) })],
    ['evidence', '信号证据', r => ({ columns: ['分区', '候选样点', '相关', '增益'], rows: r.measured.flatMap(z => z.peaks.map(p => [z.name, p.lag, number(p.score, 4), number(p.gain, 4)])) })],
    ['budget', '延时预算', r => ({ metrics: [['预算（样点）', r.spec.budget], ['目标（样点）', number(r.delay.target)]], columns: ['分区', '补偿（样点）', '反相'], rows: r.delay.rows.map(z => [z.name, number(z.delay, 4), z.invert === null ? '未知' : z.invert ? '是' : '否']) })],
    ['residual', '对齐残差', r => ({ columns: ['分区', '补偿后位置', '超出目标', '状态'], rows: r.delay.rows.map(z => [z.name, number(z.endsAt, 4), number(z.residual, 4), { aligned: '已对齐', unmeasured: '未检出', 'outside-budget': '超预算' }[z.status]]) })],
    ['listening', '校准试听', r => ({ metrics: [['可试听分区', r.mix.channels], ['共用增益', number(r.mix.gain, 4)]], files: r.mix.channels ? [audioFile(r.spec, r.mix)] : [], description: 'WAV 左声道为处理前，右声道为处理后。两者都只使用检出首达的分区。' })],
    ['compare', '对照波形', r => ({ art: plot([{ label: '原始', values: r.mix.before }, { label: '补偿', values: r.mix.after }], '对照波形'), metrics: [['输出采样点', r.mix.before.length]] })],
    ['export', '校准表', r => ({ metrics: [['分区数', r.delay.rows.length]], files: [calibrationFile(r.spec, r.delay)], description: 'JSON 延时以输入采样点计，含不可实施区域的残差。' })],

    // —— 剧场同一只箱 · 全席共用一档反射补偿 ——
    ['theater-plan', '剧场共享补偿', (r, options) => {
        const ctx = theaterContext(r);
        const { order: theaterOrder, solution: sol } = ctx;
        if (sol.status === 'blocked') return theaterBlockedView(ctx);
        const coeffAt = delay => sol.plan.choices.find(ch => ch.delay === delay)?.coefficient;
        const seatRows = sol.seats.map(rep => [
            rep.name,
            `第 ${rep.firstArrival.sample} 样点·${rep.firstArrival.polarity < 0 ? '反相' : '正相'}`,
            number(rep.originalEnergy, 6),
            number(rep.energy, 6),
            rep.newLateEchoes.length
                ? rep.newLateEchoes.map(e => `第${e.sample}样点 ${e.value < 0 ? '−' : '+'}${number(Math.abs(e.value), 4)}`).join('；')
                : '无',
        ]);
        const delaySlots = theaterOrder.delays;
        const rankingColumns = ['工单序', ...delaySlots.map(slot => `迟后${slot.delay}格系数`), '附加总和', '最坏席能量', '判定'];
        const rankingRows = sol.candidates.map(c => [
            `#${c.order}${c.order === sol.best.order ? ' ★选定' : ''}`,
            ...delaySlots.map(slot => number(c.choices.find(ch => ch.delay === slot.delay).coefficient, 2)),
            number(c.totalAbs, 2),
            number(c.worstEnergy, 6),
            c.feasible
                ? (c.order === sol.best.order ? '最优（字典序第一）' : '可行候选')
                : `不可行：${c.reasons.join('；')}`,
        ]);
        const plotLength = Math.max(
            ...theaterOrder.seats.map(s => s.response.length),
            ...sol.seats.map(rep => rep.compensated.length),
        );
        const art = plot([
            ...theaterOrder.seats.map((s, i) => ({ label: `${s.name}·原响应`, values: padded(s.response, plotLength) })),
            ...sol.seats.map(rep => ({ label: `${rep.name}·补偿后`, values: padded(rep.compensated, plotLength), marks: [rep.firstArrival.sample] })),
        ], '各席原响应与共用档补偿后响应（红线为首达）');
        return {
            metrics: [
                ['选定补偿档', delaySlots.map(slot => `迟后${slot.delay}格=${coeffAt(slot.delay)}`).join('；')],
                ['实际最大迟后', `${sol.plan.actualMaxDelay} 样点`],
                ['附加绝对值总和', `${number(sol.plan.totalAbs, 4)} / 预算 ${theaterOrder.budget}`],
                ['最坏席反射能量', number(sol.objective.worstEnergy, 6)],
                ['优化次序', '最坏席能量 → 附加总和 → 工单档序'],
            ],
            columns: ['席位', '原首达', '原反射能量', '选定后反射能量（含新增尾响）', '新增晚响'],
            rows: seatRows,
            tables: [{ columns: rankingColumns, rows: rankingRows }],
            art,
            files: [sharedPlanFile(theaterOrder, sol)],
            description: '全席共用同一补偿档：原声系数恒为 1，仅在工单给定的正整样点迟后上选档；直达窗两点、容差零，故迟后一格的 −0.2 会改动甲第4/乙第5样点而被否决。选定迟后两格 −0.4（附加总和 0.4≤0.5），最坏席反射能量最小。',
        };
    }],

    ['theater-listen', '选席试听对照', (r, options) => {
        const ctx = theaterContext(r);
        if (ctx.solution.status === 'blocked') return theaterBlockedView(ctx);
        const { order: theaterOrder } = ctx;
        const picked = theaterSelectedAudition(options, ctx);
        const { seat, program, aud, overlapsBefore, overlapsAfter, aligned, length } = picked;
        const rows = Array.from({ length }, (_, n) => [
            n,
            aud.before[n] === undefined ? null : number(aud.before[n] * aud.gain, 6),
            aud.after[n] === undefined ? null : number(aud.after[n] * aud.gain, 6),
        ]);
        const overlapText = points => points.map(p => `第${p.sample}样点=${number(p.value, 4)}`).join('；') || '无';
        return {
            metrics: [
                ['试听席位', seat.name],
                ['单声节目', program.name],
                ['共用保护增益', number(aud.gain, 4)],
                ['原声道尾长', `${aud.lengthBefore} 样点（末非零第 ${aud.lastBefore}）`],
                ['改声道尾长', `${aud.lengthAfter} 样点（末非零第 ${aud.lastAfter}）`],
                ['原声道相叠', overlapText(overlapsBefore)],
                ['改声道相叠', overlapText(overlapsAfter)],
            ],
            columns: ['样点', '原响应声道（共用增益后）', '改响应声道（共用增益后）'],
            rows,
            art: plot([
                { label: `${seat.name}·原响应声道`, values: padded(aud.before, length), marks: overlapsBefore.map(p => p.sample) },
                { label: `${seat.name}·补偿声道`, values: padded(aud.after, length), marks: overlapsAfter.map(p => p.sample) },
            ], `${seat.name}｜${program.name}：原/改试听声道（红线为相叠样点）`),
            files: [theaterAuditionFile(theaterOrder, seat, program, aligned)],
            description: '同一单声节目分别与原单位响应、选定档后的单位响应卷积；从真实零点（样点 0）保留全尾，不裁前导零与新增尾响；左右声道等长对齐并共用原保护增益。用上方“试听席位/单声节目”切换，下载的立体声 WAV 左为原响应、右为补偿。',
        };
    }],

    ['theater-accept', '验收核对', r => {
        const ctx = theaterContext(r);
        const report = ctx.report;
        if (ctx.solution.status === 'blocked') {
            return {
                metrics: [['验收结论', '停签'], ['原因', ctx.solution.message]],
                columns: ['核对项', '期望', '实际', '结论'],
                rows: report.checks.map(c => [c.label, c.expected, c.actual, c.pass ? '通过' : '失败']),
                art: plot([{ label: '无首达', values: [0] }], '补录后重新验收'),
                files: [acceptanceReportFile(report)],
                description: ctx.solution.message,
            };
        }
        const rows = report.checks.map(c => [c.label, c.expected, c.actual, c.pass ? '通过' : '失败']);
        const audA = report.audition.A;
        const length = Math.max(audA.before.length, audA.after.length);
        return {
            metrics: [['验收结论', `${report.summary.pass}/${report.summary.total} 项通过（node tools/theater-check.js）`]],
            columns: ['核对项', '期望', '实际', '结论'],
            rows,
            art: plot([
                { label: '甲席·原声道 [1,0,1]', values: padded(audA.before, length), marks: report.overlaps.A.before.map(p => p.sample) },
                { label: '甲席·改声道 [1,0,1]', values: padded(audA.after, length), marks: report.overlaps.A.after.map(p => p.sample) },
            ], '验收节目 [1,0,1]：甲席两试听声道的相叠与尾长'),
            files: [acceptanceReportFile(report)],
            description: '本页、tools/check.js 与 tools/theater-check.js 共用同一验收报告：选定迟后两格 −0.4；甲第 7 样点新增 −0.1 晚响；乙首达仍为第 4 样点且反相；三样点节目下两席原/改声道的相叠与尾长逐项核对。普通分区首达校准仍由前十个工作流照旧提供。',
        };
    }],
].map(([id, label, read]) => ({
    id, label,
    read: (r, options) => {
        // 载入剧场工单后，普通分区工作流仍使用内置普通校准结果。
        const effective = r?.kind === 'theater' && !id.startsWith('theater-') ? ordinaryResult : r;
        // 普通分区校准结果带 measured/spec，提供默认波形与搜索窗指标；
        // 剧场共享补偿会话（kind:'theater'）由各视图自行提供全部产物。
        const base = effective?.measured
            ? {
                art: plot(effective.measured.map(z => ({ label: z.name, values: z.pcm, marks: z.reading ? [z.reading.sample] : [] })), '录音与首达'),
                metrics: [['搜索窗', `${effective.spec.start}–${effective.spec.end}`]],
            }
            : {};
        return { ...base, ...read(effective, options) };
    },
}));
