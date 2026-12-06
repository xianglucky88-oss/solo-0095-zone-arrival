import { wav as encodeStereoWav } from './wav.js';

export const SAFE_SWITCH_VERSION = 1;
export const SAFETY_EPSILON = 1e-10;

export class SafeSwitchError extends Error {}

const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function asNumber(value, label) {
    if (typeof value === 'number') return value;
    if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
    throw new SafeSwitchError(`${label}必须是有限数值。`);
}

function requireInteger(value, min, max, label) {
    const number = asNumber(value, label);
    if (!Number.isInteger(number) || number < min || number > max) {
        throw new SafeSwitchError(`${label}必须是 ${min}–${max} 的整数样点。`);
    }
    return number;
}

function requireFinite(value, min, max, label) {
    const number = asNumber(value, label);
    if (!Number.isFinite(number) || number < min || number > max) {
        throw new SafeSwitchError(`${label}必须在 ${min}–${max} 范围内。`);
    }
    return number;
}

function pick(object, keys) {
    for (const key of keys) {
        if (object[key] !== undefined && object[key] !== null) return object[key];
    }
    return undefined;
}

/**
 * Normalize the work order. Sample coordinates are zero-based: event sample s
 * is the first output sample rendered with the new delay profile.
 */
export function normalizeWorkOrder(raw) {
    if (!isObject(raw)) throw new SafeSwitchError('工单必须是 JSON 对象。');
    if (raw.version !== undefined && raw.version !== SAFE_SWITCH_VERSION) {
        throw new SafeSwitchError('仅接受 version=1 的安全拨档工单。');
    }

    const rate = requireInteger(pick(raw, ['sampleRate', 'rate']) ?? 48000, 1000, 192000, '采样率');
    const rawProcessors = pick(raw, ['processors', 'channels', 'units']);
    if (!Array.isArray(rawProcessors) || rawProcessors.length < 2 || rawProcessors.length > 6) {
        throw new SafeSwitchError('处理器数量必须为 2–6 台。');
    }

    const processors = rawProcessors.map((row, index) => {
        if (!isObject(row) || !Array.isArray(row.pcm)) {
            throw new SafeSwitchError(`第 ${index + 1} 台处理器缺少 pcm 数组。`);
        }
        const pcm = row.pcm.map((value, sample) => {
            const number = asNumber(value, `第 ${index + 1} 台第 ${sample} 个 PCM 样点`);
            if (!Number.isFinite(number)) throw new SafeSwitchError(`第 ${index + 1} 台 PCM 含非有限样点。`);
            return number;
        });
        if (pcm.length < 1) throw new SafeSwitchError(`第 ${index + 1} 台 PCM 不能为空。`);

        const oldDelay = requireFinite(pick(row, ['oldDelay', 'old', 'oldDelaySamples', 'beforeDelay']), 0, 1_000_000, `第 ${index + 1} 台旧延时`);
        const newDelay = requireFinite(pick(row, ['newDelay', 'new', 'newDelaySamples', 'afterDelay']), 0, 1_000_000, `第 ${index + 1} 台新延时`);
        return {
            id: String(pick(row, ['id', 'processorId']) ?? row.name ?? `P${index + 1}`),
            name: String(pick(row, ['name', 'label']) ?? `第${index + 1}台`),
            inputOrder: index,
            pcm,
            oldDelay,
            newDelay,
        };
    });

    const programLength = processors[0].pcm.length;
    if (processors.some(p => p.pcm.length !== programLength)) {
        throw new SafeSwitchError('所有处理器的节目零点同长 PCM 长度必须一致。');
    }
    const declaredLength = pick(raw, ['programLength', 'length', 'programSamples']);
    if (declaredLength !== undefined) {
        requireInteger(declaredLength, 1, 1_000_000, '节目长度');
        if (Number(declaredLength) !== programLength) throw new SafeSwitchError('工单声明的节目长度与 PCM 不一致。');
    }

    const delayBudget = pick(raw, ['delayBudget', 'budget', 'maxDelay']);
    if (delayBudget !== undefined) {
        const budget = requireFinite(delayBudget, 0, 1_000_000, '延时预算');
        for (const p of processors) {
            if (p.oldDelay > budget + SAFETY_EPSILON || p.newDelay > budget + SAFETY_EPSILON) {
                throw new SafeSwitchError(`${p.name} 的旧/新延时超出预算。`);
            }
        }
    }

    const rawSlots = pick(raw, ['writeSlots', 'slots', 'writeTimes', 'slotSamples']);
    if (!Array.isArray(rawSlots) || rawSlots.length < 1 || rawSlots.length > 12) {
        throw new SafeSwitchError('整样点写入时隙必须为 1–12 个。');
    }
    const writeSlots = [...new Set(rawSlots.map((slot, index) => requireInteger(slot, 0, 1_000_000, `第 ${index + 1} 个写入时隙`)))].sort((a, b) => a - b);
    if (writeSlots.length !== rawSlots.length) throw new SafeSwitchError('写入时隙不得重复。');

    const deadline = requireInteger(pick(raw, ['deadline', 'latestCompletion', 'deadlineSample', 'endSample']), 0, 1_000_000, '截止刻');

    const rawLimits = isObject(raw.limits) ? raw.limits : {};
    const amplitude = requireFinite(
        pick(rawLimits, ['amplitude', 'maxAmplitude', 'peak']) ?? pick(raw, ['amplitudeLimit', 'maxAmplitude', 'peakLimit']),
        0, 10, '绝对声幅上限',
    );
    const step = requireFinite(
        pick(rawLimits, ['step', 'adjacentStep', 'maxStep', 'jump']) ?? pick(raw, ['stepLimit', 'maxStep', 'jumpLimit', 'maxAdjacentDifference']),
        0, 10, '相邻样点差上限',
    );

    return {
        version: SAFE_SWITCH_VERSION,
        id: String(pick(raw, ['id', 'workOrderId', 'name']) ?? 'safe-switch-work-order'),
        sampleRate: rate,
        programLength,
        delayBudget: delayBudget === undefined ? null : asNumber(delayBudget, '延时预算'),
        writeSlots,
        deadline,
        limits: { amplitude, step },
        processors,
    };
}

