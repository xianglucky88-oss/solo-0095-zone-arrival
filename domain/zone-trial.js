import { peak } from './signal.js';

const RMS_EPS = 1e-12;

function fail(message) {
    throw new Error(message);
}

function isFiniteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value);
}

function requireArray(value, label, maxLength = 65536) {
    if (!Array.isArray(value) || value.length < 1 || value.length > maxLength)
        fail(`${label}须为 1–${maxLength} 项的数组。`);
    return value;
}

function requireInteger(value, min, max, label) {
    if (!Number.isInteger(value) || value < min || value > max)
        fail(`${label}须为 ${min}–${max} 的整数。`);
    return value;
}

function requireUnitNumber(value, label) {
    if (!isFiniteNumber(value) || value < -1 || value > 1)
        fail(`${label}须为 [-1, 1] 内的有限数。`);
    return value;
}

function dot(a, b) {
    return a.reduce((sum, value, i) => sum + value * b[i], 0);
}

function cartesian(groups) {
    return groups.reduce(
        (prefixes, group) => prefixes.flatMap(prefix => group.map(item => [...prefix, item])),
        [[]],
    );
}

function rms(residual) {
    return Math.sqrt(residual.reduce((sum, value) => sum + value * value, 0) / residual.length);
}

function probeColumn(samples, arrival, length) {
    const column = new Array(length).fill(0);
    samples.forEach((value, k) => {
        column[arrival + k] = value;
    });
    return column;
}

function normalizeProbe(rawProbe, index, recordingLength) {
    if (!rawProbe || typeof rawProbe !== 'object')
        fail(`第 ${index + 1} 路探针须为对象。`);

    const id = String(rawProbe.id ?? `probe-${index + 1}`);
    const samples = requireArray(rawProbe.samples ?? rawProbe.probe ?? rawProbe.pcm, `探针 ${id} 波形`, 256)
        .map(value => requireUnitNumber(value, `探针 ${id} 采样`));
    const energy = dot(samples, samples);
    if (energy <= 1e-12)
        fail(`探针 ${id} 能量不足。`);

    const emissionSample = requireInteger(
        rawProbe.emissionSample ?? rawProbe.emission ?? 0,
        0,
        8192,
        `探针 ${id} 发射样点`,
    );

    let delays;
    const window = rawProbe.delayWindow ?? rawProbe.delayRange;
    if (Array.isArray(window) && window.length === 2) {
        const low = requireInteger(window[0], 0, 8192, `探针 ${id} 延迟窗起点`);
        const high = requireInteger(window[1], low, 8192, `探针 ${id} 延迟窗终点`);
        delays = Array.from({ length: high - low + 1 }, (_, i) => low + i);
    } else if (Array.isArray(rawProbe.delayCandidates)) {
        delays = rawProbe.delayCandidates.map((value, i) =>
            requireInteger(value, 0, 8192, `探针 ${id} 候选延迟 ${i + 1}`));
    } else {
        fail(`探针 ${id} 须提供 delayWindow:[起,止] 或 delayCandidates。`);
    }

    const gainRange = rawProbe.gainRange ?? rawProbe.gain;
    requireArray(gainRange, `探针 ${id} 增益范围`, 2);
    const gainMin = isFiniteNumber(gainRange[0]) ? gainRange[0] : fail(`探针 ${id} 增益下限无效。`);
    const gainMax = isFiniteNumber(gainRange[1]) ? gainRange[1] : fail(`探针 ${id} 增益上限无效。`);
    if (!(gainMin > 0 && gainMax >= gainMin && gainMax <= 1))
        fail(`探针 ${id} 增益范围须满足 0 < 下限 <= 上限 <= 1。`);

    const role = rawProbe.role === 'local' || rawProbe.local === true ? 'local' : 'side';
    const arrivalCandidates = [];
    for (const delay of delays) {
        const arrival = emissionSample + delay;
        const lastIndex = arrival + samples.length - 1;
        if (arrival < 0 || lastIndex >= recordingLength)
            continue;
        arrivalCandidates.push({
            delay,
            arrival,
            column: probeColumn(samples, arrival, recordingLength),
        });
    }
    if (arrivalCandidates.length === 0)
        fail(`探针 ${id} 没有首尾均在实录内的整样点到达。`);

    return {
        id,
        role,
        workOrderIndex: index,
        samples,
        emissionSample,
        gainMin,
        gainMax,
        arrivalCandidates,
    };
}

