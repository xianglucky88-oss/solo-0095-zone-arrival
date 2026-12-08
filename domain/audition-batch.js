import { verifyRecording } from './audition-verify.js';

// 试音批次状态。实测归属以批次和采集时点为准；只收本批开始后采集并归属本批的实录，
// 旧录保留在历史里。时钟可注入，默认用单调毫秒时钟。
export function createAuditionState(now = () => Date.now()) {
    return { clock: now, batchSeq: 0, batch: null, history: [] };
}

function ensureOpen(state) {
    if (!state.batch)
        throw new Error('请先生成当前批次，再进行试音操作。');
    return state.batch;
}

// 每次下发生成当前批次；改延时、重选或回拨即撤本批签单和现场试听，旧批进历史。
function supersede(state, reason) {
    if (state.batch)
        state.history.push({ ...state.batch, revokedAt: state.clock(), revokeReason: reason });
}

// 新批次默认采用试拨表择优选中的配置索引。
function openBatch(state, selectedIndex) {
    const id = `B${++state.batchSeq}`;
    state.batch = { id, startedAt: state.clock(), selectedIndex, signs: null, recordings: [], signed: null, revoked: false };
    return state.batch;
}

export function dispatchBatch(state, preferredIndex = 0) {
    supersede(state, state.batch ? '重新下发' : '');
    return openBatch(state, preferredIndex);
}

// 改延时、重选或回拨即撤本批签单和现场试听。
function reopen(state, reason, selectedIndex) {
    const batch = ensureOpen(state);
    supersede(state, reason);
    return openBatch(state, selectedIndex ?? batch.selectedIndex);
}

export function reselectBatch(state, candidateIndex) {
    return reopen(state, '重选极性表', candidateIndex);
}

// 回拨到原接线（枚举中全 +1 的首项）。
export function rollbackBatch(state) {
    return reopen(state, '回拨原接线', 0);
}

// 延时方案变更：撤本批签单和现场试听，另起批次。
export function delayChanged(state) {
    if (!state.batch)
        return null;
    return reopen(state, '改延时');
}

// 只收本批开始后采集并归属本批的实录。
export function captureRecording(state, plan, candidate) {
    const batch = ensureOpen(state);
    const capturedAt = state.clock();
    if (capturedAt < batch.startedAt)
        throw new Error('采集时点早于本批开始，旧录不归属本批。');
    const signs = candidate.signs;
    const recording = { id: `${batch.id}-R${batch.recordings.length + 1}`, batchId: batch.id, capturedAt, origin: candidate.origin, signs: [...signs], pcm: candidate.pcm };
    batch.recordings.push(recording);
    batch.signs = [...signs];
    return recording;
}

export function signOff(state, spec, plan) {
    const batch = ensureOpen(state);
    if (!batch.recordings.length)
        throw new Error('没有归属本批的现场实录，无法签单。');
    const recording = batch.recordings.at(-1);
    const report = verifyRecording(spec, plan, recording);
    if (!report.passed)
        throw new Error(`签单核验未通过：${report.checks.filter(check => !check.passed).map(check => check.label).join('、') || '窗口误差'}。`);
    batch.signed = { recordingId: recording.id, signedAt: state.clock(), report, origin: recording.origin };
    return batch.signed;
}

export function selectable(plan, index) {
    return plan.options[index] ?? null;
}