/** Length mandated by the work order: ceil(program length + max of every old/new delay). */
export function listeningLength(order) {
    const maxDelay = Math.max(0, ...order.processors.flatMap(p => [p.oldDelay, p.newDelay]));
    return Math.ceil(order.programLength + maxDelay);
}

/**
 * The project's original fractional-sample rule: linear interpolation between
 * adjacent PCM slots, with missing samples treated as zero. Time is source
 * time; a delay d reads PCM at n-d.
 */
export function interpolatePcm(pcm, time) {
    const index = Math.floor(time);
    const fraction = time - index;
    const current = pcm[index] ?? 0;
    const next = pcm[index + 1] ?? 0;
    return current * (1 - fraction) + next * fraction;
}

export function traceDelay(pcm, delay, length) {
    const trace = new Array(length);
    for (let n = 0; n < length; n += 1) trace[n] = interpolatePcm(pcm, n - delay);
    return trace;
}

export function buildDelayTraces(order) {
    const length = listeningLength(order);
    const traces = order.processors.map(p => ({
        old: traceDelay(p.pcm, p.oldDelay, length),
        next: traceDelay(p.pcm, p.newDelay, length),
    }));
    const count = order.processors.length;
    const left = new Array(length).fill(0);
    for (let n = 0; n < length; n += 1) {
        let sum = 0;
        for (const trace of traces) sum += trace.old[n];
        left[n] = sum / count;
    }
    return { length, traces, left };
}

export function resolveProcessorIndex(order, reference) {
    if (reference === undefined || reference === null) return -1;
    if (typeof reference === 'number' && Number.isInteger(reference)) {
        return reference >= 0 && reference < order.processors.length ? reference : -1;
    }
    const text = String(reference);
    const byId = order.processors.findIndex(p => p.id === text);
    if (byId >= 0) return byId;
    const byName = order.processors.findIndex(p => p.name === text || p.inputOrder === Number(text));
    return byName;
}

/**
 * Render the stereo comparison. Left is always the complete old profile.
 * Right starts from the all-old average and adds each switched processor's
 * old->new trace delta from its effective sample onward. History is never
 * cleared and no fade/mute is introduced.
 */
