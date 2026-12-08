import { plot } from './charts.js';
import { number } from './format.js';
import { trialTableFile, trialAudioFile, noSolutionAudioFile, signedAudioFile, signOffFile } from './artifacts.js';
import { signedMixes } from './audition-mix.js';
import { verifyRecording } from './audition-verify.js';

const polarityText = (sign, reference) => reference ? '参考·原接线' : sign > 0 ? '原接线' : '翻相';

// 无试音段或尚未载入时的空态，保证旧素材与初始渲染不报错。
const emptyView = label => ({ art: plot([{ label, values: [0, 0] }], label), metrics: [['试音段', '未提供']], columns: [], rows: [], files: [], description: '当前素材不含多驱动分频极性试音段。' });
const withAudition = read => (result, state) => result.audition ? read(result, state) : emptyView('无极性试音段');

const trialView = (result) => {
    const { spec, plan, mixes } = result.audition;
    const cabinetRows = spec.cabinets.map((cabinet, i) => [
        `箱·${cabinet.name}`,
        number(cabinet.delay, 4),
        polarityText(plan.original.signs[i], cabinet.reference),
        plan.feasible ? polarityText(plan.selected.signs[i], cabinet.reference) : '无解·只听原接线',
    ]);
    const windowRows = plan.selected.windows.map(row => [
        `窗·${row.name}`,
        `[${row.start}, ${row.end})`,
        number(row.floor, 4),
        number(row.rms, 4),
        number(row.ratio, 4),
    ]);
    return {
        art: plot([{ label: '预测原接线', values: plan.original.pcm }, { label: plan.feasible ? '改线试听' : '改线（无解）', values: plan.selected.pcm }], '极性试拨全开预测'),
        metrics: [['试音箱数', spec.cabinets.length], ['可行配置', plan.feasible ? '有解' : '无解'], ['选中翻箱数', plan.feasible ? plan.selected.flips : 0], ['最差窗比值', number(plan.selected.worstRatio, 4)], ['保护增益', number(mixes.gain, 4)]],
        columns: ['对象', '延时/区间', '预测原接线', '改线试听'],
        rows: [...cabinetRows, ...windowRows],
        files: [trialTableFile(spec, plan), plan.feasible ? trialAudioFile(spec, mixes) : noSolutionAudioFile(spec, mixes)],
        description: plan.feasible ? '先少翻箱，再最大化最差窗口与其下限的比值，最后按输入次序优先保留原接线。' : '没有任何整箱翻相组合能让全部交接窗达标：无解，只听原接线。',
    };
};

const batchView = (result, state) => {
    const { spec, plan } = result.audition;
    const batch = state?.audition?.batch;
    const history = state?.audition?.history ?? [];
    const latest = batch?.recordings.at(-1);
    const traces = latest
        ? [{ label: `现场实录 ${latest.id}`, values: latest.pcm }, { label: '改线预测', values: plan.selected.pcm }]
        : spec.cabinets.map(cabinet => ({ label: cabinet.name, values: cabinet.pcm }));
    const rows = [
        ...(batch ? batch.recordings.map(rec => [batch.id, rec.id, rec.capturedAt, `[${rec.signs.join(', ')}]`, rec.pcm.length]) : []),
        ...history.flatMap(old => old.recordings.map(rec => [old.id, rec.id, rec.capturedAt, `[${rec.signs.join(', ')}]`, `${rec.pcm.length}（历史·${old.revokeReason}）`])),
    ];
    return {
        art: plot(traces, latest ? '现场实录对预测' : '各箱独奏 PCM'),
        metrics: [['当前批次', batch?.id ?? '未下发'], ['批次开始时点', batch?.startedAt ?? '—'], ['本批实录', batch?.recordings.length ?? 0], ['历史批次', history.length]],
        columns: ['批次', '实录', '采集时点', '实拨极性', '长度/状态'],
        rows,
        description: '实测归属以批次和采集时点为准；只收本批开始后采集并归属本批的实录，旧录保留在历史里。',
    };
};

const verifyView = (result, state) => {
    const { spec, plan } = result.audition;
    const batch = state?.audition?.batch;
    const latest = batch?.recordings.at(-1);
    if (!latest)
        return { art: plot([{ label: '改线预测', values: plan.selected.pcm }], '等待本批实录'), metrics: [['当前批次', batch?.id ?? '未下发']], columns: [], rows: [], description: '下发批次并采集归属本批的全开实录后，才能进行正式签单核验。' };
    const report = batch.signed?.report ?? verifyRecording(spec, plan, latest);
    return {
        art: plot([{ label: `实录 ${latest.id}`, values: latest.pcm }, { label: '改线预测', values: plan.selected.pcm }], '签单核验波形'),
        metrics: [['当前批次', batch.id], ['实录', latest.id], ['核验结论', report.passed ? '通过' : '未通过'], ['已签单', batch.signed ? batch.signed.signedAt : '未签单']],
        columns: ['交接窗', 'RMS 下限', '预测 RMS', '实录 RMS', '相对误差', '下限达标', '误差达标'],
        rows: report.windows.map(row => [row.name, number(row.floor, 4), number(row.predicted, 4), number(row.measured, 4), number(row.error, 4), row.floorOk ? '是' : '否', row.errorOk ? '是' : '否']),
        files: batch.signed ? [signOffFile(spec, state.audition, report)] : [],
        description: `同试音、同会话零点的全开实录：${report.checks.map(check => `${check.label}${check.passed ? '√' : '×'}`).join('；')}。`,
    };
};

const signedView = (result, state) => {
    const { spec, plan } = result.audition;
    const batch = state?.audition?.batch;
    const signed = batch?.signed;
    if (!signed)
        return { art: plot([{ label: '预测原接线', values: plan.original.pcm }], '签单后试听'), metrics: [['签单状态', '未签单']], columns: [], rows: [], description: '签单核验通过后生成：右声道用现场声，左为预测原接线，共用保护增益。' };
    const recording = batch.recordings.find(rec => rec.id === signed.recordingId);
    const stereo = signedMixes(plan, recording.pcm, signed.report.gain);
    return {
        art: plot([{ label: '左·预测原接线', values: stereo.left }, { label: '右·现场声', values: stereo.right }], '签单立体声'),
        metrics: [['批次', batch.id], ['实录', signed.recordingId], ['共用保护增益', number(stereo.gain, 4)], ['全长', stereo.left.length]],
        columns: ['核验项', '结果', '明细'],
        rows: signed.report.checks.map(check => [check.label, check.passed ? '通过' : '未过', check.detail]),
        files: [signedAudioFile(spec, { ...stereo, recordingId: signed.recordingId })],
        description: '右声道用现场声，左为预测原接线，共用保护增益。改延时、重选或回拨即撤本批签单和现场试听。',
    };
};

// 试拨表附预测原接线和改线试听，无解只听原接线。
export const auditionViews = [
    ['audition-trial', '极性试拨', withAudition(trialView)],
    ['audition-batch', '批次与实录', withAudition(batchView)],
    ['audition-verify', '签单核验', withAudition(verifyView)],
    ['audition-signed', '签单试听', withAudition(signedView)],
];