export function normalizeZoneTrial(raw) {
    if (!raw || typeof raw !== 'object')
        fail('两区试声工单必须是对象。');

    const recording = requireArray(raw.recording ?? raw.pcm ?? raw.reference, '单声实录', 65536)
        .map(value => requireUnitNumber(value, '实录采样'));

    const tolerance = isFiniteNumber(raw.residualTolerance ?? raw.tolerance ?? 0)
        ? raw.residualTolerance ?? raw.tolerance ?? 0
        : fail('残差容限须为有限数。');
    if (tolerance < 0 || tolerance > 10)
        fail('残差容限须在 0–10 之间。');

    const peakLimit = raw.monitorPeakLimit ?? raw.peakLimit ?? 0.9;
    if (!isFiniteNumber(peakLimit) || peakLimit <= 0 || peakLimit > 1)
        fail('监听峰值上限须为 (0, 1] 内的有限数。');

    const targetSample = requireInteger(
        raw.targetPropagationSample ?? raw.targetSample,
        0,
        8192,
        '目标传播样点',
    );

    const gears = requireArray(raw.gears ?? raw.delayGears, '可拨档', 64)
        .map(value => requireInteger(value, 0, 8192, '可拨档'));

    const probes = requireArray(raw.probes ?? raw.routes, '两路探针', 8)
        .map((probe, index) => normalizeProbe(probe, index, recording.length));

    const localProbes = probes.filter(probe => probe.role === 'local');
    if (localProbes.length !== 1)
        fail('工单必须用 role:"local" 或 local:true 标明唯一本区探针。');
    if (new Set(probes.map(probe => probe.id)).size !== probes.length)
        fail('探针标识必须唯一。');

    const sampleRate = raw.sampleRate ?? raw.rate ?? null;
    if (sampleRate !== null)
        requireInteger(sampleRate, 8000, 96000, '采样率');

    return {
        schema: 'zone-trial-calibration/1',
        sampleRate,
        recording,
        tolerance,
        peakLimit,
        targetSample,
        gears: [...new Set(gears)].sort((a, b) => a - b),
        probes,
    };
}

function fitBoundedMagnitudes(recording, arrivalCombo, signs) {
    const transformedColumns = arrivalCombo.map((candidate, j) =>
        candidate.column.map(value => value * signs[j]));
    const lower = arrivalCombo.map(candidate => candidate.probe.gainMin);
    const upper = arrivalCombo.map(candidate => candidate.probe.gainMax);
    const magnitude = lower.map((low, j) => (low + upper[j]) / 2);

    for (let iteration = 0; iteration < 10000; iteration += 1) {
        let largestChange = 0;
        for (let j = 0; j < arrivalCombo.length; j += 1) {
            const residual = recording.slice();
            for (let k = 0; k < arrivalCombo.length; k += 1) {
                if (k === j)
                    continue;
                for (let n = 0; n < recording.length; n += 1)
                    residual[n] -= magnitude[k] * transformedColumns[k][n];
            }

            let numerator = 0;
            let denominator = 0;
            for (let n = 0; n < recording.length; n += 1) {
                numerator += residual[n] * transformedColumns[j][n];
                denominator += transformedColumns[j][n] ** 2;
            }

            const unrestricted = denominator > 1e-18 ? numerator / denominator : magnitude[j];
            const next = Math.min(upper[j], Math.max(lower[j], unrestricted));
            largestChange = Math.max(largestChange, Math.abs(next - magnitude[j]));
            magnitude[j] = next;
        }
        if (largestChange < 1e-13)
            break;
    }

    const model = new Array(recording.length).fill(0);
    for (let j = 0; j < arrivalCombo.length; j += 1) {
        for (let n = 0; n < recording.length; n += 1)
            model[n] += magnitude[j] * transformedColumns[j][n];
    }
    const residual = recording.map((value, n) => value - model[n]);
    const sse = dot(residual, residual);
    return { magnitude, model, residual, sse, rms: Math.sqrt(sse / recording.length) };
}

function localTerm(explanation) {
    return explanation.terms.find(term => term.role === 'local') ?? null;
}

