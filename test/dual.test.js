import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runDualAcceptance } from '../tools/dual-check.js';
import { dualProduct } from '../domain/product.js';
import { dualSample } from '../domain/dual-sample.js';
import { dualInput, measureTake } from '../domain/dual-input.js';
import { seatFirstArrival } from '../domain/first-arrival.js';

// 题面验收场景的完整断言集中在 tools/dual-check.js，这里以测试运行器再跑一遍。
test('双试声总线签档题面验收（17 组）', () => {
    runDualAcceptance();
});

test('仅给 PCM 的试声沿用原相关门槛、峰形与亚样点峰位链', () => {
    const doc = dualSample();
    const spec = dualInput(doc);
    // 取甲首录 PCM（含第 2 样点孤立峰），去掉证据字段后走实测链。
    const rawTake = doc.buses[0].seats[0].takes[0];
    const pcmOnly = { index: 0, zero: 0, tolerance: 0.25, pcm: rawTake.pcm, evidence: null };
    const measured = measureTake(spec, pcmOnly);
    assert.ok(measured.reading, '应检出合格峰');
    assert.equal(measured.reading.polarity, 1);
    assert.ok(measured.support, '应产出传播坐标支持区间');
    // 合成探针放在 4.25 附近，原链最早合格峰落在第 4 整数峰且细化值邻近。
    assert.equal(measured.reading.coarse, 4);
    assert.ok(Math.abs(measured.support.propagation - 4.25) < 1);
    // 第 2 样点孤立峰不得成为最早合格峰。
    assert.notEqual(measured.reading.coarse, 2);
});

test('两次试声缺一或极性为零时该席退出', () => {
    assert.equal(seatFirstArrival({ takes: [
        { zero: 0, peak: 4.25, polarity: 1, tolerance: 0.25 },
    ] }).status, 'excluded');
    const conflict = seatFirstArrival({ takes: [
        { zero: 0, peak: 4.25, polarity: 1, tolerance: 0.25 },
        { zero: 8, peak: 12.25, polarity: -1, tolerance: 0.25 },
    ] });
    assert.equal(conflict.reason, 'polarity-conflict');
});

test('双产品默认素材可加载且包含 6 个视图与席/试次控件', () => {
    const result = dualProduct.load(dualProduct.sample());
    assert.equal(result.plan.status, 'signed');
    assert.equal(dualProduct.views.length, 6);
    const state = { result, options: {} };
    const controls = dualProduct.controls(state);
    assert.deepEqual(controls.map(c => c.label), ['试听席', '试次']);
    controls[0].run('bing');
    assert.equal(state.options.seat, 'bing');
    controls[1].run('1');
    assert.equal(state.options.take, 1);
});
