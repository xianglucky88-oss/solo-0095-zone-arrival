// 两次独立试声的首达共同支持区间。
// 坐标一律以发射后样点计：传播峰 = 录音轴细化峰 - 发射零点。
// 每个合格峰在自身亚样点计时容差（含边界）内支持一个闭区间，
// 两次同号峰支持区间的交集即该席的首达范围；单点也合法。

const EPS = 1e-12;

export function signOf(value) {
    if (value === null || value === undefined || Number.isNaN(Number(value)))
        return 0;
    return Number(value) < 0 ? -1 : 1;
}

// 把一条试声证据归一化为发射后坐标下的支持区间。
// 证据可以给录音轴峰位 { zero, peak }，也可以直接给传播峰 { arrival }。
export function normalizeTake(take = {}, seat = {}) {
    const zero = Number.isFinite(Number(take.zero)) ? Number(take.zero) : 0;
    const tolerance = Number(take.tolerance ?? take.tol ?? seat.tolerance ?? 0);
    const direct = take.arrival ?? take.propagation ?? take.time ?? take.propagated;
    const peak = Number.isFinite(Number(direct))
        ? Number(direct)
        : Number(take.peak);
    if (!Number.isFinite(peak))
        return null;
    const propagation = Number.isFinite(Number(direct)) ? peak : peak - zero;
    const polarity = take.polarity ?? take.sign ?? take.polaritySign
        ?? (Number.isFinite(Number(take.gain)) ? Math.sign(Number(take.gain)) : 1);
    const pol = signOf(polarity) || 1;
    const tol = Math.max(0, tolerance);
    return {
        index: take.index,
        zero,
        peak,
        propagation,
        tolerance: tol,
        polarity: pol,
        low: propagation - tol,
        high: propagation + tol,
    };
}

// 两个闭区间的共同支持范围（含边界）；无交集返回 null。
export function intersectRanges(a, b) {
    const low = Math.max(a.low ?? a[0], b.low ?? b[0]);
    const high = Math.min(a.high ?? a[1], b.high ?? b[1]);
    if (high + EPS < low)
        return null;
    return [low, high];
}

// 计算一席两次试声的首达范围。
// seat.takes 为两条试声证据；任一试声无合格峰、极性不同号或区间无交集均退出。
export function seatFirstArrival(seat = {}) {
    const rawTakes = seat.evidence ?? seat.takes ?? [];
    const takes = rawTakes
        .map(t => (t && t.support ? t.support : normalizeTake(t, seat)))
        .filter(Boolean);
    const qualified = rawTakes.filter(t => t && t.qualified !== false && !(t && t.reason));
    if (takes.length < 2 || qualified.length < 2)
        return { status: 'excluded', reason: 'missing-qualified-take', range: null, polarity: 0, supports: takes };
    const [first, second] = takes;
    if (first.polarity !== second.polarity || first.polarity === 0)
        return { status: 'excluded', reason: 'polarity-conflict', range: null, polarity: 0, supports: takes };
    const range = intersectRanges(first, second);
    if (!range)
        return { status: 'excluded', reason: 'no-common-support', range: null, polarity: first.polarity, supports: takes };
    return { status: 'ready', reason: null, range, polarity: first.polarity, supports: takes };
}

// 对整份素材的所有席计算首达，并把结果挂回席位。
export function evaluateSeats(document_) {
    const buses = document_.buses ?? [];
    const seats = [];
    for (const bus of buses) {
        for (const seat of bus.seats ?? []) {
            const firstArrival = seat.firstArrival
                ? (seat.firstArrival.status ? seat.firstArrival : seatFirstArrival(seat))
                : seatFirstArrival(seat);
            seats.push({
                id: seat.id,
                name: seat.name ?? seat.id,
                busId: bus.id,
                busName: bus.name ?? bus.id,
                tolerance: seat.tolerance ?? null,
                pcm: seat.pcm ?? null,
                takes: seat.takes ?? seat.evidence ?? [],
                firstArrival,
            });
        }
    }
    return seats;
}

// 首达证据的最早至最晚跨度（所有可测席范围端点的并集包络）。
export function evidenceSpan(readySeats) {
    if (!readySeats.length)
        return null;
    let low = Infinity, high = -Infinity;
    for (const seat of readySeats) {
        const [lo, hi] = seat.firstArrival.range;
        low = Math.min(low, lo);
        high = Math.max(high, hi);
    }
    return [low, high];
}
