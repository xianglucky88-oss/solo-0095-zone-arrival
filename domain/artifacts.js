import { jsonFile } from './format.js';
import { wav } from './wav.js';
export function calibrationFile(spec, plan) { return jsonFile('zone-calibration', { version: 1, sampleRate: spec.rate, targetSample: plan.target, zones: plan.rows }, '下载分区校准表'); }
export function audioFile(spec, mix) { return { name: 'zone-comparison.wav', body: wav(mix.before, mix.after, spec.rate), type: 'audio/wav', label: '下载 WAV（左原始／右校准）' }; }

// 多驱动分频极性试音产物。
export function trialTableFile(spec, plan) {
    return jsonFile('polarity-trial-table', {
        version: 1, sampleRate: spec.rate, sessionZero: spec.zero,
        feasible: plan.feasible,
        cabinets: spec.cabinets.map((cabinet, i) => ({
            name: cabinet.name, reference: cabinet.reference, delay: cabinet.delay,
            predictedOriginal: plan.original.signs[i] > 0 ? '原接线' : '翻相',
            rewiredAudition: plan.feasible ? (plan.selected.signs[i] > 0 ? '原接线' : '翻相') : '无解·只听原接线',
        })),
        windows: plan.selected.windows.map(row => ({ name: row.name, start: row.start, end: row.end, floor: row.floor, rms: row.rms, ratio: row.ratio })),
        ranking: plan.options.map(option => ({ signs: option.signs, flips: option.flips, worstRatio: option.worstRatio, feasible: option.feasible })),
    }, '下载试拨表 JSON');
}

export function trialAudioFile(spec, mixes) {
    return { name: 'polarity-trial.wav', body: wav(mixes.original, mixes.rewired, spec.rate), type: 'audio/wav', label: '下载试听 WAV（左预测原接线／右改线）' };
}

// 无解只听原接线：左右同为预测原接线。
export function noSolutionAudioFile(spec, mixes) {
    return { name: 'polarity-original-only.wav', body: wav(mixes.original, mixes.original, spec.rate), type: 'audio/wav', label: '无解·下载原接线试听 WAV' };
}

export function signedAudioFile(spec, signed) {
    return { name: `polarity-signed-${signed.recordingId}.wav`, body: wav(signed.left, signed.right, spec.rate), type: 'audio/wav', label: '下载签单 WAV（左预测原接线／右现场声）' };
}

export function signOffFile(spec, state, report) {
    const batch = state.batch;
    return jsonFile(`polarity-signoff-${batch.id}`, {
        version: 1, batchId: batch.id, startedAt: batch.startedAt, recordingId: batch.signed.recordingId,
        signedAt: batch.signed.signedAt, sessionZero: spec.zero, origin: batch.signed.origin,
        signs: batch.signs, tolerance: spec.tolerance,
        windows: report.windows.map(row => ({ name: row.name, floor: row.floor, predicted: row.predicted, measured: row.measured, error: row.error })),
        checks: report.checks,
    }, '下载签单 JSON');
}
