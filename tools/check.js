import assert from 'node:assert/strict';
import { product } from '../domain/product.js';
import { verify } from './usage-check.js';
import { speakerListening } from '../domain/speaker-listening.js';
import { scaleProgram } from '../domain/speaker-certification.js';
const id = process.argv[2];
const views = id ? product.views.filter(view => view.id === id) : product.views.filter(view => !view.id.startsWith('speaker-'));
assert.ok(views.length, `Unknown workflow: ${id}`);
for (const view of views) {
    const report = verify(product, view);
    assert.ok(report.art?.svg || report.art?.rgba?.length || report.files?.length || report.rows?.length, `${view.id} has no output`);
    console.log(`${view.id} | ${(report.metrics ?? []).map(([label, value]) => `${label}=${value}`).join(' | ')}`);
}
assert.throws(() => product.load({ version: -1 }));
const speakerSource = product.speakerSample();
const speaker = product.load(speakerSource);
assert.equal(speaker.passed, true);
assert.equal(speaker.signed, 0.75);
assert.deepEqual(speaker.rows.map(row => [row.limit, row.peak, row.at]), [[0.5, 0.375, 1], [0.75, 0.75, 2], [1, 1.25, 2]]);
const listening = speakerListening(speaker.spec, speaker.model, { samples: [1, 1], signedLimit: speaker.signed, pressureLimit: speaker.spec.pressureLimit });
assert.deepEqual(listening.left, [0.375, 0.375, 0, -0.375]);
assert.deepEqual(listening.right, [0.375, 0.65625, 0.375, -0.375]);
assert.deepEqual(scaleProgram([1.2, -0.9], speaker.signed).program, [0.75, -0.5625]);
const speakerViews = product.views.filter(view => view.id.startsWith('speaker-'));
for (const view of speakerViews.filter(view => view.id === id || !id)) {
    const report = verify(product, view);
    assert.ok(report.art?.svg || report.files?.length || report.rows?.length, `${view.id} has no output`);
    console.log(`${view.id} | ${(report.metrics ?? []).map(([label, value]) => `${label}=${value}`).join(' | ')}`);
}
const listeningView = product.views.find(view => view.id === 'speaker-listening').read(speaker);
assert.equal(new DataView(listeningView.files[0].body).getUint16(22, true), 2);
const failedSource = { ...speakerSource, segments: speakerSource.segments.map((segment, i) => i === 2 ? { ...segment, pressure: [0.25, -0.125, -0.625, 0] } : segment) };
assert.equal(product.load(failedSource).stop, true);
const overloadSource = { ...speakerSource, segments: speakerSource.segments.map((segment, i) => i === 1 ? { ...segment, pressure: [0.25, 1.000001, 0.5, -0.25] } : segment) };
assert.equal(product.load(overloadSource).checks[1].passed, false);
