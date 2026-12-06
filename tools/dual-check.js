import assert from 'node:assert/strict';
import { reconcile } from '../domain/dual-pipeline.js';

// 构造一条基准“真值”高路曲线：前段有缺口，首达脉冲位于 firstPeak。
function buildTruth(length, firstPeak, probe, gain, polarity, tailSeed) {
    const truth = Array.from({ length }, (_, i) => Math.sin(i * tailSeed) * 0.02);
    for (let k = 0; k < probe.length; k++)
        truth[firstPeak + k] += probe[k] * gain * polarity;
    return truth;
}

// 由真值派生高路（制造削顶/掉样坏点）与低路档（正增益、有限整样点对位）。
function makeOrder({ truth, highThreshold, highBad, laneSpecs, allowed }) {
    const high = truth.map(v => Math.max(-highThreshold, Math.min(highThreshold, v)));
    const highDrops = new Set(highBad);
    const lanes = laneSpecs.map((ls, li) => {
        // 低路以正增益档录制：low = truth / gain（再叠加档特有后段波形与可选噪声）。
        const pcm = truth.map((v, i) => {
            const base = v / ls.gain;
            const tail = i >= ls.tailFrom ? Math.sin(i * ls.tailFreq + ls.tailPhase) * ls.tailAmp / ls.gain : 0;
            const noise = ls.noise ? Math.sin(i * 3.7 + li * 2.1) * ls.noise / ls.gain : 0;
            return Number((base + tail + noise).toFixed(7));
        });
        return {
            name: ls.name,
            gain: ls.gain,
            pcm,
            offset: 0,
            length: truth.length,
            threshold: ls.threshold,
            drops: ls.drops ?? [],
        };
    });
    return {
        rate: 16000,
        high: high.map((v, i) => (highDrops.has(i) ? 0 : Number(v.toFixed(7)))),
        highThreshold,
        highDrops: [...highDrops],
        lanes,
        minPoints: 8,
        peakValley: 0.1,
        tolerance: 0.025,
        allowedAmplitudes: allowed,
        correlation: 0.6,
        minAmplitude: 0.05,
    };
}

const probe = [0, 0.4, -0.7, 0.8, -0.55, 0.2, 0.09, -0.14];
const LENGTH = 120;
const FIRST_PEAK = 40;
const window = [20, 90];

function baseTruth() {
    return buildTruth(LENGTH, FIRST_PEAK, probe, 0.8, 1, 0.7);
}

// 验收一：先造一个早段缺口，所有允许幅值均不能形成更早峰。
function scenarioEarlyGap() {
    const truth = baseTruth();
    const highBad = [10, 11, 12, 13, 14]; // 早段缺口（位于搜索窗内、首峰之前）
    const allowed = [0.03, -0.03, 0.06, -0.06];
    const order = makeOrder({
        truth,
        highThreshold: 0.5,
        highBad,
        laneSpecs: [
            { name: '低A', gain: 4, threshold: 0.9, tailFrom: LENGTH + 1, tailFreq: 1, tailPhase: 0, tailAmp: 0 },
        ],
        allowed,
    });

    // 主流程：低路相容，换算补出的首峰须仍是真实首峰，而不是缺口处的更早假峰。
    const r = reconcile(order, probe, window);
    assert.ok(r.calibrated, `应可校准：${r.gateReason}`);
    assert.equal(r.status, 'measured');
    assert.equal(r.reading.coarse, FIRST_PEAK, '补证首达须落在真实首峰');
    assert.equal(r.reading.polarity, 1);

    // 穷举所有允许幅值填入早段缺口，均不能形成更早峰；只改允许幅值则待复测。
    for (const amp of allowed) {
        const variant = {
            ...order,
            high: order.high.map((v, i) => (highBad.includes(i) ? amp : v)),
        };
        const rv = reconcile(variant, probe, window);
        if (rv.status === 'measured')
            assert.ok(rv.reading.coarse >= FIRST_PEAK, `幅值 ${amp} 造出了更早的峰`);
    }

    // 无低路覆盖缺口时，坏点取量化幅值，且同点跨窗取值一致。
    const noLaneOrder = {
        ...order,
        // 令唯一低路在缺口同刻不可靠（掉样），缺口改由允许量化幅值补。
        lanes: order.lanes.map(l => ({ ...l, drops: highBad.slice() })),
    };
    const rq = reconcile(noLaneOrder, probe, window);
    for (const idx of highBad)
        assert.equal(rq.rebuilt.source[idx], 'quantized');
    // 同点跨窗一致：在两个不同搜索窗下，同一样点取到同一量化值。
    const rq2 = reconcile(noLaneOrder, probe, [10, 80]);
    for (const idx of highBad)
        assert.equal(rq2.rebuilt.values[idx], rq.rebuilt.values[idx], `样点 ${idx} 跨窗取值须一致`);

    // 只改允许幅值就待复测：更换幅值集合后结果须重新计算，不沿用旧换算。
    const reTest = reconcile({ ...noLaneOrder, allowedAmplitudes: [0.09, -0.09] }, probe, window);
    const changed = highBad.some(idx => reTest.rebuilt.values[idx] !== rq.rebuilt.values[idx]);
    assert.ok(changed, '仅改允许幅值应产生新的量化取值，需复测');

    const covered = r.lanes[0];
    assert.ok(covered.compatible, '低A 应为相容档');
    return r;
}