export function renderSchedule(order, eventSamplesByProcessor, prepared = null) {
    const { length, traces, left } = prepared ?? buildDelayTraces(order);
    const count = order.processors.length;
    const right = left.slice();

    order.processors.forEach((processor, index) => {
        const eventSample = eventSamplesByProcessor[index];
        if (eventSample === null || eventSample === undefined) return;
        if (!Number.isInteger(eventSample) || eventSample < 0) {
            throw new SafeSwitchError(`${processor.name} 的生效样点非法。`);
        }
        const start = Math.min(eventSample, length);
        for (let n = start; n < length; n += 1) {
            right[n] += (traces[index].next[n] - traces[index].old[n]) / count;
        }
    });

    return { length, left: left.slice(), right };
}

function rounded(value, digits = 12) {
    const factor = 10 ** digits;
    return Math.round(value * factor) / factor;
}

/**
 * Full-length guard inspection. At sample n the amplitude and incoming
 * adjacent difference are checked. The first sample is compared with zero
 * before it and the final sample with zero after it.
 */
export function inspectTrack(track, limits) {
    const maxAmplitude = track.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
    let maxStep = 0;
    let firstViolation = null;

    const fail = (sample, kind, value, limit, channel = 'right') => {
        if (value > limit + SAFETY_EPSILON && firstViolation === null) {
            firstViolation = {
                sample,
                kind,
                channel,
                value: rounded(value),
                limit,
                excess: rounded(value - limit),
            };
        }
    };

    for (let n = 0; n < track.length; n += 1) {
        fail(n, 'amplitude', Math.abs(track[n]), limits.amplitude);
        const previous = n === 0 ? 0 : track[n - 1];
        fail(n, 'adjacent-difference', Math.abs(track[n] - previous), limits.step);
    }

    const last = track.length - 1;
    if (last >= 0) {
        fail(last, 'tail-zero', Math.abs(track[last] - 0), limits.step);
    }

    for (let n = 1; n < track.length; n += 1) {
        maxStep = Math.max(maxStep, Math.abs(track[n] - track[n - 1]));
    }
    maxStep = Math.max(maxStep, Math.abs(track[0] ?? 0), Math.abs(track[last] ?? 0));

    return {
        safe: firstViolation === null,
        firstViolation,
        maxAmplitude: rounded(maxAmplitude),
        maxAdjacentDifference: rounded(maxStep),
        startBoundary: rounded(Math.abs(track[0] ?? 0)),
        endBoundary: rounded(Math.abs(track[last] ?? 0)),
    };
}

export function sharedProtectionGain(channels, guardThreshold = 0.98) {
    const rawPeak = channels.reduce((peak, channel) => channel.reduce((max, value) => Math.max(max, Math.abs(value)), peak), 0);
    const protectionGain = rawPeak > guardThreshold ? guardThreshold / rawPeak : 1;
    return { protectionGain: rounded(protectionGain, 12), rawPeak: rounded(rawPeak, 12), guardThreshold };
}

export function encodePcm16(left, right, sampleRate, protectionGain = 1) {
    if (left.length !== right.length) throw new SafeSwitchError('左右声道长度必须一致。');
    return encodeStereoWav(
        left.map(value => value * protectionGain),
        right.map(value => value * protectionGain),
        sampleRate,
    );
}

export function changedProcessorIndexes(order) {
    return order.processors.map((_, index) => index).filter(index => order.processors[index].oldDelay !== order.processors[index].newDelay);
}

export function countInjectiveAssignments(processorCount, slotCount) {
    if (processorCount === 0) return 1;
    if (slotCount < processorCount) return 0;
    let count = 1;
    for (let i = 0; i < processorCount; i += 1) count *= slotCount - i;
    return count;
}

function* iterateInjectiveAssignments(processorCount, changed, slots) {
    const assignment = new Array(processorCount).fill(null);
    const usedSlots = new Set();

    function* recurse(position) {
        if (position === changed.length) {
            yield assignment.slice();
            return;
        }
        const processorIndex = changed[position];
        for (const sample of slots) {
            if (usedSlots.has(sample)) continue;
            usedSlots.add(sample);
            assignment[processorIndex] = sample;
            yield* recurse(position + 1);
            assignment[processorIndex] = null;
            usedSlots.delete(sample);
        }
    }

    yield* recurse(0);
}

