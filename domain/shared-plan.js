// 剧场同一只箱 · 全席共用一档反射补偿的领域运算。
//
// 模型（与工单一致）：
//  - 各席交同一采样率、同一发射零点（样点下标 0）的完整单声道脉冲响应，
//    零点前无声；数组值即按脉冲幅度换算后的有符号单位响应。
//  - 原搜索窗内取 |v| 首次达到直达门槛的整样点与极性；无首达则补录、停签。
//  - 共用补偿滤波器 c = δ0 + Σ a_d·δ_d，原声系数 c[0] = 1；
//    至多 8 个互异正整样点迟后，每个迟后至多 6 档实系数且必须含零档；
//    附加绝对值总和 Σ|a_d| ≤ 预算。
//  - 补偿后席响应 y = h * c；区间（0..实际最大迟后）外系数为零，
//    评估尾长到“原录末尾 + 实际最大迟后”。
//  - 首达起、长度为 directWindow 的直达窗内，逐点变化 |y[n]-h[n]| ≤ tolerance。
//  - 窗后全尾（含补偿新增尾响）平方和即该席反射能量；
//    优化按字典序：最小化最坏席能量 → 最小化附加绝对值总和 → 工单档序。

import { peak } from './signal.js';

export const EPS = 1e-12;

export function fmt(value, places = 6) {
    return Number.isFinite(value) ? String(Number(value.toFixed(places))) : '—';
}

export function convolve(a, b) {
    const out = new Array(Math.max(0, a.length + b.length - 1)).fill(0);
    for (let i = 0; i < a.length; i++) {
        if (a[i] === 0) continue;
        for (let j = 0; j < b.length; j++) out[i + j] += a[i] * b[j];
    }
    return out;
}

export function lastNonZeroIndex(samples) {
    for (let i = samples.length - 1; i >= 0; i--) if (samples[i] !== 0) return i;
    return -1;
}

export function padded(values, length) {
    const out = new Array(Math.max(length, values.length)).fill(0);
    values.forEach((v, i) => { out[i] = v; });
    return out;
}

// 原搜索窗内，绝对值首次达到门槛的整样点及极性。
export function detectFirstArrival(response, threshold, searchWindow = null) {
    const start = searchWindow && Number.isInteger(searchWindow.start)
        ? Math.max(0, searchWindow.start) : 0;
    const end = searchWindow && Number.isInteger(searchWindow.end)
        ? Math.min(response.length - 1, searchWindow.end) : response.length - 1;
    for (let n = start; n <= end; n++) {
        const value = response[n];
        if (Number.isFinite(value) && Math.abs(value) >= threshold) {
            return { sample: n, value, amplitude: Math.abs(value), polarity: value < 0 ? -1 : 1 };
        }
    }
    return null;
}

function positiveInteger(value, label) {
    if (!Number.isInteger(value) || value < 1) throw new Error(`${label}须为正整样点。`);
    return value;
}

