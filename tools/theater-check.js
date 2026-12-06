import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { buildTheaterReport } from '../domain/theater-report.js';
import { solveSharedCompensation, fmt } from '../domain/shared-plan.js';
import { theaterWorkOrder } from '../domain/theater-case.js';

// 供 tools/check.js 复用：运行全部验收断言，失败即抛出。
export function theaterAcceptance() {
    const report = buildTheaterReport();
    for (const check of report.checks) {
        assert.ok(check.pass, `验收项失败【${check.label}】期望 ${check.expected}，实际 ${check.actual}`);
    }

    const sol = report.solution;
    assert.equal(sol.status, 'ready');
    // 3 个迟后档、档位数 2×4×2 = 16 个组合；含迟后一格 −0.2 的 8 个组合
    // 都会在两点直达窗内造成非零变化（容差 0），全部不可行。
    assert.equal(sol.candidates.length, 16);
    assert.equal(sol.ranking.length, 6);
    assert.equal(sol.ranking[0].order, sol.best.order);
    assert.ok(sol.candidates
        .filter(c => c.choices.some(ch => ch.delay === 1 && ch.coefficient === -0.2))
        .every(c => !c.windowOk && !c.feasible));
    // 最优唯一：第二名最坏能量严格更大。
    assert.ok(sol.ranking[1].worstEnergy > sol.ranking[0].worstEnergy);

    // 边界：一席无首达 → 补录、停签，不产出补偿档。
    const blocked = solveSharedCompensation({
        ...theaterWorkOrder(),
        seats: [{ id: 'C', name: '丙席', response: [0, 0, 0, 0, 0], end: 4 }],
    });
    assert.equal(blocked.status, 'blocked');
    assert.equal(blocked.reason, 'missing-first-arrival');
    assert.match(blocked.message, /补录/);
    assert.match(blocked.message, /停签/);

    // 边界：预算为 0 时只能全零档（零档组合恒满足直达窗）。
    const zeroBudget = solveSharedCompensation({ ...theaterWorkOrder(), budget: 0 });
    assert.equal(zeroBudget.status, 'ready');
    assert.equal(zeroBudget.best.totalAbs, 0);
    assert.ok(zeroBudget.best.choices.every(ch => ch.coefficient === 0));

    return report;
}

function channelLine(label, channel) {
    const samples = channel.before ?? channel;
    const text = samples.map(v => fmt(v, 4)).join(', ');
    return `  ${label}（${samples.length} 样点）：[${text}]`;
}

function printReport(report) {
    const order = theaterWorkOrder();
    const sol = report.solution;
    const coeff = d => sol.best.choices.find(c => c.delay === d).coefficient;
    console.log('');
    console.log('================ 剧场同箱共用反射补偿 · 验收核对 ================');
    console.log(`采样率 ${order.rate} Hz｜直达门槛 ${order.threshold}｜直达窗 ${order.directWindow} 点｜容差 ${order.tolerance}｜附加预算 ${order.budget}`);
    for (const rep of sol.seats) {
        const fa = rep.firstArrival;
        console.log(`【${rep.name}】原首达：第 ${fa.sample} 样点，${fa.polarity < 0 ? '反相' : '正相'}（幅度 ${fmt(fa.amplitude, 4)}）`);
        console.log(`  原反射能量（窗后平方和，补偿前）= ${fmt(rep.originalEnergy, 6)}`);
        console.log(`  反射能量（选定档后窗后全尾，含新增尾响）= ${fmt(rep.energy, 6)}`);
        console.log(`  窗后尾样点：${rep.tail.map(p => `第${p.sample}点=${fmt(p.value, 4)}`).join('，')}`);
        console.log(`  新增晚响：${rep.newLateEchoes.length
            ? rep.newLateEchoes.map(e => `第 ${e.sample} 样点 ${e.value < 0 ? '−' : '+'}${fmt(Math.abs(e.value), 4)}`).join('；')
            : '无'}`);
    }
    console.log('----------------------------------------------------------------');
    console.log(`共用补偿档（全席同一档，c[0]=1）：迟后 1 格 = ${coeff(1)}，迟后 2 格 = ${coeff(2)}，迟后 4 格 = ${coeff(4)}`);
    console.log(`实际最大迟后 = ${sol.best.actualMaxDelay} 样点；附加绝对值总和 = ${fmt(sol.best.totalAbs, 4)} ≤ 预算 ${order.budget}`);
    console.log(`最坏席能量 = ${fmt(sol.objective.worstEnergy, 6)}（甲 ${fmt(sol.seats[0].energy, 6)} / 乙 ${fmt(sol.seats[1].energy, 6)}）`);
    console.log('候选排序（可行档，字典序：最坏能量→附加总和→工单档序）：');
    for (const [i, c] of sol.ranking.entries()) {
        const tag = c.order === sol.best.order ? '★ 选定' : `第 ${i + 1} 名`;
        console.log(`  ${tag} 工单序#${c.order}：1格=${c.choices[0].coefficient}，2格=${c.choices[1].coefficient}，4格=${c.choices[2].coefficient}`
            + `｜附加 ${fmt(c.totalAbs, 2)}｜最坏能量 ${fmt(c.worstEnergy, 6)}`);
    }
    console.log('----------------------------------------------------------------');
    console.log(`三样点节目 [1,0,1] 试听核对（节目：${report.program.name}；共用保护增益 g=${fmt(report.audition.A.gain, 4)}）`);
    for (const seatId of ['A', 'B']) {
        const aud = report.audition[seatId];
        const name = order.seats.find(s => s.id === seatId).name;
        console.log(`【${name}】`);
        console.log(channelLine('原响应声道', aud.before));
        console.log(`  原声道相叠点：${report.overlaps[seatId].before.map(p => `第${p.sample}样点=${fmt(p.value, 4)}`).join('；') || '无'}；尾长 ${aud.lengthBefore}（末非零第 ${aud.lastBefore}）`);
        console.log(channelLine('改响应声道', aud.after));
        console.log(`  改声道相叠点：${report.overlaps[seatId].after.map(p => `第${p.sample}样点=${fmt(p.value, 4)}`).join('；') || '无'}；尾长 ${aud.lengthAfter}（末非零第 ${aud.lastAfter}）`);
    }
    console.log('----------------------------------------------------------------');
    for (const c of report.checks) {
        console.log(`${c.pass ? '✓' : '✗'} ${c.label}｜期望 ${c.expected}｜实际 ${c.actual}`);
    }
    console.log(`================ 验收通过 ${report.summary.pass}/${report.summary.total} 项 ================`);
}

const invokedDirectly = process.argv[1]
    && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (invokedDirectly) {
    const report = theaterAcceptance();
    printReport(report);
}
