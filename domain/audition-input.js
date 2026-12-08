import { integer, finite, sequence, revision, requireThat } from './guard.js';

// 解析并校验多驱动分频极性试音素材。独奏 PCM 与主素材同采样率、同会话时钟；
// 数字延时只在渲染时施加，未录进素材。
export function auditionInput(raw, rate) {
    revision(raw);
    requireThat(raw.audition && typeof raw.audition === 'object', '试音段须包含 audition 对象。');
    const section = raw.audition;
    const pcm = (values, min, max, label) => sequence(values, min, max, label).map(v => finite(v, -1, 1, label));
    const names = new Set();
    const unique = (name, label) => {
        requireThat(typeof name === 'string' && name.trim() && name.length <= 40 && !names.has(name), `${label}名称须唯一且为 1–40 字。`);
        names.add(name);
    };
    const cabinets = sequence(section.cabinets, 2, 8, '试音箱').map((row, index) => {
        requireThat(row && typeof row === 'object', '试音箱记录无效。');
        unique(row.name, '试音箱');
        // 参考箱（输入次序第 0 只）保持原极性、发声零点不偏移。
        if (index === 0)
            requireThat(row.delay === undefined || row.delay === 0, '参考箱保持原接线，数字延时须为 0。');
        return {
            name: row.name,
            pcm: pcm(row.pcm, 1, 65536, '独奏 PCM'),
            delay: index === 0 ? 0 : finite(row.delay, 0, 8192, '数字延时'),
            reference: index === 0,
        };
    });
    const globalFloor = section.minRms === undefined ? null : finite(section.minRms, 0, 1, '交接窗均方根下限');
    const windowNames = new Set();
    const windows = sequence(section.windows, 1, 64, '交接窗').map(row => {
        requireThat(row && typeof row === 'object', '交接窗记录无效。');
        requireThat(typeof row.name === 'string' && row.name.trim() && row.name.length <= 40 && !windowNames.has(row.name), '交接窗名称须唯一且为 1–40 字。');
        windowNames.add(row.name);
        const start = integer(row.start, 0, 1_000_000, '交接窗起点');
        const end = integer(row.end, start + 1, start + 65536, '交接窗终点');
        const floor = finite(row.minRms ?? globalFloor ?? NaN, 1e-9, 1, '交接窗均方根下限');
        return { name: row.name, start, end, floor };
    });
    // 会话时钟上互不重叠的半开窗。
    for (let i = 1; i < windows.length; i++)
        requireThat(windows[i].start >= windows[i - 1].end, '交接窗在会话时钟上互不重叠（半开窗）。');
    const tolerance = finite(section.tolerance, 0, 2, '均方根误差容限');
    // 会话零点以会话时钟样点计；实录和预测都相对该零点。
    const zero = integer(section.sessionZero ?? 0, 0, 1_000_000, '会话零点');
    const lives = !Array.isArray(section.live) || section.live.length === 0 ? [] : sequence(section.live, 1, 16, '现场候选').map(row => {
        requireThat(row && typeof row === 'object', '现场候选记录无效。');
        requireThat(Array.isArray(row.signs) && row.signs.length === cabinets.length, '现场候选极性须逐箱给出。');
        return {
            id: String(row.id ?? ''),
            capturedAt: integer(row.capturedAt, 0, Number.MAX_SAFE_INTEGER, '采集时点'),
            origin: integer(row.origin ?? zero, 0, 1_000_000, '实录零点'),
            signs: row.signs.map(value => requireThat(value === 1 || value === -1, '实拨极性只能为 +1 或 -1。') || value),
            pcm: pcm(row.pcm, 1, 65536, '现场实录'),
        };
    });
    requireThat(cabinets.reduce((cost, cabinet) => cost + cabinet.pcm.length, 0) * windows.length <= 40_000_000, '试音独奏与交接窗超出运算预算。');
    return { rate, cabinets, windows, tolerance, zero, original: cabinets.map(() => 1), lives };
}
