import { integer, finite, sequence, requireThat } from './guard.js';

export const SCHEDULE_PROOF_FORMAT = 'announcement-schedule-proof/1';
export const FLOAT_EPSILON = 1e-12;

const pathKey = (box, seat) => `${box}\u0000${seat}`;

function pick(source, keys) {
    for (const key of keys) {
        if (source[key] !== undefined && source[key] !== null)
            return source[key];
    }
    return undefined;
}

function uniqueStrings(values, label) {
    const seen = new Set();
    return values.map(value => {
        const text = String(value);
        requireThat(text.trim().length > 0, `${label}名称不能为空。`);
        requireThat(!seen.has(text), `${label}名称重复：${text}`);
        seen.add(text);
        return text;
    });
}

export function detectFirstArrival(path, threshold) {
    for (let index = 0; index < path.length; index += 1) {
        const value = path[index];
        if (Number.isFinite(value) && Math.abs(value) >= threshold) {
            return { status: 'detected', index, value, absolute: Math.abs(value) };
        }
    }
    return { status: 'missing', index: null, value: null, absolute: 0 };
}

/** Signed full convolution: every program sample acts as a known pulse. */
export function convolveSigned(program, path) {
    const output = new Array(program.length + path.length - 1).fill(0);
    for (let p = 0; p < program.length; p += 1) {
        for (let q = 0; q < path.length; q += 1) {
            output[p + q] += program[p] * path[q];
        }
    }
    return output;
}

function collectConvolutionTerms(program, path, start, sample) {
    const terms = [];
    for (let p = 0; p < program.length; p += 1) {
        const q = sample - start - p;
        if (q >= 0 && q < path.length) {
            const programValue = program[p];
            const pathValue = path[q];
            terms.push({
                programIndex: p,
                pathIndex: q,
                programValue,
                pathValue,
                signedContribution: programValue * pathValue,
            });
        }
    }
    return terms;
}

export function trialScheduleCase(options = {}) {
    const signOfAtoAEnd = options.signOfAtoAEnd ?? 0.5;
    return {
        format: SCHEDULE_PROOF_FORMAT,
        version: 1,
        sampleRate: 8000,
        firstArrivalThreshold: 0.1,
        maskingLimit: 0.1,
        seatPeakLimit: 0.6,
        boxSendLimit: 1,
        protectionSamples: 1,
        paths: {
            甲箱: {
                甲席: [1, 0, signOfAtoAEnd],
                乙席: [0, 0.4],
            },
            乙箱: {
                甲席: [0, 0, 0.8],
                乙席: [1, 0, -0.5],
            },
        },
        announcements: [
            {
                id: '甲',
                label: '甲公告',
                program: [0.5],
                box: '甲箱',
                seat: '甲席',
                starts: [0],
            },
            {
                id: '乙',
                label: '乙公告',
                program: [0.5],
                box: '乙箱',
                seat: '乙席',
                starts: [0, 1, 2],
            },
        ],
    };
}

export function modifiedTrialScheduleCase() {
    const value = structuredClone(trialScheduleCase({ signOfAtoAEnd: -0.5 }));
    return value;
}

