import assert from 'node:assert/strict';
import { dualProduct, product } from '../domain/product.js';
import { signPlan, compareGearSequences } from '../domain/bus-plan.js';
import { seatFirstArrival, normalizeTake } from '../domain/first-arrival.js';
import { axisSample, axisIndex } from '../domain/dual-audio.js';
import { dualSample, levelVariant, cancelJiaSupport, polarityConflictVariant, allUnsupported } from '../domain/dual-sample.js';

const approx = (actual, expected, eps = 1e-9) => assert.ok(Math.abs(actual - expected) <= eps, `期望 ${expected}，实际 ${actual}`);
const rangeEq = (actual, expected) => assert.deepEqual(actual.map(v => Number(v.toFixed(10))), expected);

function wavInfo(buffer) {
    const view = new DataView(buffer);
    return {
        channels: view.getUint16(22, true),
        rate: view.getUint32(24, true),
        frames: (buffer.byteLength - 44) / 4,
        left: i => view.getInt16(44 + i * 4, true),
        right: i => view.getInt16(46 + i * 4, true),
    };
}

let checks = 0;
function check(name, fn) {
    fn();
    checks++;
    console.log(`  ✓ ${name}`);
}

export function runDualAcceptance() {
    console.log('dual-bus | 双试声总线签档验收');

    const doc = dualSample();
    const result = dualProduct.load(doc);
    const { plan } = result;

    check('三席两次试声的共同支持范围为 [4,4.5] / [5,5.5] / [6.5,6.5]', () => {
        const byName = Object.fromEntries(result.seats.map(s => [s.name, s.firstArrival]));
        assert.equal(byName['甲'].status, 'ready');
        assert.equal(byName['乙'].status, 'ready');
        assert.equal(byName['丙'].status, 'ready');
        rangeEq(byName['甲'].range, [4, 4.5]);
        rangeEq(byName['乙'].range, [5, 5.5]);
        rangeEq(byName['丙'].range, [6.5, 6.5]);
        assert.equal(byName['甲'].polarity, 1);
        assert.equal(byName['乙'].polarity, 1);
        assert.equal(byName['丙'].polarity, 1);
    });

    check('边界含容差：4.25±0.25 与 6.5±0 端点精确', () => {
        const a = normalizeTake({ zero: 0, peak: 4.25, tolerance: 0.25 });
        assert.equal(a.low, 4); assert.equal(a.high, 4.5);
        const c = normalizeTake({ zero: 8, peak: 14.5, tolerance: 0 });
        assert.equal(c.propagation, 6.5); assert.equal(c.low, 6.5); assert.equal(c.high, 6.5);
        const merged = seatFirstArrival({ takes: [
            { zero: 0, peak: 4.25, polarity: 1, tolerance: 0.25 },
            { zero: 8, peak: 12.25, polarity: 1, tolerance: 0.25 },
        ] });
        rangeEq(merged.range, [4, 4.5]);
    });

    check('共用总线候选档为 1、3，独立总线只可选 0', () => {
        const shared = plan.buses.find(b => b.id === 'shared');
        const solo = plan.buses.find(b => b.id === 'solo');
        assert.deepEqual(shared.candidates, [1, 3]);
        assert.deepEqual(solo.candidates, [0]);
    });

    check('共线拨 1、目标 5.75、最坏残差 0.75、延时和 1', () => {
        assert.equal(plan.status, 'signed');
        assert.equal(plan.assignment.shared, 1);
        assert.equal(plan.assignment.solo, 0);
        assert.equal(plan.buses.find(b => b.id === 'shared').chosen, 1);
        assert.equal(plan.buses.find(b => b.id === 'solo').chosen, 0);
        approx(plan.target, 5.75);
        approx(plan.worstResidual, 0.75);
        assert.equal(plan.delaySum, 1);
        assert.deepEqual(plan.evidenceSpan, [4, 6.5]);
    });

    check('每席首达与拨档后残差范围：甲 [-0.75,-0.25]、乙 [0.25,0.75]、丙 [0,0]', () => {
        const rows = Object.fromEntries(plan.seats.filter(s => s.status === 'ready').map(s => [s.name, s]));
        rangeEq(rows['甲'].firstArrival, [4, 4.5]);
        rangeEq(rows['甲'].residualRange, [-0.75, -0.25]);
        approx(rows['甲'].residualMax, 0.75);
        rangeEq(rows['乙'].residualRange, [0.25, 0.75]);
        approx(rows['乙'].residualMax, 0.75);
        rangeEq(rows['丙'].residualRange, [0.75, 0.75]);
        approx(rows['丙'].residualMax, 0.75);
    });

    check('优化排名中 (共线=1,独立=0) 确为最优，(3,0) 更差', () => {
        const best = plan.ranked[0];
        assert.deepEqual(best.sequence, [1, 0]);
        approx(best.worst, 0.75);
        const other = plan.ranked.find(c => c.assignment.shared === 3);
        assert.ok(other);
        assert.ok(other.worst > 0.75 + 1e-9);
    });

    check('试听甲首录保留第 2 样点孤立峰（左原录 WAV 帧 2）', () => {
        const jia = result.listening.get('jia');
        assert.ok(jia);
        const first = jia.takes[0];
        assert.equal(first.zero, 0);
        assert.equal(jia.gain, 1, '主素材未越上限时共用增益应为 1');
        assert.equal(doc.buses[0].seats[0].takes[0].pcm[1], 0);
        assert.equal(doc.buses[0].seats[0].takes[0].pcm[3], 0);
        approx(first.leftScaled[2], 0.6, 1e-12);
        const wav = wavInfo(first.wav);
        assert.equal(wav.channels, 2);
        assert.equal(wav.rate, 16000);
        assert.equal(wav.left(2), Math.round(0.6 * 32767));
        // 右声道为加档 1 并校正极性后的对照：峰位置整体后移 1 样点
        approx(first.rightScaled[3], first.leftScaled[2], 1e-10);
    });

    check('另一试次在发射前位置切换仍按共用发射轴对齐', () => {
        const jia = result.listening.get('jia');
        const firstDoc = doc.buses[0].seats[0].takes[0];
        const secondDoc = doc.buses[0].seats[0].takes[1];
        const second = jia.takes[1];
        const first = jia.takes[0];
        assert.equal(axisIndex(second, 0), second.zero, '发射时刻 t=0 映射到各自零点');
        assert.equal(axisIndex(firstDoc, 0), firstDoc.zero);
        // 次录零点为 8：发射后时间 -4（发射前 4 样点）对应原录音第 4 样点并原样保留
        assert.equal(axisIndex(secondDoc, -4), 4);
        assert.equal(axisSample(second.pcm, secondDoc, -4), secondDoc.pcm[4]);
        assert.equal(axisSample(first.pcm, firstDoc, -4), 0, '首录无发射前样本，轴对齐处为补零');
        // 两个试次在同一发射轴时刻 t=4.25 都落在传播峰证据上
        assert.equal(axisIndex(secondDoc, 4.25), 12.25);
    });

    check('试听视图支持席/试次切换并产出两路 WAV', () => {
        const view = dualProduct.views.find(v => v.id === 'dual-listening');
        const rep1 = view.read(result, { seat: 'jia', take: 1 });
        assert.ok(rep1.art.svg);
        assert.equal(rep1.files.length, 2);
        assert.match(rep1.metrics.find(([label]) => label === '当前试次')[1], /次录/);
        const rep0 = view.read(result, { seat: 'yi', take: 0 });
        assert.match(rep0.metrics.find(([label]) => label === '当前席')[1], /乙/);
        const exported = dualProduct.views.find(v => v.id === 'dual-export').read(result, {});
        const data = JSON.parse(exported.files[0].body);
        assert.equal(data.targetSample, 5.75);
        assert.equal(data.worstAbsoluteResidual, 0.75);
        assert.equal(data.buses[0].signedGear, 1);
        assert.equal(data.seats.length, 3);
    });

    check('四路共用防过载增益：甲两录同位不同幅且仅首录越限，强弱比例保留', () => {
        const variant = dualProduct.load(levelVariant());
        const jia = variant.listening.get('jia');
        const [t0, t1] = jia.takes;
        assert.ok(t0.rawLeftPeak > 0.98, '首录应越过试听峰值上限');
        assert.ok(t1.rawLeftPeak < 0.98, '次录不应越限');
        assert.ok(jia.gain < 1, '四路共同保护应压低整体增益');
        approx(t0.leftPeak, 0.98, 1e-9);
        const ratioAfter = t1.leftPeak / t0.leftPeak;
        const ratioRaw = t1.rawLeftPeak / t0.rawLeftPeak;
        approx(ratioAfter, ratioRaw, 1e-12);
        approx(ratioAfter, 0.5 / 1.8, 1e-10);
        assert.ok(jia.protectedMaxPeak <= 0.98 + 1e-9);
        const wav = wavInfo(t0.wav);
        assert.ok(Math.abs(wav.left(2) / 32767 - t0.leftScaled[2]) < 1 / 32767);
    });

    check('取消甲的共同支持：仅甲退出，乙丙继续签档', () => {
        const r = dualProduct.load(cancelJiaSupport());
        assert.equal(r.plan.status, 'signed');
        const jia = r.plan.seats.find(s => s.id === 'jia');
        assert.equal(jia.status, 'excluded');
        assert.equal(jia.reason, 'no-common-support');
        assert.equal(r.seats.find(s => s.id === 'jia').firstArrival.status, 'excluded');
        assert.ok(!r.listening.has('jia'));
        assert.ok(r.listening.has('yi') && r.listening.has('bing'));
        const shared = r.plan.buses.find(b => b.id === 'shared');
        assert.equal(shared.chosen, 1, '共线总线仅剩乙，仍签档 1');
        assert.equal(r.plan.assignment.solo, 0);
        approx(r.plan.target, 6.25);
        approx(r.plan.worstResidual, 0.25);
    });

    check('甲两次极性异号时按极性冲突退出', () => {
        const r = dualProduct.load(polarityConflictVariant());
        assert.equal(r.plan.seats.find(s => s.id === 'jia').reason, 'polarity-conflict');
        assert.equal(r.plan.status, 'signed');
        assert.equal(r.plan.assignment.shared, 1);
    });

    check('全部席无共同支持：无可测席则停发并保留测量证据', () => {
        const r = dualProduct.load(allUnsupported());
        assert.equal(r.plan.status, 'halted');
        assert.equal(r.plan.haltReason, 'no-measurable-seats');
        assert.equal(r.listening.size, 0);
        assert.ok(r.seats.every(s => s.firstArrival.status === 'excluded'));
        assert.ok(r.seats.every(s => s.firstArrival.supports.length === 2), '两次试声支持证据仍保留');
        const view = dualProduct.views.find(v => v.id === 'dual-listening');
        const rep = view.read(r, {});
        assert.equal(rep.files.length, 0);
    });

    check('有可测席总线无合法档：全套停发，证据保留（核心规划）', () => {
        const r = signPlan({
            buses: [{ id: 'b', name: '坏总线', gears: [] }],
            seats: [{ id: 's', name: '席', busId: 'b', firstArrival: { status: 'ready', range: [4, 5], polarity: 1 } }],
            budget: 3,
        });
        assert.equal(r.status, 'halted');
        assert.equal(r.haltReason, 'no-legal-gear');
        assert.equal(r.buses[0].status, 'no-legal-gear');
        assert.deepEqual(r.seats[0].firstArrival, [4, 5]);
    });

    check('平手按清单比较档序列：字典序小者优先', () => {
        assert.equal(compareGearSequences([1, 0], [0, 2]), 1);
        assert.equal(compareGearSequences([0, 2], [1, 0]), -1);
        assert.equal(compareGearSequences([1, 3], [1, 3]), 0);
    });

    check('六个双试声视图均可从同一领域结果生成输出', () => {
        for (const view of dualProduct.views) {
            const rep = view.read(result, {});
            assert.ok(rep, `${view.id} 无输出`);
            assert.ok(rep.art?.svg || rep.files?.length, `${view.id} 缺少图形或文件`);
        }
    });

    check('原单次校准链路与既有读数保持不变', () => {
        const original = product.load(product.sample());
        assert.deepEqual(original.measured.map(z => z.reading.coarse), [21, 52, 77]);
        assert.deepEqual(original.measured.map(z => z.reading.polarity), [1, -1, 1]);
        assert.equal(original.delay.rows.at(-1).status, 'outside-budget');
        assert.throws(() => product.load({ version: -1 }));
    });

    console.log(`dual-bus | ${checks} 组验收全部通过`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
    runDualAcceptance();
}