function lexicographicNumbers(a, b) {
    for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
        const x = a[i] ?? Number.NEGATIVE_INFINITY;
        const y = b[i] ?? Number.NEGATIVE_INFINITY;
        if (x !== y)
            return x < y ? -1 : 1;
    }
    return 0;
}

export function compareExplanations(a, b) {
    if (a.rms !== b.rms)
        return a.rms < b.rms ? -1 : 1;

    const localGainA = localTerm(a)?.gainMagnitude ?? 0;
    const localGainB = localTerm(b)?.gainMagnitude ?? 0;
    if (localGainA !== localGainB)
        return localGainA < localGainB ? -1 : 1;

    const sideGainsA = a.terms
        .filter(term => term.role !== 'local')
        .sort((x, y) => x.workOrderIndex - y.workOrderIndex)
        .map(term => term.gainMagnitude);
    const sideGainsB = b.terms
        .filter(term => term.role !== 'local')
        .sort((x, y) => x.workOrderIndex - y.workOrderIndex)
        .map(term => term.gainMagnitude);
    const gainOrder = lexicographicNumbers(sideGainsA, sideGainsB);
    if (gainOrder !== 0)
        return gainOrder;

    const timeKey = explanation => explanation.terms
        .slice()
        .sort((x, y) => x.workOrderIndex - y.workOrderIndex)
        .flatMap(term => [
            term.workOrderIndex,
            term.emissionSample,
            term.delaySample,
            term.arrivalSample,
            term.polarity > 0 ? 0 : 1,
        ]);
    return lexicographicNumbers(timeKey(a), timeKey(b));
}

function enumerateNormalized(order) {
    const groups = order.probes.map(probe =>
        probe.arrivalCandidates.map(candidate => ({ ...candidate, probe })));
    const explanations = [];
    const probeCount = order.probes.length;

    for (let mask = 0; mask < 2 ** probeCount; mask += 1) {
        const selectedIndices = order.probes
            .map((_, index) => index)
            .filter(index => (mask & (1 << index)) !== 0);
        const arrivalGroups = selectedIndices.map(index => groups[index]);

        for (const arrivalCombo of cartesian(arrivalGroups)) {
            for (const signs of cartesian(arrivalCombo.map(() => [1, -1]))) {
                const fit = fitBoundedMagnitudes(order.recording, arrivalCombo, signs);
                if (fit.rms > order.tolerance + RMS_EPS)
                    continue;

                const terms = arrivalCombo.map((candidate, j) => ({
                    probeId: candidate.probe.id,
                    role: candidate.probe.role,
                    workOrderIndex: candidate.probe.workOrderIndex,
                    emissionSample: candidate.probe.emissionSample,
                    delaySample: candidate.delay,
                    arrivalSample: candidate.arrival,
                    polarity: signs[j],
                    gainMagnitude: fit.magnitude[j],
                    signedGain: signs[j] * fit.magnitude[j],
                }));

                explanations.push({
                    id: `evidence-${explanations.length + 1}`,
                    rms: fit.rms,
                    sse: fit.sse,
                    residual: fit.residual,
                    model: fit.model,
                    terms,
                });
            }
        }
    }

    return explanations.sort(compareExplanations);
}

export function enumerateExplanations(rawOrder) {
    return enumerateNormalized(normalizeZoneTrial(rawOrder));
}

export function rerouteLocal(order, explanation, gear) {
    const local = localTerm(explanation);
    if (!local)
        throw new Error('该解释没有本区探针，不能拨本区档。');

    const probe = order.probes[local.workOrderIndex];
    const recordingLength = order.recording.length;
    const originalLocal = new Array(recordingLength).fill(0);
    probe.samples.forEach((value, k) => {
        originalLocal[local.arrivalSample + k] = local.signedGain * value;
    });

    const lastOutputIndex = local.arrivalSample + probe.samples.length - 1 + gear;
    const outputLength = Math.max(recordingLength, lastOutputIndex + 1);
    const output = new Array(outputLength).fill(0);

    for (let n = 0; n < recordingLength; n += 1)
        output[n] = order.recording[n] - originalLocal[n];

    const correctedGain = local.gainMagnitude;
    probe.samples.forEach((value, k) => {
        const n = local.arrivalSample + k + gear;
        output[n] += correctedGain * value;
    });
    return output;
}