export function normalizeScheduleCase(raw) {
    requireThat(raw && typeof raw === 'object', '排播校样素材须为对象。');

    const sampleRate = integer(pick(raw, ['sampleRate', 'rate']), 8000, 192000, '采样率');
    const threshold = finite(
        pick(raw, ['firstArrivalThreshold', 'arrivalThreshold', 'threshold']),
        1e-12, 1, '首达门槛',
    );
    const maskingLimit = finite(
        pick(raw, ['maskingLimit', 'maskLimit', 'coverLimit', 'maskingUpperLimit']),
        0, 10, '遮盖上限',
    );
    const seatPeakLimit = finite(
        pick(raw, ['seatPeakLimit', 'seatMaxPeak', 'peakLimit']),
        0, 10, '席位峰值上限',
    );
    const defaultBoxLimit = finite(
        pick(raw, ['boxSendLimit', 'boxPeakLimit', 'boxLimit', 'sendLimit']),
        0, 10, '箱送播幅值上限',
    );
    const defaultProtectionLength = integer(
        pick(raw, ['protectionSamples', 'protectionLength', 'guardSamples']),
        1, 100000, '保护窗长度',
    );

    const rawAnnouncements = sequence(
        pick(raw, ['announcements', 'jobs', 'scheduleItems']), 1, 8, '公告',
    );
    const seenIds = new Set();
    const announcements = rawAnnouncements.map((item, order) => {
        requireThat(item && typeof item === 'object', `第 ${order + 1} 条公告须为对象。`);
        const id = String(pick(item, ['id', 'code']) ?? item.name ?? `公告${order + 1}`);
        requireThat(id.trim().length > 0 && id.length <= 40, '公告标识须为 1–40 字。');
        requireThat(!seenIds.has(id), `公告标识重复：${id}`);
        seenIds.add(id);

        const label = String(pick(item, ['label', 'name']) ?? id);
        const program = sequence(
            pick(item, ['program', 'pcm', 'source', 'mono']), 1, 100000, `${label}单声节目`,
        ).map(value => finite(value, -10, 10, `${label}节目样点`));

        const box = String(pick(item, ['box', 'boxId', 'speaker', 'speakerId']));
        const seat = String(pick(item, ['seat', 'seatId', 'listener', 'zone']));
        requireThat(box.trim().length > 0 && box.length <= 40, `${label}指定箱无效。`);
        requireThat(seat.trim().length > 0 && seat.length <= 40, `${label}指定席无效。`);

        const rawStarts = sequence(
            pick(item, ['starts', 'startSamples', 'candidates', 'startCandidates']),
            1, 5, `${label}起播样点`,
        ).map(value => integer(value, 0, 1_000_000, `${label}起播样点`));
        const starts = [...new Set(rawStarts)].sort((a, b) => a - b);
        requireThat(starts.length > 0 && starts.length <= 5, `${label}至多五个不同起播样点。`);

        const guardLength = integer(
            pick(item, ['protectionSamples', 'guardLength', 'protectionWindowLength']) ?? defaultProtectionLength,
            1, 100000, `${label}保护窗长度`,
        );
        const guardOffset = integer(
            pick(item, ['protectionOffset', 'guardOffset', 'protectionStartOffset']) ?? 0,
            -100000, 100000, `${label}保护窗偏移`,
        );

        return { order, id, label, program, box, seat, starts, guardLength, guardOffset };
    });

    const rawPaths = pick(raw, ['paths', 'routes', 'boxToSeatPaths']);
    requireThat(rawPaths && typeof rawPaths === 'object', '缺少归一后的有符号箱到席通路。');

    const pathBoxIds = Object.keys(rawPaths);
    const announcementBoxIds = announcements.map(item => item.box);
    const boxIds = uniqueStrings([...new Set([...pathBoxIds, ...announcementBoxIds])], '箱');

    const declaredSeatIds = Array.isArray(raw.seats) ? raw.seats.map(String) : [];
    const pathSeatIds = Object.values(rawPaths).flatMap(boxPaths =>
        boxPaths && typeof boxPaths === 'object' ? Object.keys(boxPaths) : []);
    const announcementSeatIds = announcements.map(item => item.seat);
    const seatIds = uniqueStrings(
        [...new Set([...declaredSeatIds, ...pathSeatIds, ...announcementSeatIds])],
        '席',
    );

    const paths = {};
    for (const box of boxIds) {
        const boxPaths = rawPaths[box];
        requireThat(boxPaths && typeof boxPaths === 'object', `缺少 ${box} 的箱到席通路。`);
        paths[box] = {};
        for (const seat of seatIds) {
            const rawPath = boxPaths[seat];
            const path = sequence(rawPath, 1, 100000, `${box}→${seat}通路`)
                .map(value => finite(value, -1, 1, `${box}→${seat}通路`));
            paths[box][seat] = path;
        }
    }

    const rawBoxLimits = raw.boxLimits && typeof raw.boxLimits === 'object' ? raw.boxLimits : {};
    const boxLimits = {};
    for (const box of boxIds) {
        boxLimits[box] = rawBoxLimits[box] === undefined ? defaultBoxLimit
            : finite(rawBoxLimits[box], 0, 10, `${box}送播上限`);
    }

    const arrivals = {};
    const missingArrivals = [];
    for (const box of boxIds) {
        for (const seat of seatIds) {
            const arrival = detectFirstArrival(paths[box][seat], threshold);
            arrivals[pathKey(box, seat)] = arrival;
            if (arrival.status === 'missing') {
                missingArrivals.push({ box, seat, threshold, path: paths[box][seat] });
            }
        }
    }

    let frameCount = 1;
    for (const announcement of announcements) {
        for (const start of announcement.starts) {
            for (const seat of seatIds) {
                const signalEndExclusive = start
                    + announcement.program.length
                    + paths[announcement.box][seat].length
                    - 1;
                frameCount = Math.max(frameCount, signalEndExclusive);
            }
            const ownArrival = arrivals[pathKey(announcement.box, announcement.seat)];
            if (ownArrival.status === 'detected') {
                const guardEndExclusive = start + ownArrival.index
                    + announcement.guardOffset + announcement.guardLength;
                frameCount = Math.max(frameCount, guardEndExclusive);
            }
        }
    }

    return {
        format: SCHEDULE_PROOF_FORMAT,
        sampleRate,
        threshold,
        maskingLimit,
        seatPeakLimit,
        boxSendLimit: defaultBoxLimit,
        protectionLength: defaultProtectionLength,
        announcements,
        boxIds,
        seatIds,
        paths,
        boxLimits,
        arrivals,
        missingArrivals,
        frameCount,
    };
}