function finiteNumber(value, label, { min = -Infinity, max = Infinity, nonNegative = false } = {}) {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${label}须为有限实数。`);
    if (nonNegative && value < 0) throw new Error(`${label}不得为负。`);
    if (value < min || value > max) throw new Error(`${label}超出允许范围。`);
    return value;
}

// 校验并规范化工单；不修改入参。
export function normalizeWorkOrder(raw) {
    if (!raw || typeof raw !== 'object') throw new Error('补偿工单须为对象。');
    const rate = Number.isInteger(raw.rate) && raw.rate >= 1 && raw.rate <= 192000 ? raw.rate : 48000;
    const threshold = finiteNumber(raw.threshold, '直达门槛', { min: 1e-12 });
    const directWindow = positiveInteger(raw.directWindow, '直达窗长度');
    const tolerance = raw.tolerance === undefined ? 0
        : finiteNumber(raw.tolerance, '直达窗容差', { nonNegative: true });
    const budget = finiteNumber(raw.budget, '附加预算', { nonNegative: true });

    if (!Array.isArray(raw.delays) || raw.delays.length < 1 || raw.delays.length > 8)
        throw new Error('迟后档须为 1–8 个互异的正整样点。');
    const seenDelays = new Set();
    const delays = raw.delays.map(slot => {
        const delay = positiveInteger(slot?.delay, '迟后样点');
        if (seenDelays.has(delay)) throw new Error(`迟后 ${delay} 样点重复，须互异。`);
        seenDelays.add(delay);
        if (!Array.isArray(slot.levels) || slot.levels.length < 1 || slot.levels.length > 6)
            throw new Error(`迟后 ${delay} 的系数档须为 1–6 档。`);
        const levels = slot.levels.map((coefficient, i) =>
            finiteNumber(coefficient, `迟后 ${delay} 第 ${i + 1} 档系数`));
        if (!levels.some(v => v === 0)) throw new Error(`迟后 ${delay} 的系数档须含零档。`);
        return { delay, levels };
    });

    if (!Array.isArray(raw.seats) || raw.seats.length < 1 || raw.seats.length > 8)
        throw new Error('席位须为 1–8 个。');
    const seenNames = new Set();
    const seats = raw.seats.map((seat, i) => {
        const name = typeof seat?.name === 'string' && seat.name.trim() ? seat.name.trim() : `席位${i + 1}`;
        if (seenNames.has(name)) throw new Error(`席位名称重复：${name}`);
        seenNames.add(name);
        if (!Array.isArray(seat.response) || seat.response.length < 1 || seat.response.length > 65536)
            throw new Error(`${name} 的脉冲响应须为 1–65536 个样点。`);
        const response = seat.response.map((v, j) => {
            if (typeof v !== 'number' || !Number.isFinite(v))
                throw new Error(`${name} 第 ${j} 样点不是有限实数。`);
            return v;
        });
        const end = Number.isInteger(seat.end) ? seat.end : response.length - 1;
        if (end < 0 || end >= response.length) throw new Error(`${name} 的录音结束样点越界。`);
        return { id: seat.id ?? `S${i + 1}`, name, response, end };
    });

    const programs = Array.isArray(raw.programs) ? raw.programs.map((program, i) => {
        if (!Array.isArray(program?.samples) || program.samples.length < 1 || program.samples.length > 65536)
            throw new Error(`节目 ${i + 1} 的 PCM 须为非空样点数组。`);
        const samples = program.samples.map((v, j) => {
            if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`节目 ${i + 1} 第 ${j} 样点非法。`);
            return v;
        });
        return { id: program.id ?? `P${i + 1}`, name: typeof program.name === 'string' ? program.name : `节目${i + 1}`, samples };
    }) : [];

    return {
        kind: raw.kind ?? 'shared-reflection-compensation',
        rate,
        emissionZero: Number.isInteger(raw.emissionZero) ? raw.emissionZero : 0,
        threshold, directWindow, tolerance, budget,
        searchWindow: raw.searchWindow ?? null,
        delays, seats, programs,
        defaultSeat: raw.defaultSeat ?? seats[0].id,
        defaultProgram: raw.defaultProgram ?? programs[0]?.id ?? null,
    };
}

// 由各迟后所选档位构造共用滤波器：c[0]=1，仅非零档形成实际抽头。
export function buildFilter(choices) {
    const active = choices.filter(ch => ch.coefficient !== 0);
    const actualMaxDelay = active.reduce((max, ch) => Math.max(max, ch.delay), 0);
    const filter = new Array(actualMaxDelay + 1).fill(0);
    filter[0] = 1; // 原声系数恒为一
    for (const ch of active) filter[ch.delay] = ch.coefficient;
    return { filter, actualMaxDelay, active };
}

function evaluateSeat(seat, firstArrival, filter, actualMaxDelay, cfg) {
    const h = seat.response;
    const y = convolve(h, filter);
    const f = firstArrival.sample;
    const windowSamples = [];
    let maxDirectChange = 0;
    for (let k = 0; k < cfg.directWindow; k++) {
        const n = f + k;
        const original = h[n] ?? 0;
        const compensated = y[n] ?? 0;
        const change = compensated - original;
        windowSamples.push({ sample: n, original, compensated, change });
        maxDirectChange = Math.max(maxDirectChange, Math.abs(change));
    }

    // 窗后全尾：直达窗之后，一直到原录末尾 + 实际最大迟后。
    const tailStart = f + cfg.directWindow;
    const tailEnd = seat.end + actualMaxDelay;
    const tail = [];
    let energy = 0;
    for (let n = tailStart; n <= tailEnd; n++) {
        const value = y[n] ?? 0;
        tail.push({ sample: n, value });
        energy += value * value;
    }

    // 不补偿（恒等档）时的原反射能量，尾长只到原录末尾。
    const originalTail = [];
    let originalEnergy = 0;
    for (let n = tailStart; n <= seat.end; n++) {
        const value = h[n] ?? 0;
        originalTail.push({ sample: n, value });
        originalEnergy += value * value;
    }

    // 原录末尾之后新出现的晚响（补偿抽头把旧尾搬移/加权到更晚样点）。
    const newLateEchoes = [];
    for (let n = seat.end + 1; n <= tailEnd; n++) {
        const value = y[n] ?? 0;
        if (Math.abs(value) > EPS) newLateEchoes.push({ sample: n, value });
    }

    return {
        id: seat.id, name: seat.name, firstArrival,
        compensated: y, windowSamples, maxDirectChange,
        tailStart, tailEnd, tail, energy,
        originalTail, originalEnergy, newLateEchoes,
    };
}

function nearlyEqual(a, b) {
    return Math.abs(a - b) <= EPS * Math.max(1, Math.abs(a), Math.abs(b));
}

function compareRank(a, b) {
    if (!nearlyEqual(a.worstEnergy, b.worstEnergy))
        return a.worstEnergy < b.worstEnergy ? -1 : 1;
    if (!nearlyEqual(a.totalAbs, b.totalAbs))
        return a.totalAbs < b.totalAbs ? -1 : 1;
    return a.order - b.order; // 最后按工单档序
}

// 枚举全部档位组合并求字典序最优共用补偿。
export function solveSharedCompensation(rawWorkOrder) {
    const cfg = normalizeWorkOrder(rawWorkOrder);

    const arrivals = cfg.seats.map(seat => ({
        seat,
        firstArrival: detectFirstArrival(seat.response, cfg.threshold, cfg.searchWindow),
    }));
    const missing = arrivals.filter(x => x.firstArrival === null);
    if (missing.length > 0) {
        const names = missing.map(x => x.seat.name).join('、');
        return {
            status: 'blocked',
            reason: 'missing-first-arrival',
            message: `${names} 未检出达到门槛的首达，须先补录并停签，不生成共用补偿档。`,
            cfg,
            seats: arrivals.map(({ seat, firstArrival }) => ({ id: seat.id, name: seat.name, firstArrival })),
        };
    }
    const arrivalById = Object.fromEntries(arrivals.map(x => [x.seat.id, x.firstArrival]));

    // 按工单列出的迟后顺序、每档列出的系数顺序做笛卡尔枚举；order 即工单档序。
    let combos = [[]];
    for (const slot of cfg.delays) {
        const expanded = [];
        for (const prefix of combos) {
            slot.levels.forEach((coefficient, levelIndex) => {
                expanded.push([...prefix, { delay: slot.delay, coefficient, levelIndex }]);
            });
        }
        combos = expanded;
    }

    const candidates = combos.map((choices, order) => {
        const totalAbs = choices.reduce((sum, ch) => sum + Math.abs(ch.coefficient), 0);
        const { filter, actualMaxDelay } = buildFilter(choices);
        const seatReports = cfg.seats.map(seat =>
            evaluateSeat(seat, arrivalById[seat.id], filter, actualMaxDelay, cfg));
        const budgetOk = totalAbs <= cfg.budget + EPS;
        const windowOk = seatReports.every(rep => rep.maxDirectChange <= cfg.tolerance + EPS);
        const feasible = budgetOk && windowOk;
        const worstEnergy = Math.max(...seatReports.map(rep => rep.energy));
        const reasons = [];
        if (!budgetOk) reasons.push(`附加绝对值总和 ${fmt(totalAbs)} 超过预算 ${fmt(cfg.budget)}`);
        if (!windowOk) reasons.push('直达窗逐点变化超过容差');
        return {
            order, choices, totalAbs, filter, actualMaxDelay,
            seats: seatReports, worstEnergy,
            budgetOk, windowOk, feasible, reasons,
        };
    });

    const ranking = candidates.filter(c => c.feasible).sort(compareRank);
    const best = ranking[0];
    return {
        status: 'ready',
        cfg,
        candidates,
        ranking,
        best,
        plan: {
            choices: best.choices.map(ch => ({ delay: ch.delay, coefficient: ch.coefficient, levelIndex: ch.levelIndex })),
            filter: best.filter,
            actualMaxDelay: best.actualMaxDelay,
            totalAbs: best.totalAbs,
            budget: cfg.budget,
        },
        seats: best.seats,
        objective: { worstEnergy: best.worstEnergy, totalAbs: best.totalAbs, order: best.order },
    };
}

// 选席试听：同一单声节目分别与原单位响应 h、改单位响应 y = h*c 卷积，
// 自样点 0（真实发射零点）保留全尾。
export function auditionChannels({ program, seat, plan, ceiling = 0.98 }) {
    const source = Array.isArray(program) ? program : program.samples;
    const originalResponse = seat.response;
    const compensatedResponse = convolve(originalResponse, plan.filter); // y = h * c
    const before = convolve(source, originalResponse);                    // x * h
    const after = convolve(source, compensatedResponse);                 // x * y = x*h*c
    const sharedPeak = Math.max(peak(before), peak(after));
    // 共用原保护增益：两侧同一增益，仅在峰值超过保护上限时整体衰减。
    const gain = sharedPeak > ceiling ? ceiling / sharedPeak : 1;
    return {
        program: source,
        originalResponse, compensatedResponse,
        before, after, gain,
        peakBefore: peak(before), peakAfter: peak(after),
        lengthBefore: before.length, lengthAfter: after.length,
        lastBefore: lastNonZeroIndex(before), lastAfter: lastNonZeroIndex(after),
    };
}

// 左右声道等长对齐（短侧补零，不裁尾、不改零点），并施加同一保护增益。
export function alignedStereo(channels) {
    const length = Math.max(channels.before.length, channels.after.length);
    const left = padded(channels.before, length).map(v => v * channels.gain);
    const right = padded(channels.after, length).map(v => v * channels.gain);
    return { left, right, length };
}

// 输出样点 n 处的全部卷积项（用于核对两个节目脉冲的相叠）。
export function convolutionTerms(program, response, n) {
    const terms = [];
    for (let i = 0; i < program.length; i++) {
        const j = n - i;
        if (j >= 0 && j < response.length) {
            const term = program[i] * response[j];
            if (term !== 0) terms.push({
                programIndex: i, responseIndex: j,
                programValue: program[i], responseValue: response[j], term,
            });
        }
    }
    return terms;
}

// 至少两个非零卷积项叠加的样点。
export function overlapPoints(program, channel, response) {
    const points = [];
    for (let n = 0; n < channel.length; n++) {
        const terms = convolutionTerms(program, response, n);
        if (terms.length >= 2) points.push({ sample: n, value: channel[n], terms });
    }
    return points;
}
