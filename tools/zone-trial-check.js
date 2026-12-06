import assert from 'node:assert/strict';
import { product } from '../domain/product.js';
import { solveZoneTrial } from '../domain/zone-trial.js';
import { wav } from '../domain/wav.js';

const workOrder = {
    sampleRate: 16000,
    recording: [0, 0.5, 0.75],
    targetPropagationSample: 2,
    gears: [0, 1, 2],
    monitorPeakLimit: 0.9,
    probes: [
        {
            id: 'local-zone',
            role: 'local',
            samples: [1],
            emissionSample: 0,
            delayWindow: [0, 1],
            gainRange: [0.25, 1],
        },
        {
            id: 'other-zone',
            role: 'side',
            samples: [1, 1],
            emissionSample: 1,
            delayWindow: [0, 0],
            gainRange: [0.25, 1],
        },
    ],
};

const strict = solveZoneTrial({ ...workOrder, residualTolerance: 0 });
console.log('容限 0：', JSON.stringify({
    status: strict.status,
    reasons: strict.reasons,
    evidenceCount: strict.evidenceCount,
    local: strict.localAttribution,
    plan: {
        issuedDelay: strict.plan?.issuedDelay,
        safeGears: strict.plan?.safeGears,
        gearChecks: strict.gearChecks.map(({ gear, worstPeak, safe, arrivalDeviation }) =>
            ({ gear, worstPeak, safe, arrivalDeviation })),
    },
    rerouted: strict.rerouted,
    listening: strict.listening ? {
        left: strict.listening.left,
        right: strict.listening.right,
        leftPeak: strict.listening.leftPeak,
        rightPeak: strict.listening.rightPeak,
    } : null,
}, null, 2));

assert.equal(strict.status, 'issued');
assert.equal(strict.evidenceCount, 1);
assert.deepEqual(strict.localAttribution, {
    probeId: 'local-zone',
    emissionSample: 0,
    delaySample: 1,
    arrivalSample: 1,
    polarity: -1,
    gainMagnitude: 0.25,
    signedGain: -0.25,
});
assert.equal(strict.plan.issuedDelay, 2);
assert.deepEqual(strict.plan.safeGears, [2]);
assert.deepEqual(strict.gearChecks.map(check => check.worstPeak), [1, 1, 0.75]);
assert.deepEqual(strict.rerouted, [0, 0.75, 0.75, 0.25]);
assert.deepEqual(strict.listening.left, [0, 0.5, 0.75, 0]);
assert.deepEqual(strict.listening.right, [0, 0.75, 0.75, 0.25]);
assert.ok(strict.listening.rightPeak <= 0.9);
const listeningWav = wav(strict.listening.left, strict.listening.right, workOrder.sampleRate);
const wavView = new DataView(listeningWav);
assert.equal(wavView.getUint16(22, true), 2);
assert.equal(wavView.getUint32(24, true), workOrder.sampleRate);
assert.equal(listeningWav.byteLength, 44 + strict.listening.left.length * 4);

const relaxed = solveZoneTrial({ ...workOrder, residualTolerance: 0.11 });
const sideOnly = relaxed.explanations.find(explanation =>
    explanation.terms.length === 1 && explanation.terms[0].probeId === 'other-zone');
const exactBoth = relaxed.explanations.find(explanation =>
    explanation.terms.length === 2 && explanation.rms < 1e-12);

console.log('容限 0.11：', JSON.stringify({
    status: relaxed.status,
    reasons: relaxed.reasons,
    evidenceCount: relaxed.evidenceCount,
    representative: {
        rms: relaxed.representative?.rms,
        local: relaxed.representative?.terms.find(term => term.role === 'local'),
    },
    sideOnly: sideOnly ? {
        arrivalSample: sideOnly.terms[0].arrivalSample,
        gainMagnitude: sideOnly.terms[0].gainMagnitude,
        rms: sideOnly.rms,
    } : null,
    plan: relaxed.plan,
    listening: relaxed.listening,
}, null, 2));

assert.equal(relaxed.status, 'retest');
assert.ok(relaxed.reasons.includes('local-direct-may-be-absent'));
assert.ok(sideOnly, '旁区单独解释必须作为证据保留');
assert.equal(sideOnly.terms[0].arrivalSample, 1);
assert.equal(sideOnly.terms[0].gainMagnitude, 0.625);
assert.ok(Math.abs(sideOnly.rms - Math.sqrt(0.03125 / 3)) < 1e-12);
assert.ok(sideOnly.rms <= 0.11);
assert.ok(exactBoth, '容限放宽后，原本区反相精确分解仍须保留');
assert.equal(relaxed.representative.rms, 0);
assert.equal(relaxed.representative.terms.find(term => term.role === 'local').arrivalSample, 1);
assert.equal(relaxed.representative.terms.find(term => term.role === 'local').polarity, -1);
assert.equal(relaxed.plan, null);
assert.equal(relaxed.listening, null);

const legacy = product.load(product.sample());
assert.deepEqual(legacy.measured.map(zone => zone.reading.coarse), [21, 52, 77]);
assert.deepEqual(legacy.measured.map(zone => zone.reading.polarity), [1, -1, 1]);
assert.ok(legacy.delay.rows.some(row => row.status === 'outside-budget'));
assert.ok(legacy.mix.after.length > 0);

console.log('zone-trial acceptance and legacy single-probe calibration: OK');