function contributionAt(rendered, seat, sample) {
    const localIndex = sample - rendered.start;
    if (localIndex < 0 || localIndex >= rendered.convolution.length)
        return 0;
    return rendered.convolution[localIndex];
}

function sourceRef(announcement, start, contribution, terms = []) {
    return {
        announcementId: announcement.id,
        label: announcement.label,
        box: announcement.box,
        seat: announcement.seat,
        start,
        contribution,
        terms,
    };
}

/** Evaluate one concrete assignment: starts are in announcement work-order order. */
export function evaluateAssignment(caseInput, assignment) {
    const c = caseInput && caseInput.announcements && caseInput.paths ? caseInput
        : normalizeScheduleCase(caseInput);
    const starts = c.announcements.map((announcement, index) => {
        const value = Array.isArray(assignment)
            ? assignment[index]
            : assignment?.[announcement.id] ?? assignment?.[index];
        const start = integer(value, 0, 1_000_000, `${announcement.label}起播样点`);
        requireThat(announcement.starts.includes(start), `${announcement.label}未选择允许的起播样点。`);
        return start;
    });

    const seatMix = Object.fromEntries(c.seatIds.map(seat => [seat, new Float64Array(c.frameCount)]));
    const boxMix = Object.fromEntries(c.boxIds.map(box => [box, new Float64Array(c.frameCount)]));
    const rendered = c.announcements.map((announcement, index) => {
        const start = starts[index];
        const send = boxMix[announcement.box];
        for (let p = 0; p < announcement.program.length; p += 1)
            send[start + p] += announcement.program[p];

        const bySeat = {};
        for (const seat of c.seatIds) {
            const path = c.paths[announcement.box][seat];
            const convolution = convolveSigned(announcement.program, path);
            const target = seatMix[seat];
            for (let k = 0; k < convolution.length; k += 1)
                target[start + k] += convolution[k];
            bySeat[seat] = { start, convolution, path };
        }
        return { announcement, start, bySeat };
    });

    const violations = [];

    for (let i = 0; i < c.announcements.length; i += 1) {
        const protectedAnnouncement = c.announcements[i];
        const chosen = rendered[i];
        const arrival = c.arrivals[pathKey(protectedAnnouncement.box, protectedAnnouncement.seat)];
        if (!arrival || arrival.status !== 'detected') {
            violations.push({
                kind: 'first-arrival-missing',
                protectedAnnouncementId: protectedAnnouncement.id,
                protectedLabel: protectedAnnouncement.label,
                box: protectedAnnouncement.box,
                seat: protectedAnnouncement.seat,
                threshold: c.threshold,
            });
            continue;
        }

        const windowStart = chosen.start + arrival.index + protectedAnnouncement.guardOffset;
        const windowEnd = windowStart + protectedAnnouncement.guardLength;
        for (let sample = windowStart; sample < windowEnd; sample += 1) {
            if (sample < 0 || sample >= c.frameCount)
                continue;
            let otherSignedSum = 0;
            const sources = [];
            for (let j = 0; j < rendered.length; j += 1) {
                if (j === i)
                    continue;
                const source = rendered[j];
                const route = source.bySeat[protectedAnnouncement.seat];
                const contribution = contributionAt(route, protectedAnnouncement.seat, sample);
                if (contribution !== 0) {
                    otherSignedSum += contribution;
                    const terms = collectConvolutionTerms(
                        source.announcement.program,
                        route.path,
                        source.start,
                        sample,
                    );
                    sources.push(sourceRef(source.announcement, source.start, contribution, terms));
                }
            }
            if (Math.abs(otherSignedSum) > c.maskingLimit + FLOAT_EPSILON) {
                violations.push({
                    kind: 'masking',
                    protectedAnnouncementId: protectedAnnouncement.id,
                    protectedLabel: protectedAnnouncement.label,
                    seat: protectedAnnouncement.seat,
                    arrivalSample: arrival.index,
                    window: [windowStart, windowEnd],
                    sample,
                    timeSeconds: sample / c.sampleRate,
                    limit: c.maskingLimit,
                    actualOtherSignedSum: otherSignedSum,
                    absoluteOtherSum: Math.abs(otherSignedSum),
                    sources,
                });
            }
        }
    }

    const seats = c.seatIds.map(seat => {
        const samples = seatMix[seat];
        let peak = 0;
        const peakSamples = [];
        const overLimitSamples = [];
        for (let sample = 0; sample < samples.length; sample += 1) {
            const absolute = Math.abs(samples[sample]);
            if (absolute > peak) {
                peak = absolute;
                peakSamples.length = 0;
                peakSamples.push(sample);
            } else if (absolute === peak) {
                peakSamples.push(sample);
            }
            if (absolute > c.seatPeakLimit + FLOAT_EPSILON)
                overLimitSamples.push(sample);
        }

        for (const sample of overLimitSamples) {
            const sources = [];
            for (const source of rendered) {
                const route = source.bySeat[seat];
                const contribution = contributionAt(route, seat, sample);
                if (contribution !== 0) {
                    const terms = collectConvolutionTerms(
                        source.announcement.program, route.path, source.start, sample,
                    );
                    sources.push(sourceRef(source.announcement, source.start, contribution, terms));
                }
            }
            violations.push({
                kind: 'seat-peak',
                seat,
                sample,
                timeSeconds: sample / c.sampleRate,
                limit: c.seatPeakLimit,
                actualSignedSample: samples[sample],
                absolutePeak: Math.abs(samples[sample]),
                sources,
            });
        }

        return {
            id: seat,
            samples: Array.from(samples),
            peak,
            peakSamples,
            limit: c.seatPeakLimit,
            overLimitSamples,
        };
    });

    const boxes = c.boxIds.map(box => {
        const samples = boxMix[box];
        const limit = c.boxLimits[box];
        let peak = 0;
        const peakSamples = [];
        const overLimitSamples = [];
        for (let sample = 0; sample < samples.length; sample += 1) {
            const absolute = Math.abs(samples[sample]);
            if (absolute > peak) {
                peak = absolute;
                peakSamples.length = 0;
                peakSamples.push(sample);
            } else if (absolute === peak) {
                peakSamples.push(sample);
            }
            if (absolute > limit + FLOAT_EPSILON)
                overLimitSamples.push(sample);
        }

        for (const sample of overLimitSamples) {
            const sources = rendered
                .filter(source => source.announcement.box === box)
                .map(source => {
                    const programIndex = sample - source.start;
                    if (programIndex < 0 || programIndex >= source.announcement.program.length)
                        return null;
                    return sourceRef(
                        source.announcement,
                        source.start,
                        source.announcement.program[programIndex],
                        [{
                            programIndex,
                            pathIndex: null,
                            programValue: source.announcement.program[programIndex],
                            pathValue: 1,
                            signedContribution: source.announcement.program[programIndex],
                        }],
                    );
                })
                .filter(Boolean);
            violations.push({
                kind: 'box-send-peak',
                box,
                sample,
                timeSeconds: sample / c.sampleRate,
                limit,
                actualSignedSample: samples[sample],
                absolutePeak: Math.abs(samples[sample]),
                sources,
            });
        }

        return { id: box, samples: Array.from(samples), peak, peakSamples, limit, overLimitSamples };
    });

    let soundEndExclusive = 0;
    let guardEndExclusive = 0;
    for (const chosen of rendered) {
        const a = chosen.announcement;
        for (const seat of c.seatIds) {
            soundEndExclusive = Math.max(
                soundEndExclusive,
                chosen.start + a.program.length + c.paths[a.box][seat].length - 1,
            );
        }
        const arrival = c.arrivals[pathKey(a.box, a.seat)];
        if (arrival?.status === 'detected') {
            guardEndExclusive = Math.max(
                guardEndExclusive,
                chosen.start + arrival.index + a.guardOffset + a.guardLength,
            );
        }
    }

    let lastNonZeroSample = -1;
    for (const seat of seats) {
        for (let sample = seat.samples.length - 1; sample >= 0; sample -= 1) {
            if (seat.samples[sample] !== 0) {
                lastNonZeroSample = Math.max(lastNonZeroSample, sample);
                break;
            }
        }
    }

    return {
        ok: violations.length === 0,
        starts: [...starts],
        assignment: c.announcements.map((a, index) => ({
            order: a.order,
            id: a.id,
            label: a.label,
            box: a.box,
            seat: a.seat,
            start: starts[index],
        })),
        sampleRate: c.sampleRate,
        frameCount: c.frameCount,
        soundEndExclusive,
        lastSoundSample: soundEndExclusive - 1,
        lastNonZeroSample,
        guardEndExclusive,
        arrivals: c.announcements.map(a => ({
            announcementId: a.id,
            label: a.label,
            box: a.box,
            seat: a.seat,
            arrival: c.arrivals[pathKey(a.box, a.seat)],
        })),
        seats,
        boxes,
        violations,
    };
}

