// 剧场共享补偿的验收核对报告（纯领域运算，供 Node 检查与页面视图共用）。
// 所有断言式核对项在这里生成；tools/theater-check.js 据此做 node:assert。

import {
    solveSharedCompensation, auditionChannels, overlapPoints,
    detectFirstArrival, fmt,
} from './shared-plan.js';
import { theaterWorkOrder } from './theater-case.js';

const close = (actual, expected, tol = 1e-9) => Number.isFinite(actual) && Math.abs(actual - expected) <= tol;

export function buildTheaterReport(rawWorkOrder = theaterWorkOrder()) {
    const solution = solveSharedCompensation(rawWorkOrder);
    if (solution.status === 'blocked') {
        return {
            solution,
            checks: [{
                id: 'blocked', label: '无首达席位', expected: '补录并停签',
                actual: solution.message, pass: true,
            }],
            summary: { pass: 1, total: 1, allPass: true },
            audition: null, overlaps: null, program: null,
        };
    }

    const { cfg, best, seats } = solution;
    const byId = Object.fromEntries(seats.map(rep => [rep.id, rep]));
    const A = byId.A ?? seats[0];
    const B = byId.B ?? seats[1] ?? seats[0];
    const checks = [];
    const add = (id, label, expected, actual, pass) =>
        checks.push({ id, label, expected, actual: String(actual), pass: Boolean(pass) });

    // —— 首达检测 ——
    add('fa-a-sample', '甲席原首达样点', '第 3 样点', `第 ${A.firstArrival.sample} 样点`,
        A.firstArrival.sample === 3);
    add('fa-a-polarity', '甲席原首达极性', '正相（+）',
        A.firstArrival.polarity === 1 ? '正相（+0.5）' : '反相',
        A.firstArrival.polarity === 1 && close(A.firstArrival.amplitude, 0.5));
    add('fa-b-sample', '乙席原首达样点', '第 4 样点', `第 ${B.firstArrival.sample} 样点`,
        B.firstArrival.sample === 4);
    add('fa-b-polarity', '乙席原首达极性', '反相（−）',
        B.firstArrival.polarity === -1 ? '反相（−0.5）' : '正相',
        B.firstArrival.polarity === -1 && close(B.firstArrival.amplitude, 0.5));

    // —— 共用补偿档选择 ——
    const coefficientAt = delay => best.choices.find(ch => ch.delay === delay)?.coefficient;
    add('plan-d1', '迟后一格所选系数', '零档 0', fmt(coefficientAt(1), 2), coefficientAt(1) === 0);
    add('plan-d2', '迟后两格所选系数', '−0.4', fmt(coefficientAt(2), 2), close(coefficientAt(2), -0.4));
    add('plan-d4', '迟后四格所选系数', '零档 0', fmt(coefficientAt(4), 2), coefficientAt(4) === 0);
    add('plan-max-delay', '实际最大迟后', '2 样点', `${best.actualMaxDelay} 样点`,
        best.actualMaxDelay === 2);
    add('plan-budget', '附加绝对值总和', '0.40 ≤ 预算 0.50',
        `${fmt(best.totalAbs, 2)} / ${fmt(cfg.budget, 2)}`,
        close(best.totalAbs, 0.4) && best.totalAbs <= cfg.budget + 1e-12);
    add('objective-worst', '最优最坏席反射能量', '0.012500', fmt(solution.objective.worstEnergy, 6),
        close(solution.objective.worstEnergy, 0.0125, 1e-9));
    add('energy-a', '甲席窗后全尾反射能量（含新增尾响）', '0.012500', fmt(A.energy, 6),
        close(A.energy, 0.0125, 1e-9));
    add('energy-b', '乙席窗后全尾反射能量（含新增尾响）', '0.008125', fmt(B.energy, 6),
        close(B.energy, 0.008125, 1e-9));
    add('energy-a-original', '甲席原反射能量（补偿前）', '0.062500', fmt(A.originalEnergy, 6),
        close(A.originalEnergy, 0.0625, 1e-9));
    add('energy-b-original', '乙席原反射能量（补偿前）', '0.015625', fmt(B.originalEnergy, 6),
        close(B.originalEnergy, 0.015625, 1e-9));

    // —— 题目点名的尾响与首达保持 ——
    add('new-a-s7', '甲席第 7 样点新增晚响', '−0.1', fmt(A.compensated[7], 4),
        close(A.compensated[7], -0.1, 1e-9));
    add('new-b-s8', '乙席第 8 样点新增晚响', '+0.05', fmt(B.compensated[8], 4),
        close(B.compensated[8], 0.05, 1e-9));
    const faAAfter = detectFirstArrival(A.compensated, cfg.threshold);
    const faBAfter = detectFirstArrival(B.compensated, cfg.threshold);
    add('fa-a-after', '补偿后甲席首达', '仍第 3 样点且正相',
        faAAfter ? `第 ${faAAfter.sample} 样点 ${faAAfter.polarity === 1 ? '正相' : '反相'}` : '无',
        faAAfter?.sample === 3 && faAAfter.polarity === 1);
    add('fa-b-after', '补偿后乙席首达', '仍第 4 样点且反相',
        faBAfter ? `第 ${faBAfter.sample} 样点 ${faBAfter.polarity === -1 ? '反相' : '正相'}` : '无',
        faBAfter?.sample === 4 && faBAfter.polarity === -1);
    add('window-a', '甲席直达窗（第 3–4 样点）逐点变化', '0（容差 0）',
        fmt(A.maxDirectChange, 12), A.maxDirectChange <= cfg.tolerance + 1e-12);
    add('window-b', '乙席直达窗（第 4–5 样点）逐点变化', '0（容差 0）',
        fmt(B.maxDirectChange, 12), B.maxDirectChange <= cfg.tolerance + 1e-12);

    // —— 三样点节目 [1,0,1] 的两试听声道相叠与尾长（两席都核对） ——
    const program = cfg.programs.find(p => p.id === cfg.defaultProgram) ?? cfg.programs[0];
    const seatA = cfg.seats.find(s => s.id === 'A');
    const seatB = cfg.seats.find(s => s.id === 'B');
    const audA = auditionChannels({ program: program.samples, seat: seatA, plan: best });
    const audB = auditionChannels({ program: program.samples, seat: seatB, plan: best });
    const overlapABefore = overlapPoints(program.samples, audA.before, seatA.response);
    const overlapAAfter = overlapPoints(program.samples, audA.after, A.compensated);
    const overlapBBefore = overlapPoints(program.samples, audB.before, seatB.response);
    const overlapBAfter = overlapPoints(program.samples, audB.after, B.compensated);

    add('prog-a-len-before', '甲·原响应声道尾长', '8 样点（末非零第 7）',
        `${audA.lengthBefore} 样点（末非零第 ${audA.lastBefore}）`,
        audA.lengthBefore === 8 && audA.lastBefore === 7);
    add('prog-a-len-after', '甲·改响应声道尾长', '10 样点（末非零第 9）',
        `${audA.lengthAfter} 样点（末非零第 ${audA.lastAfter}）`,
        audA.lengthAfter === 10 && audA.lastAfter === 9);
    add('prog-b-len-before', '乙·原响应声道尾长', '9 样点（末非零第 8）',
        `${audB.lengthBefore} 样点（末非零第 ${audB.lastBefore}）`,
        audB.lengthBefore === 9 && audB.lastBefore === 8);
    add('prog-b-len-after', '乙·改响应声道尾长', '11 样点（末非零第 10）',
        `${audB.lengthAfter} 样点（末非零第 ${audB.lastAfter}）`,
        audB.lengthAfter === 11 && audB.lastAfter === 10);

    add('prog-a-overlap-before5', '甲·原声道第 5 样点相叠（0.25+0.5）', '0.75',
        fmt(audA.before[5], 4), close(audA.before[5], 0.75));
    add('prog-a-overlap-after5', '甲·改声道第 5 样点相叠（0.05+0.5）', '0.55',
        fmt(audA.after[5], 4), close(audA.after[5], 0.55));
    add('prog-a-overlap-after7', '甲·改声道第 7 样点相叠（−0.1+0.05）', '−0.05',
        fmt(audA.after[7], 4), close(audA.after[7], -0.05));
    add('prog-a-tail-after9', '甲·改声道第 9 样点晚响（−0.1 再移 2）', '−0.1',
        fmt(audA.after[9], 4), close(audA.after[9], -0.1));
    add('prog-b-overlap-before6', '乙·原声道第 6 样点相叠（−0.125−0.5）', '−0.625',
        fmt(audB.before[6], 4), close(audB.before[6], -0.625));
    add('prog-b-overlap-after6', '乙·改声道第 6 样点相叠（0.075−0.5）', '−0.425',
        fmt(audB.after[6], 4), close(audB.after[6], -0.425));
    add('prog-b-overlap-after8', '乙·改声道第 8 样点相叠（0.05+0.075）', '+0.125',
        fmt(audB.after[8], 4), close(audB.after[8], 0.125));
    add('prog-b-tail-after10', '乙·改声道第 10 样点晚响（+0.05 再移 2）', '+0.05',
        fmt(audB.after[10], 4), close(audB.after[10], 0.05));
    add('shared-gain', '两试听声道共用保护增益', '1（峰值 0.75 < 0.98）',
        `甲 g=${fmt(audA.gain, 4)}，乙 g=${fmt(audB.gain, 4)}`,
        audA.gain === 1 && audB.gain === 1);

    const allPass = checks.every(c => c.pass);
    return {
        solution,
        checks,
        summary: { pass: checks.filter(c => c.pass).length, total: checks.length, allPass },
        program,
        audition: { A: audA, B: audB },
        overlaps: {
            A: { before: overlapABefore, after: overlapAAfter },
            B: { before: overlapBBefore, after: overlapBAfter },
        },
    };
}
