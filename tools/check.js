import assert from 'node:assert/strict';
import { product } from '../domain/product.js';
import { verify } from './usage-check.js';
import { dispatchBatch, captureRecording, signOff, reselectBatch, rollbackBatch, delayChanged } from '../domain/audition-batch.js';
import { verifyRecording } from '../domain/audition-verify.js';

const id = process.argv[2];
const views = id ? product.views.filter(view => view.id === id) : product.views;
assert.ok(views.length, `Unknown workflow: ${id}`);
for (const view of views) {
    const report = verify(product, view);
    assert.ok(report.art?.svg || report.art?.rgba?.length, `${view.id} has no output`);
    console.log(`${view.id} | ${report.metrics.map(([label, value]) => `${label}=${value}`).join(' | ')}`);
}
assert.throws(() => product.load({ version: -1 }));

// 多驱动分频极性试音：择优、批次归属与签单核验。
let tick = 1000;
const loaded = product.load(product.sample(), () => tick);
if (loaded.audition) {
    const { spec, plan } = loaded.audition;
    const state = loaded.audition.state;
    assert.equal(plan.feasible, true);
    assert.deepEqual(plan.selected.signs, [1, -1, 1, 1]);
    assert.equal(plan.selected.flips, 1);
    assert.ok(plan.original.windows[0].rms < spec.windows[0].floor);
    assert.ok(plan.selected.windows.every(row => row.rms >= row.floor));

    // 试音视图在无批次和有批次两种会话态下都要有图可看。
    const auditionState = { audition: state };
    for (const view of product.views.filter(view => view.id.startsWith('audition-'))) {
        const empty = view.read(loaded, { audition: null });
        assert.ok(empty.art?.svg, `${view.id} needs pre-batch output`);
        const live = view.read(loaded, auditionState);
        assert.ok(live.art?.svg, `${view.id} needs batch output`);
    }

    const batch = state.batch;
    assert.equal(batch.id, 'B1');
    assert.equal(plan.options[batch.selectedIndex].signs.join(','), plan.selected.signs.join(','));
    tick = 2000;
    const good = { signs: plan.selected.signs, origin: spec.zero, pcm: plan.selected.pcm.map((v, i) => v * (1 + .004 * Math.sin(i / 3))) };
    const recording = captureRecording(state, plan, good);
    assert.equal(recording.batchId, 'B1');
    assert.equal(verifyRecording(spec, plan, recording).passed, true);
    const signed = signOff(state, spec, plan);
    assert.ok(signed.signedAt >= batch.startedAt);

    // 旧录不归属新批：重选即撤签单和现场试听。
    tick = 3000;
    const next = reselectBatch(state, 0);
    assert.equal(next.id, 'B2');
    assert.equal(next.recordings.length, 0);
    assert.equal(next.signed, null);
    assert.equal(state.history.length, 1);
    assert.equal(state.history[0].signed !== null, true);

    // 采集时点早于本批开始的实录被拒收。
    tick = 2500;
    assert.throws(() => captureRecording(state, plan, good));
    tick = 4000;
    assert.equal(captureRecording(state, plan, good).batchId, 'B2');

    // 回拨与改延时都另起批次并保留历史。
    tick = 5000;
    assert.equal(rollbackBatch(state).selectedIndex, 0);
    tick = 6000;
    assert.equal(delayChanged(state).id, 'B4');
    assert.equal(state.history.length, 3);

    // 无解只听原接线。
    const noSolveSource = product.sample();
    noSolveSource.audition.windows[0].minRms = .9;
    const noSolve = product.load(noSolveSource, () => tick).audition;
    assert.equal(noSolve.plan.feasible, false);
    assert.equal(noSolve.plan.selected, noSolve.plan.original);
    assert.equal(noSolve.mixes.rewiredAvailable, false);

    // 签单 WAV 为立体声：左预测原接线、右现场声，共用保护增益。
    const wavState = loaded.audition.state;
    const wavBatch = dispatchBatch(wavState);
    tick = 9000;
    captureRecording(wavState, plan, good);
    signOff(wavState, spec, plan);
    const signedView = product.views.find(view => view.id === 'audition-signed');
    const signedReport = signedView.read(loaded, { audition: wavState });
    assert.equal(signedReport.files.length, 1);
    assert.equal(new DataView(signedReport.files[0].body).getUint16(22, true), 2);
    assert.ok(wavBatch.signed !== null);

    // 试拨表 JSON 含逐箱预测原接线与改线试听。
    const trialView = product.views.find(view => view.id === 'audition-trial');
    const trialReport = trialView.read(loaded, { audition: wavState });
    const table = JSON.parse(trialReport.files.find(file => file.name.endsWith('.json')).body);
    assert.equal(table.cabinets.length, spec.cabinets.length);
    assert.equal(table.feasible, true);
}
console.log('audition lifecycle checks passed');