function compareReports(best, candidate) {
    if (candidate.soundEndExclusive !== best.soundEndExclusive)
        return candidate.soundEndExclusive < best.soundEndExclusive ? -1 : 1;
    for (let i = 0; i < best.starts.length; i += 1) {
        if (candidate.starts[i] !== best.starts[i])
            return candidate.starts[i] < best.starts[i] ? -1 : 1;
    }
    return 0;
}

function cartesian(choices) {
    const result = [[]];
    for (const options of choices) {
        const next = [];
        for (const prefix of result) {
            for (const value of options)
                next.push([...prefix, value]);
        }
        result.length = 0;
        result.push(...next);
    }
    return result;
}

function diagnosticReport(report) {
    return {
        starts: report.starts,
        assignment: report.assignment,
        soundEndExclusive: report.soundEndExclusive,
        violations: report.violations.map(v => ({
            kind: v.kind,
            protectedAnnouncementId: v.protectedAnnouncementId,
            protectedLabel: v.protectedLabel,
            seat: v.seat,
            box: v.box,
            arrivalSample: v.arrivalSample,
            window: v.window,
            sample: v.sample,
            timeSeconds: v.timeSeconds,
            limit: v.limit,
            actual: v.actualOtherSignedSum ?? v.actualSignedSample,
            absolute: v.absoluteOtherSum ?? v.absolutePeak,
            sources: v.sources.map(s => ({
                announcementId: s.announcementId,
                label: s.label,
                box: s.box,
                start: s.start,
                contribution: s.contribution,
                terms: s.terms,
            })),
        })),
    };
}

