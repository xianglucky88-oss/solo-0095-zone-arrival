import { plot } from './charts.js';
import { number } from './format.js';
import { speakerListeningFile } from './speaker-listening.js';
import { scaleProgram } from './speaker-certification.js';

const demoProgram = { samples: [1, 1], signedLimit: 0.75, pressureLimit: 0.8 };
export const speakerViews = [
    ['speaker-model', '验箱模型', result => ({
        metrics: [['模型状态', result.passed ? '通过复核' : '重测'], ['单脉冲作用', result.spec.singleLimit], ['成对作用', result.spec.pairLimit]],
        columns: ['段', '状态', '原因'],
        rows: result.checks.map(check => [check.segment + 1, check.passed ? '通过' : '重测', check.reasons.join('、') || '—']),
        art: plot([{ label: '单脉冲响应', values: result.model.single }, { label: '成对响应', values: result.model.pair }], '有符号响应'),
        description: '前两段确定响应；第三段逐样点独立验证，覆盖第二次发声前与模型尾长之外。',
    })],
    ['speaker-segments', '三段声压', result => ({
        art: plot(result.checks.map((check, i) => ({ label: `第 ${i + 1} 段预测`, values: check.predicted })), '完整有符号声压'),
        columns: ['段', '样点', '实测', '预测'],
        rows: result.checks.flatMap(check => check.observed.map((value, n) => [check.segment + 1, n, number(value, 6), number(check.predicted[n], 6)])),
    })],
    ['speaker-tiers', '输入余量', result => ({
        metrics: [['声压限', result.spec.pressureLimit], ['签发余量', result.signed ?? '停签']],
        columns: ['输入档', '峰值', '达峰样点', '带符号输入', '状态'],
        rows: result.rows.map(row => [row.limit, number(row.peak, 6), row.at, JSON.stringify(row.impulses), row.passed ? '可签发' : '超限']),
        description: result.stop ? '没有档位可保证声压限，停止签发。' : '从给定正档中选择通过声压限的最大输入绝对值上限。',
    })],
    ['speaker-scale', '节目降幅', result => ({
        metrics: [['签发上限', result.signed ?? '停签'], ['示例输入', JSON.stringify([1, 1])]],
        columns: ['项目', '值'],
        rows: result.signed ? Object.entries(scaleProgram([1, 1], result.signed)).map(([key, value]) => [key, Array.isArray(value) ? JSON.stringify(value) : number(value, 6)]) : [['状态', '停签']],
        description: '获签后，单声节目超过输入上限时整体等比降到上限；未超限时保持原幅度。',
    })],
    ['speaker-listening', '全尾试听', result => ({
        metrics: [['保护增益', result.signed ? result.spec.protectionGain : '停签'], ['试听样点', 4], ['左第1样点', 0.375], ['右第1样点', 0.65625]],
        columns: ['声道', '作用', '长度'],
        rows: [['左', '仅单脉冲', 4], ['右', '含成对作用', 4]],
        files: result.signed ? [speakerListeningFile(result.spec, result.model, demoProgram)] : [],
        description: '立体声 WAV 下载完整尾部，左右声道共用原保护增益，保留相对声级。',
    })],
].map(([id, label, read]) => ({ id, label, read }));