export function enumerateAssignments(order) {
    const changed = changedProcessorIndexes(order);
    const slots = order.writeSlots.filter(sample => sample <= order.deadline);
    const assignments = Array.from(iterateInjectiveAssignments(order.processors.length, changed, slots));
    return { changed, slots, assignments };
}

export function buildTable(order, assignment) {
    const rows = order.processors
        .map((processor, processorIndex) => ({ processorIndex, sample: assignment[processorIndex] }))
        .filter(row => Number.isInteger(row.sample))
        .map(row => ({
            processorId: order.processors[row.processorIndex].id,
            processorIndex: row.processorIndex,
            processorName: order.processors[row.processorIndex].name,
            inputOrder: row.processorIndex,
            sample: row.sample,
            oldDelay: order.processors[row.processorIndex].oldDelay,
            newDelay: order.processors[row.processorIndex].newDelay,
        }))
        .sort((a, b) => a.sample - b.sample || a.processorIndex - b.processorIndex)
        .map((row, effectiveOrder) => ({ effectiveOrder: effectiveOrder + 1, ...row }));

    return {
        version: SAFE_SWITCH_VERSION,
        kind: 'safe-switch-table',
        workOrderId: order.id,
        sampleRate: order.sampleRate,
        programLength: order.programLength,
        listeningLength: listeningLength(order),
        deadline: order.deadline,
        completionSample: rows.length ? rows[rows.length - 1].sample : null,
        eventCount: rows.length,
        events: rows,
    };
}

function compareTieKeys(a, b) {
    const completionDifference = (a.completionSample ?? 0) - (b.completionSample ?? 0);
    if (completionDifference !== 0) return completionDifference;
    const length = Math.min(a.tieKey.length, b.tieKey.length);
    for (let i = 0; i < length; i += 1) {
        if (a.tieKey[i][0] !== b.tieKey[i][0]) return a.tieKey[i][0] - b.tieKey[i][0];
        if (a.tieKey[i][1] !== b.tieKey[i][1]) return a.tieKey[i][1] - b.tieKey[i][1];
    }
    return a.tieKey.length - b.tieKey.length;
}

function compactSafety(safety) {
    return {
        safe: safety.safe,
        firstViolation: safety.firstViolation,
        maxAmplitude: safety.maxAmplitude,
        maxAdjacentDifference: safety.maxAdjacentDifference,
    };
}