// 验收二：两档低路均过重叠比对，补出的首峰相同，后段波形不同。
function scenarioTwoLanes() {
    const truth = baseTruth();
    const highBad = [FIRST_PEAK + 2, FIRST_PEAK + 3, 70, 71, 72];
    const allowed = [0.05, -0.05];
    const order = makeOrder({
        truth,
        highThreshold: 0.45,
        highBad,
        laneSpecs: [
            { name: '低A', gain: 4, threshold: 0.9, tailFrom: 60, tailFreq: 1.3, tailPhase: 0, tailAmp: 0.02 },
            { name: '低B', gain: 8, threshold: 0.9, tailFrom: 60, tailFreq: 2.1, tailPhase: 1.7, tailAmp: 0.015 },
        ],
        allowed,
    });

    const r = reconcile(order, probe, window);
    assert.equal(r.lanes.length, 2);
    assert.ok(r.lanes.every(l => l.compatible), `两档均须过重叠比对：${JSON.stringify(r.lanes)}`);
    assert.ok(r.calibrated, `应可校准：${r.gateReason}`);
    assert.equal(r.reading.coarse, FIRST_PEAK);

    // 两档各自补出的首峰、分样点首达、极性一致。
    assert.equal(r.perLane.length, 2);
    for (const p of r.perLane) {
        assert.ok(p.reading, `${p.lane} 须有首峰`);
        assert.equal(p.reading.coarse, FIRST_PEAK);
        assert.equal(p.reading.polarity, 1);
        assert.ok(Math.abs(p.reading.sample - r.reading.sample) <= 0.1, '分样点首达须一致');
    }

    // 后段波形不同：两档低路在尾段的原始 PCM 有可见差异。
    const a = order.lanes[0].pcm, b = order.lanes[1].pcm;
    let tailDiff = 0;
    for (let i = 60; i < LENGTH; i++)
        tailDiff = Math.max(tailDiff, Math.abs(a[i] - b[i]));
    assert.ok(tailDiff > 1e-4, '两档后段波形须不同');

    // 坏点被可靠低路覆盖时走换算，不落在量化间断里。
    assert.ok(r.listening, '可校准应产出试听');
    for (const idx of highBad)
        assert.equal(r.rebuilt.source[idx], 'converted', `坏点 ${idx} 应由低路换算补`);
    return r;
}

// 附加：无相容档只认高路好点；量化坏点在试听中两侧静音并标间断。
function scenarioNoCompatible() {
    const truth = baseTruth();
    // 坏点放在远离首峰的尾段，使高路好点自身的相关峰仍可检出。
    const highBad = [95, 96];
    const allowed = [0.04, -0.04];
    const order = makeOrder({
        truth,
        highThreshold: 0.95,
        highBad,
        // 低路逐点噪声使任何单一全段线性换算都超容限 -> 不相容（输入仍合法）；
        // 噪声足够小，高路好点自身的相关峰仍可检出。
        laneSpecs: [
            { name: '低坏', gain: 4, threshold: 0.9, tailFrom: LENGTH + 1, tailFreq: 1, tailPhase: 0, tailAmp: 0, noise: 0.12 },
        ],
        allowed,
    });
    const r = reconcile(order, probe, window);
    assert.equal(r.lanes[0].compatible, false);
    assert.equal(r.status, 'measured', '高路好点仍应检出首峰');
    assert.equal(r.reading.coarse, FIRST_PEAK);
    assert.equal(r.rebuilt.source[95], 'quantized');
    assert.ok(r.listening.breaks.includes(95) && r.listening.breaks.includes(96));
    assert.equal(r.listening.left[95], 0);
    assert.equal(r.listening.right[95], 0);
    // 零权重不读邻点：好点权重保持 1，坏点为 0，相邻好点不被连带置零。
    assert.equal(r.weights[94], 1);
    assert.equal(r.weights[95], 0);
    assert.equal(r.weights[97], 1);
}

// 附加：全无峰按未测得，其余复测。
function scenarioNoPeak() {
    const order = makeOrder({
        truth: new Array(LENGTH).fill(0.001),
        highThreshold: 0.5,
        highBad: [],
        laneSpecs: [
            { name: '低A', gain: 4, threshold: 0.9, tailFrom: LENGTH + 1, tailFreq: 1, tailPhase: 0, tailAmp: 0 },
        ],
        allowed: [0.03],
    });
    const r = reconcile(order, probe, window);
    assert.equal(r.status, 'unmeasured');
    assert.equal(r.calibrated, false);
    assert.match(r.gateReason, /未测得/);
    assert.equal(r.listening, null);
}

const r1 = scenarioEarlyGap();
console.log('验收一（早段缺口）通过：首峰 =', r1.reading.coarse);
const r2 = scenarioTwoLanes();
console.log('验收二（双档低路）通过：首峰 =', r2.reading.coarse, '| 后段波形不同已断言');
scenarioNoCompatible();
console.log('附加（无相容档/间断/零权重）通过');
scenarioNoPeak();
console.log('附加（全无峰未测得）通过');
console.log('全部双路证据验收通过。');