export function solveScheduleProof(raw, options = {}) {
    const c = normalizeScheduleCase(raw);
    if (c.missingArrivals.length > 0) {
        return {
            ok: false,
            status: 'rerecord-required',
            format: SCHEDULE_PROOF_FORMAT,
            missingArrivals: c.missingArrivals,
            message: '存在未达到首达门槛的通路，须按同一零帧补录后再排播。',
        };
    }

    const combinations = cartesian(c.announcements.map(a => a.starts));
    let best = null;
    let feasibleCount = 0;
    const diagnostics = [];
    const diagnosticLimit = options.diagnosticLimit ?? 32;

    for (const starts of combinations) {
        const report = evaluateAssignment(c, starts);
        if (report.ok) {
            feasibleCount += 1;
            if (!best || compareReports(best, report) < 0)
                best = report;
        } else if (diagnostics.length < diagnosticLimit) {
            diagnostics.push(diagnosticReport(report));
        }
    }

    if (!best) {
        return {
            ok: false,
            status: 'no-solution',
            format: SCHEDULE_PROOF_FORMAT,
            evaluated: combinations.length,
            feasibleCount: 0,
            seatIds: c.seatIds,
            boxIds: c.boxIds,
            arrivals: c.arrivals,
            diagnostics,
            message: '没有同时满足保护窗、席位峰值和箱送播幅值的排播；以下为冲突样点与来源。',
        };
    }

    return {
        ok: true,
        status: 'signed',
        format: SCHEDULE_PROOF_FORMAT,
        evaluated: combinations.length,
        feasibleCount,
        rejectedDiagnostics: diagnostics,
        selected: best,
        waveforms: selectedWaveforms({ selected: best }),
        selection: {
            rule: '先最小化实声结束排他帧；同帧时按工单顺序比较起播样点元组（升序）。',
            soundEndExclusive: best.soundEndExclusive,
            starts: [...best.starts],
        },
        arrivals: Object.fromEntries(Object.entries(c.arrivals).map(([key, value]) => [key, value])),
        seatIds: c.seatIds,
        boxIds: c.boxIds,
    };
}

/** Selected waveforms trimmed to the selected schedule's complete sound span. */
export function selectedWaveforms(result) {
    const report = result.selected;
    const length = report.soundEndExclusive;
    return {
        length,
        sampleRate: report.sampleRate,
        seats: report.seats.map(seat => ({
            id: seat.id,
            samples: seat.samples.slice(0, length),
            peak: seat.peak,
            peakSamples: seat.peakSamples.filter(i => i < length),
            limit: seat.limit,
        })),
        boxes: report.boxes.map(box => ({
            id: box.id,
            samples: box.samples.slice(0, length),
            peak: box.peak,
            peakSamples: box.peakSamples.filter(i => i < length),
            limit: box.limit,
        })),
    };
}
