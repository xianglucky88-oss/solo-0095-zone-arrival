// 物理总线的延时档签档。
// 每条有可测席的总线从其有序档清单中选一个预算内整数档；
// 所有可测席共用一个目标到达样点 T（限在首达证据最早至最晚跨度内）。
// 残差按各席首达全范围计算：拨档 d 后范围平移 d，残差区间 = [lo+d-T, hi+d-T]。
// 目标：先最小化全场最大绝对残差，再最小化总线延时和，平手按总线清单顺序比较档序列。

const EPS = 1e-12;
const MAX_COMBINATIONS = 200000;

export function legalGears(bus = {}, budget = 0) {
    // gears 缺省时取预算内全部整数档；显式空清单即无候选档。
    const list = Array.isArray(bus.gears)
        ? bus.gears
        : Array.from({ length: Math.max(0, budget) + 1 }, (_, d) => d);
    const seen = new Set();
    const gears = [];
    for (const gear of list) {
        const d = Number(gear);
        if (!Number.isInteger(d) || d < 0 || d > budget)
            continue;
        if (seen.has(d))
            continue;
        seen.add(d);
        gears.push(d);
    }
    return gears;
}

function cartesian(lists) {
    let combos = [[]];
    for (const list of lists) {
        const next = [];
        for (const prefix of combos)
            for (const value of list)
                next.push([...prefix, value]);
        combos = next;
        if (combos.length > MAX_COMBINATIONS)
            throw new Error('候选档组合超出运算预算，请收窄总线档清单。');
    }
    return combos;
}

// 固定档分配下，在 T∈[spanLo, spanHi] 内求最小化最大绝对残差的目标样点。
export function optimalTarget(shiftedEndpoints, span) {
    const L = Math.min(...shiftedEndpoints.map(p => p[0]));
    const U = Math.max(...shiftedEndpoints.map(p => p[1]));
    const unconstrained = (L + U) / 2;
    const [spanLo, spanHi] = span;
    const target = Math.min(spanHi, Math.max(spanLo, unconstrained));
    const worst = Math.max(Math.abs(L - target), Math.abs(U - target));
    return { target, worst, L, U };
}

// 平手时按总线清单顺序逐档比较所选档序列（数值升序字典序，小者优先）。
export function compareGearSequences(a, b) {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const x = a[i] ?? 0, y = b[i] ?? 0;
        if (x !== y)
            return x < y ? -1 : 1;
    }
    return 0;
}

function better(candidate, best) {
    if (!best)
        return true;
    if (candidate.worst < best.worst - EPS)
        return true;
    if (candidate.worst > best.worst + EPS)
        return false;
    if (candidate.delaySum < best.delaySum)
        return true;
    if (candidate.delaySum > best.delaySum)
        return false;
    return compareGearSequences(candidate.sequence, best.sequence) < 0;
}

// signPlan({ buses, seats, budget })
// buses: [{ id, name, gears? }]，顺序即清单顺序；
// seats: evaluateSeats 的结果（含 firstArrival.status）。
export function signPlan({ buses = [], seats = [], budget = 0 } = {}) {
    const ready = seats.filter(s => s.firstArrival?.status === 'ready');
    const excluded = seats.filter(s => s.firstArrival?.status !== 'ready');
    const span = ready.length
        ? [Math.min(...ready.map(s => s.firstArrival.range[0])),
           Math.max(...ready.map(s => s.firstArrival.range[1]))]
        : null;

    const busRows = buses.map(bus => {
        const busSeats = ready.filter(s => s.busId === bus.id);
        const candidates = legalGears(bus, bus.budget ?? budget);
        return { id: bus.id, name: bus.name ?? bus.id, order: buses.indexOf(bus), candidates, busSeats, hasMeasurable: busSeats.length > 0 };
    });

    // 无可测席：停发，证据保留。
    if (!ready.length) {
        return {
            status: 'halted', haltReason: 'no-measurable-seats',
            target: null, worstResidual: null, delaySum: null, evidenceSpan: span,
            buses: busRows.map(r => ({ ...r, chosen: null, status: 'no-measurable-seats' })),
            seats: seats.map(s => seatRow(s, null, null)),
            assignment: {}, ranked: [],
        };
    }

    const active = busRows.filter(r => r.hasMeasurable);
    const deadBus = active.find(r => r.candidates.length === 0);
    if (deadBus) {
        // 任一有可测席总线无合法档：全套停发，保留测量证据。
        return {
            status: 'halted', haltReason: 'no-legal-gear', offendingBusId: deadBus.id,
            target: null, worstResidual: null, delaySum: null, evidenceSpan: span,
            buses: busRows.map(r => ({ ...r, chosen: null, status: r === deadBus ? 'no-legal-gear' : r.hasMeasurable ? 'no-legal-gear' : 'no-measurable-seats' })),
            seats: seats.map(s => seatRow(s, null, null)),
            assignment: {}, ranked: [],
        };
    }

    const lists = active.map(r => r.candidates);
    const combinations = cartesian(lists);
    const ranked = [];
    let best = null;
    for (const values of combinations) {
        const assignment = Object.fromEntries(active.map((r, i) => [r.id, values[i]]));
        const endpoints = ready.map(s => {
            const d = assignment[s.busId] ?? 0;
            const [lo, hi] = s.firstArrival.range;
            return [lo + d, hi + d];
        });
        const { target, worst } = optimalTarget(endpoints, span);
        const delaySum = values.reduce((sum, d) => sum + d, 0);
        const sequence = active.map(r => assignment[r.id]);
        const candidate = { assignment, target, worst, delaySum, sequence };
        ranked.push(candidate);
        if (better(candidate, best))
            best = candidate;
    }
    ranked.sort((a, b) => (a.worst - b.worst) || (a.delaySum - b.delaySum) || compareGearSequences(a.sequence, b.sequence));

    const assignment = best.assignment;
    const planSeats = seats.map(s => {
        if (s.firstArrival?.status !== 'ready')
            return seatRow(s, null, null);
        const d = assignment[s.busId] ?? 0;
        const [lo, hi] = s.firstArrival.range;
        const residualRange = [lo + d - best.target, hi + d - best.target];
        return {
            ...seatRow(s, d, best.target),
            firstArrival: [...s.firstArrival.range],
            polarity: s.firstArrival.polarity,
            residualRange,
            residualMax: Math.max(Math.abs(residualRange[0]), Math.abs(residualRange[1])),
        };
    });
    const planBuses = busRows.map(r => ({
        ...r,
        chosen: r.hasMeasurable ? assignment[r.id] : null,
        status: !r.hasMeasurable ? 'no-measurable-seats' : 'signed',
    }));

    return {
        status: 'signed', haltReason: null,
        target: best.target, worstResidual: best.worst, delaySum: best.delaySum,
        evidenceSpan: span,
        buses: planBuses, seats: planSeats,
        assignment, ranked: ranked.slice(0, 12),
    };
}

function seatRow(seat, gear, target) {
    const fa = seat.firstArrival;
    if (fa?.status === 'ready') {
        return {
            id: seat.id, name: seat.name, busId: seat.busId, busName: seat.busName,
            status: 'ready', reason: null,
            firstArrival: [...fa.range], polarity: fa.polarity,
            gear, target, residualRange: null, residualMax: null,
        };
    }
    return {
        id: seat.id, name: seat.name, busId: seat.busId, busName: seat.busName,
        status: 'excluded', reason: fa?.reason ?? 'unmeasured',
        firstArrival: null, polarity: 0, gear: null, target: null,
        residualRange: null, residualMax: null,
    };
}
