import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    solveScheduleProof,
    normalizeScheduleCase,
    evaluateAssignment,
    trialScheduleCase,
} from '../domain/schedule-proof.js';
import { runPrescribedChecks } from './schedule-check.js';

test('两条试单的全部样点、冲突来源和选择规则', async () => {
    await runPrescribedChecks({ writeArtifacts: false });
});

test('相同实声结束时按工单顺序比较起播样点元组', () => {
    const input = {
        sampleRate: 8000,
        firstArrivalThreshold: 0.1,
        maskingLimit: 1,
        seatPeakLimit: 10,
        boxSendLimit: 10,
        protectionSamples: 1,
        paths: {
            甲箱: { 甲席: [1], 乙席: [1] },
            乙箱: { 甲席: [1], 乙席: [1, 0, 0, 0, 0] },
        },
        announcements: [
            { id: '甲', program: [0.1], box: '甲箱', seat: '甲席', starts: [1, 0] },
            { id: '乙', program: [0.1], box: '乙箱', seat: '乙席', starts: [0] },
        ],
    };
    const result = solveScheduleProof(input);
    assert.equal(result.ok, true);
    assert.deepEqual(result.selected.starts, [0, 0]);
    assert.equal(result.selected.soundEndExclusive, 5);
});

test('首达未测到时要求补录而不是虚构保护窗', () => {
    const input = trialScheduleCase();
    input.paths.甲箱.甲席 = [0.01, 0.02];
    const result = solveScheduleProof(input);
    assert.equal(result.ok, false);
    assert.equal(result.status, 'rerecord-required');
    assert.ok(result.missingArrivals.some(item => item.box === '甲箱' && item.seat === '甲席'));
});

test('保护窗只计其他公告的有符号合成且边界相等不越限', () => {
    const c = normalizeScheduleCase(trialScheduleCase());
    // 乙在 1 时，乙席保护样点 1 中只有甲的 +0.2；把遮盖上限放到 0.2 即应通过该保护项。
    c.maskingLimit = 0.2;
    const report = evaluateAssignment(c, [0, 1]);
    assert.equal(report.violations.some(v => v.kind === 'masking'), false);
    // 但同一刻乙席样点 1 的全场峰值 0.7 仍超过原席位上限 0.6。
    assert.ok(report.violations.some(v => v.kind === 'seat-peak' && v.sample === 1));
});