/** Find the earliest-completing safe table; ties are lexicographic by effective events. */
export function solveSafeSchedule(rawWorkOrder, options = {}) {
    const order = normalizeWorkOrder(rawWorkOrder);
    const prepared = buildDelayTraces(order);
    const changed = changedProcessorIndexes(order);
    const slots = order.writeSlots.filter(sample => sample <= order.deadline).sort((a, b) => a - b);
    const candidateCount = countInjectiveAssignments(changed.length, slots.length);
    const includeAttempts = options.includeAttempts === true;
    const attempts = [];
    let best = null;

    const evaluateAssignment = assignment => {
        const eventMap = new Array(order.processors.length).fill(null);
        const chronological = changed
            .map(processorIndex => ({ processorIndex, sample: assignment[processorIndex] }))
            .sort((a, b) => a.sample - b.sample || a.processorIndex - b.processorIndex);
        for (const event of chronological) eventMap[event.processorIndex] = event.sample;

        const rendered = renderSchedule(order, eventMap, prepared);
        const safety = inspectTrack(rendered.right, order.limits);
        const leftSafety = inspectTrack(rendered.left, order.limits);
        const completionSample = chronological.length
            ? Math.max(...chronological.map(event => event.sample))
            : null;
        const tieKey = chronological.map(event => [event.sample, event.processorIndex]);

        if (includeAttempts) {
            attempts.push({
                completionSample,
                events: chronological.map(event => `${order.processors[event.processorIndex].id}@${event.sample}`),
                right: compactSafety(safety),
                left: compactSafety(leftSafety),
            });
        }

        if (!safety.safe) return null;
        const table = buildTable(order, assignment);
        return { table, rendered, safety, leftSafety, tieKey, completionSample: completionSample ?? 0 };
    };

    if (changed.length === 0) {
        best = evaluateAssignment(new Array(order.processors.length).fill(null));
    } else {
        // Search completion times in ascending order. Within one completion,
        // retain the lexicographically best event tuple; the first completion
        // with any safe table is the global earliest-completing answer.
        for (const completion of slots) {
            const available = slots.filter(sample => sample <= completion);
            if (available.length < changed.length) continue;
            let groupBest = null;
            for (const assignment of iterateInjectiveAssignments(order.processors.length, changed, available)) {
                const assignmentCompletion = Math.max(...changed.map(processorIndex => assignment[processorIndex]));
                if (assignmentCompletion !== completion) continue;
                const candidate = evaluateAssignment(assignment);
                if (!candidate) continue;
                if (groupBest === null || compareTieKeys(candidate, groupBest) < 0) groupBest = candidate;
            }
            if (groupBest) {
                best = groupBest;
                break;
            }
        }
    }

    if (best) {
        const guard = sharedProtectionGain([best.rendered.left, best.rendered.right]);
        return {
            status: 'safe',
            valid: true,
            order,
            table: best.table,
            channels: best.rendered,
            safety: best.safety,
            leftSafety: best.leftSafety,
            protection: guard,
            search: {
                changedProcessorIndexes: changed,
                allowedSlots: slots,
                candidateCount,
                tieBreak: 'completionSample asc; then effective events lexicographically by [sample, processorInputOrder]',
                attempts,
            },
        };
    }

    const fallbackMap = new Array(order.processors.length).fill(null);
    const fallbackChannels = renderSchedule(order, fallbackMap, prepared);
    const fallbackSafety = inspectTrack(fallbackChannels.right, order.limits);
    const guard = sharedProtectionGain([fallbackChannels.left, fallbackChannels.right]);
    return {
        status: 'no-safe-schedule',
        valid: false,
        order,
        table: null,
        reason: candidateCount === 0
            ? '可用写入时隙和截止刻无法为所有需要变更的处理器安排互不冲突的拨档。'
            : '所有合法拨档表均超过声幅或相邻样点差上限；按规则只试听旧档。',
        search: {
            changedProcessorIndexes: changed,
            allowedSlots: slots,
            candidateCount,
            attempts,
        },
        fallback: {
            table: {
                version: SAFE_SWITCH_VERSION,
                kind: 'old-only-fallback',
                workOrderId: order.id,
                sampleRate: order.sampleRate,
                listeningLength: prepared.length,
                completionSample: null,
                eventCount: 0,
                events: [],
            },
            channels: fallbackChannels,
            safety: fallbackSafety,
            protection: guard,
        },
    };
}