function padTo(values, length) {
    return Array.from({ length }, (_, index) => values[index] ?? 0);
}

function unique(values) {
    return [...new Set(values)];
}

export function solveZoneTrial(rawOrder) {
    const order = normalizeZoneTrial(rawOrder);
    const explanations = enumerateNormalized(order);
    const representative = explanations[0] ?? null;

    const result = {
        schema: order.schema,
        sampleRate: order.sampleRate,
        recording: order.recording,
        residualTolerance: order.tolerance,
        targetPropagationSample: order.targetSample,
        gears: order.gears,
        monitorPeakLimit: order.peakLimit,
        status: 'retest',
        reasons: [],
        evidenceCount: explanations.length,
        explanations,
        representative,
        localAttribution: null,
        gearChecks: [],
        plan: null,
        rerouted: null,
        listening: null,
    };

    if (explanations.length === 0) {
        result.reasons.push('no-compatible-explanation');
        return result;
    }

    const withLocal = explanations.filter(explanation => localTerm(explanation));
    const withoutLocal = explanations.filter(explanation => !localTerm(explanation));

    if (withLocal.length === 0)
        result.reasons.push('no-local-direct-explanation');
    if (withoutLocal.length > 0)
        result.reasons.push('local-direct-may-be-absent');

    const localArrivals = unique(withLocal.map(explanation => localTerm(explanation).arrivalSample));
    const localPolarities = unique(withLocal.map(explanation => localTerm(explanation).polarity));
    if (localArrivals.length > 1)
        result.reasons.push('local-arrival-ambiguous');
    if (localPolarities.length > 1)
        result.reasons.push('local-polarity-ambiguous');

    if (result.reasons.length > 0)
        return result;

    const representativeLocal = localTerm(representative);
    const attribution = {
        probeId: representativeLocal.probeId,
        emissionSample: representativeLocal.emissionSample,
        delaySample: representativeLocal.delaySample,
        arrivalSample: representativeLocal.arrivalSample,
        polarity: representativeLocal.polarity,
        gainMagnitude: representativeLocal.gainMagnitude,
        signedGain: representativeLocal.signedGain,
    };
    result.localAttribution = attribution;

    result.gearChecks = order.gears.map(gear => {
        const outputs = explanations.map(explanation => rerouteLocal(order, explanation, gear));
        const peaksByExplanation = outputs.map(output => peak(output));
        const worstPeak = peaksByExplanation.reduce((maximum, value) => Math.max(maximum, value), 0);
        const arrivalDeviation = Math.abs(attribution.arrivalSample + gear - order.targetSample);
        return {
            gear,
            arrivalDeviation,
            peaksByExplanation,
            worstPeak,
            safe: worstPeak <= order.peakLimit + RMS_EPS,
        };
    });

    const safeGears = result.gearChecks
        .filter(check => check.safe)
        .sort((a, b) =>
            a.arrivalDeviation - b.arrivalDeviation || a.gear - b.gear);

    if (safeGears.length === 0) {
        result.status = 'hold-first-arrival';
        result.plan = {
            issuedDelay: null,
            retainedArrivalSample: attribution.arrivalSample,
            retainedPolarity: attribution.polarity,
            reason: 'no-safe-gear',
            safeGears: [],
        };
        return result;
    }

    const chosen = safeGears[0];
    const rerouted = rerouteLocal(order, representative, chosen.gear);
    const listeningLength = Math.max(order.recording.length, rerouted.length);
    const left = padTo(order.recording, listeningLength);
    const right = padTo(rerouted, listeningLength);

    result.status = 'issued';
    result.plan = {
        issuedDelay: chosen.gear,
        targetPropagationSample: order.targetSample,
        arrivalAfterDial: attribution.arrivalSample + chosen.gear,
        arrivalDeviation: chosen.arrivalDeviation,
        selectionOrder: ['minimum-arrival-deviation', 'shorter-gear'],
        safeGears: safeGears.map(check => check.gear),
        gearChecks: result.gearChecks,
    };
    result.rerouted = rerouted;
    result.listening = {
        clock: 'shared',
        sampleRate: order.sampleRate,
        left,
        right,
        leftPeak: peak(left),
        rightPeak: peak(right),
    };
    return result;
}
