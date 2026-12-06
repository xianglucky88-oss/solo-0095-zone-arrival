import { jsonFile } from './format.js';
import { wav } from './wav.js';
export function calibrationFile(spec, plan) { return jsonFile('zone-calibration', { version: 1, sampleRate: spec.rate, targetSample: plan.target, zones: plan.rows }, '下载分区校准表'); }
export function audioFile(spec, mix) { return { name: 'zone-comparison.wav', body: wav(mix.before, mix.after, spec.rate), type: 'audio/wav', label: '下载 WAV（左原始／右校准）' }; }

// 剧场同箱共用补偿档：全席下载同一份 JSON。
export function sharedPlanFile(order, solution) {
    return jsonFile('theater-shared-compensation', {
        kind: 'theater-shared-reflection-compensation',
        version: 1,
        sampleRate: order.rate,
        emissionZero: order.emissionZero,
        rules: {
            directThreshold: order.threshold,
            directWindowSamples: order.directWindow,
            directWindowTolerance: order.tolerance,
            additionalAbsSumBudget: order.budget,
            originalCoefficient: 1,
            maxDistinctPositiveDelays: 8,
            maxLevelsPerDelay: 6,
            zeroLevelRequired: true,
            tailEnd: '原录末尾 + 实际最大迟后',
            objective: ['最小化最坏席窗后全尾反射能量（含新增尾响）', '最小化附加绝对值总和', '按工单档序'],
        },
        selected: {
            taps: solution.plan.choices.map(ch => ({ delaySamples: ch.delay, coefficient: ch.coefficient })),
            sharedFilter: solution.plan.filter,
            actualMaxDelaySamples: solution.plan.actualMaxDelay,
            additionalAbsSum: solution.plan.totalAbs,
        },
        objectiveValue: solution.objective,
        seats: solution.seats.map(rep => ({
            id: rep.id,
            name: rep.name,
            originalFirstArrival: rep.firstArrival,
            originalReflectionEnergy: rep.originalEnergy,
            reflectionEnergy: rep.energy,
            tailRangeSamples: [rep.tailStart, rep.tailEnd],
            newLateEchoes: rep.newLateEchoes,
            compensatedUnitResponse: rep.compensated,
        })),
        feasibleRanking: solution.ranking.map(c => ({
            workOrderOrder: c.order,
            choices: c.choices.map(ch => ({ delaySamples: ch.delay, coefficient: ch.coefficient })),
            additionalAbsSum: c.totalAbs,
            worstSeatEnergy: c.worstEnergy,
        })),
    }, '下载同一补偿档 JSON（全席共用）');
}

// 选席试听的立体声 WAV：左声道=原单位响应×节目，右声道=改单位响应×节目，
// 等长对齐、自真实零点保留全尾，两侧共用同一保护增益。
export function theaterAuditionFile(order, seat, program, channels) {
    return {
        name: `theater-audition-${seat.id}-${program.id}.wav`,
        body: wav(channels.left, channels.right, order.rate),
        type: 'audio/wav',
        label: `下载试听 WAV（${seat.name}·${program.name}：左原响应／右补偿）`,
    };
}

export function acceptanceReportFile(report) {
    return jsonFile('theater-acceptance-report', {
        kind: 'theater-acceptance-report',
        summary: report.summary,
        checks: report.checks,
        selectedPlan: report.solution?.plan ? {
            choices: report.solution.plan.choices,
            filter: report.solution.plan.filter,
            objective: report.solution.objective,
        } : null,
        audition: report.audition ? {
            program: report.program.samples,
            A: { before: report.audition.A.before, after: report.audition.A.after, gain: report.audition.A.gain },
            B: { before: report.audition.B.before, after: report.audition.B.after, gain: report.audition.B.gain },
        } : null,
    }, '下载验收核对 JSON');
}
