import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
    acceptanceOrder,
    deadlineThreeOrder,
    runAcceptance,
    swappedTable,
} from './safe-switch-scenarios.js';
import {
    decodeStereoPcm16,
    solveSafeSchedule,
    verifyReceivedTable,
} from '../domain/safe-switch.js';

const summary = await runAcceptance();

// 1. The optimizer must choose P1@3 and P2@4, completing at sample 4.
const solution = solveSafeSchedule(acceptanceOrder);
assert.equal(solution.status, 'safe');
assert.deepEqual(
    solution.table.events.map(event => [event.processorId, event.sample]),
    [['P1', 3], ['P2', 4]],
);
assert.equal(solution.table.completionSample, 4);
assert.equal(solution.table.listeningLength, 7);
assert.equal(solution.protection.protectionGain, 1);

const right = solution.channels.right;
assert.deepEqual(right.map(value => Number(value.toFixed(12))), [0, 0, 0, -0.25, -0.25, 0, 0.1875]);
assert.equal(solution.safety.safe, true);
assert.equal(solution.safety.maxAdjacentDifference, 0.25);

// 2. The delivered PCM16 WAV contains the expected integer samples and silent left channel.
const previewBytes = await readFile(summary.paths.preview);
const previewView = new DataView(previewBytes.buffer, previewBytes.byteOffset, previewBytes.byteLength);
assert.equal(previewView.getUint16(22, true), 2);
assert.equal(previewView.getUint32(24, true), 48000);
assert.equal(previewView.getUint32(40, true), 7 * 4);
for (const n of [0, 1, 2, 3, 4, 5, 6]) {
    assert.equal(previewView.getInt16(44 + n * 4, true), 0, `left sample ${n}`);
}
assert.equal(previewView.getInt16(44 + 3 * 4 + 2, true), -8192);
assert.equal(previewView.getInt16(44 + 4 * 4 + 2, true), -8192);
assert.equal(previewView.getInt16(44 + 6 * 4 + 2, true), 6144);
const decodedPreview = decodeStereoPcm16(previewBytes.buffer);
assert.equal(decodedPreview.frameCount, 7);
assert.ok(Math.abs(decodedPreview.right[3] - (-8192 / 32767)) < 1e-12);
assert.ok(Math.abs(decodedPreview.right[6] - (6144 / 32767)) < 1e-12);

// 3. Reopening the swapped received table must report the first jump violation at sample 4.
const swapped = verifyReceivedTable(acceptanceOrder, swappedTable);
assert.equal(swapped.status, 'limit-exceeded');
assert.equal(swapped.valid, false);
assert.deepEqual(swapped.firstViolation, {
    sample: 4,
    kind: 'adjacent-difference',
    channel: 'right',
    value: 0.375,
    limit: 0.3125,
    excess: 0.0625,
});
assert.deepEqual(
    swapped.table.events.map(event => [event.processorId, event.sample]),
    [['P2', 3], ['P1', 4]],
);
assert.deepEqual(
    swapped.channels.right.map(value => Number(value.toFixed(12))),
    [0, 0, 0, 0.125, -0.25, 0, 0.1875],
);

// Verification must not re-time a received table, even if rows are not chronologically ordered.
const unorderedSwapped = {
    ...swappedTable,
    events: [...swappedTable.events].reverse(),
};
const unorderedReport = verifyReceivedTable(acceptanceOrder, unorderedSwapped);
assert.equal(unorderedReport.status, 'limit-exceeded');
assert.deepEqual(
    unorderedReport.table.events.map(event => [event.processorId, event.sample]),
    [['P2', 3], ['P1', 4]],
);
assert.equal(unorderedReport.safety.firstViolation.sample, 4);

// 4. Advancing the deadline to sample 3 leaves no legal safe table; fall back to old-only audio.
const deadlineThree = solveSafeSchedule(deadlineThreeOrder, { includeAttempts: true });
assert.equal(deadlineThree.status, 'no-safe-schedule');
assert.deepEqual(deadlineThree.search.allowedSlots, [2, 3]);
assert.equal(deadlineThree.search.candidateCount, 2);
assert.equal(deadlineThree.search.attempts[0].right.firstViolation.sample, 2);
assert.equal(deadlineThree.search.attempts[1].right.firstViolation.sample, 2);
assert.equal(deadlineThree.fallback.table.eventCount, 0);
assert.deepEqual(
    deadlineThree.fallback.channels.right.map(value => Number(value.toFixed(12))),
    [0, 0, 0, 0, 0, 0, 0],
);
assert.equal(deadlineThree.fallback.safety.safe, true);

const fallbackBytes = await readFile(summary.paths.oldOnlyFallback);
const fallbackView = new DataView(fallbackBytes.buffer, fallbackBytes.byteOffset, fallbackBytes.byteLength);
assert.equal(fallbackView.getUint32(40, true), 7 * 4);
for (let n = 0; n < 7; n += 1) {
    assert.equal(fallbackView.getInt16(44 + n * 4, true), 0);
    assert.equal(fallbackView.getInt16(46 + n * 4, true), 0);
}

console.log('safe-switch acceptance checks passed');
console.log(`- optimal table: P1@3, P2@4; completion=4; length=7; gain=${solution.protection.protectionGain}`);
console.log('- swapped table: first violation sample 4 adjacent-difference 0.375 > 0.3125');
console.log('- deadline=3: no safe table; old-only fallback WAV written');
console.log(`- artifacts: ${summary.outDir}`);