/** Validate a table exactly as received. It never changes or chooses event times. */
export function verifyReceivedTable(rawWorkOrder, rawTable) {
    const order = normalizeWorkOrder(rawWorkOrder);
    if (!isObject(rawTable)) throw new SafeSwitchError('拨档表必须是 JSON 对象。');
    if (rawTable.version !== undefined && rawTable.version !== SAFE_SWITCH_VERSION) {
        throw new SafeSwitchError('拨档表 version 必须为 1。');
    }

    const rawRows = pick(rawTable, ['events', 'schedule', 'rows', 'switches']);
    if (!Array.isArray(rawRows)) throw new SafeSwitchError('拨档表缺少 events 数组。');

    const changed = changedProcessorIndexes(order);
    const byProcessor = new Map();
    const errors = [];
    const normalizedRows = [];

    rawRows.forEach((row, rowIndex) => {
        if (!isObject(row)) {
            errors.push(`第 ${rowIndex + 1} 行不是对象。`);
            return;
        }
        const sampleValue = pick(row, ['sample', 'at', 'sampleIndex', 'time']);
        let sample;
        try {
            sample = requireInteger(sampleValue, 0, 1_000_000, `第 ${rowIndex + 1} 行生效样点`);
        } catch (error) {
            errors.push(error.message);
            return;
        }

        const reference = pick(row, ['processorIndex', 'processor', 'processorId', 'id', 'unit']);
        let processorIndex;
        if (typeof reference === 'number' && Number.isInteger(reference)) {
            processorIndex = reference;
        } else {
            processorIndex = resolveProcessorIndex(order, reference);
        }
        if (!Number.isInteger(processorIndex) || processorIndex < 0 || processorIndex >= order.processors.length) {
            errors.push(`第 ${rowIndex + 1} 行引用了不存在的处理器。`);
            return;
        }
        if (byProcessor.has(processorIndex)) {
            errors.push(`${order.processors[processorIndex].name} 在实收表中被拨了不止一次。`);
            return;
        }
        if (!order.writeSlots.includes(sample)) {
            errors.push(`${order.processors[processorIndex].name} 的样点 ${sample} 不在工单写入时隙 ${order.writeSlots.join(', ')} 中。`);
        }
        if (sample > order.deadline) {
            errors.push(`${order.processors[processorIndex].name} 的完成样点 ${sample} 晚于截止刻 ${order.deadline}。`);
        }

        byProcessor.set(processorIndex, sample);
        normalizedRows.push({
            processorId: order.processors[processorIndex].id,
            processorIndex,
            processorName: order.processors[processorIndex].name,
            inputOrder: processorIndex,
            sample,
            oldDelay: order.processors[processorIndex].oldDelay,
            newDelay: order.processors[processorIndex].newDelay,
            receivedRowIndex: rowIndex,
        });
    });

    const sampleCounts = new Map();
    for (const row of normalizedRows) {
        sampleCounts.set(row.sample, (sampleCounts.get(row.sample) ?? 0) + 1);
    }
    for (const [sample, count] of sampleCounts) {
        if (count > 1) errors.push(`样点 ${sample} 有超过一台处理器拨档。`);
    }

    for (const index of changed) {
        if (!byProcessor.has(index)) errors.push(`${order.processors[index].name} 缺少拨档事件。`);
    }
    for (const index of byProcessor.keys()) {
        if (!changed.includes(index)) errors.push(`${order.processors[index].name} 的旧新延时相同，无需拨档。`);
    }

    const table = buildTable(order, byProcessor.size ? Array.from({ length: order.processors.length }, (_, i) => byProcessor.get(i) ?? null) : new Array(order.processors.length).fill(null));
    if (rawTable.completionSample !== undefined && Number(rawTable.completionSample) !== table.completionSample) {
        errors.push(`表内 completionSample=${rawTable.completionSample} 与事件最大样点 ${table.completionSample} 不一致。`);
    }

    if (errors.length) {
        return {
            status: 'invalid-table',
            valid: false,
            order,
            table,
            errors,
            firstViolation: null,
        };
    }

    const prepared = buildDelayTraces(order);
    const eventMap = new Array(order.processors.length).fill(null);
    for (const row of normalizedRows) eventMap[row.processorIndex] = row.sample;
    const channels = renderSchedule(order, eventMap, prepared);
    const safety = inspectTrack(channels.right, order.limits);
    const leftSafety = inspectTrack(channels.left, order.limits);
    const protection = sharedProtectionGain([channels.left, channels.right]);

    return {
        status: safety.safe ? 'verified-safe' : 'limit-exceeded',
        valid: safety.safe,
        order,
        table,
        errors: [],
        channels,
        safety,
        firstViolation: safety.firstViolation,
        leftSafety,
        protection,
    };
}

export function pcm16Samples(samples, protectionGain = 1) {
    return Array.from(samples, value => {
        const scaled = Math.max(-1, Math.min(1, value * protectionGain));
        return Math.round(scaled * 32767);
    });
}

export function decodeStereoPcm16(buffer) {
    const view = new DataView(buffer);
    if (view.getUint32(0, true) !== 0x46464952) throw new SafeSwitchError('不是 RIFF WAV。');
    const channels = view.getUint16(22, true);
    const sampleRate = view.getUint32(24, true);
    const dataSize = view.getUint32(40, true);
    const frameCount = dataSize / (channels * 2);
    const left = [], right = [];
    for (let n = 0; n < frameCount; n += 1) {
        left.push(view.getInt16(44 + n * 4, true) / 32767);
        right.push(view.getInt16(46 + n * 4, true) / 32767);
    }
    return { sampleRate, channels, frameCount, left, right };
}
