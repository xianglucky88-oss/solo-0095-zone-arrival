import { integer, finite, sequence, revision, requireThat } from './guard.js';
import { center, energy } from './signal.js';
export function input(raw) {
    revision(raw);
    const rate = integer(raw.rate, 8000, 96000, '采样率');
    const [start, end] = sequence(raw.window, 2, 2, '搜索窗');
    integer(start, 1, 8191, '首样点');
    integer(end, start + 2, 8192, '末样点');
    const pcm = (values, min, max, label) => sequence(values, min, max, label).map(v => finite(v, -1, 1, label));
    const probe = center(pcm(raw.probe, 8, 256, '参考脉冲'));
    requireThat(energy(probe) > 1e-8, '参考脉冲需要可测的变化。');
    const names = new Set();
    const zones = sequence(raw.zones, 1, 8, '分区').map(row => {
        requireThat(typeof row?.name === 'string' && row.name.trim() && row.name.length <= 40 && !names.has(row.name), '分区名称须唯一且为 1–40 字。');
        names.add(row.name);
        return { name: row.name, pcm: pcm(row.pcm, end + probe.length, 65536, '录音') };
    });
    requireThat((end - start + 1) * zones.length * probe.length <= 3500000, '搜索窗和分区超出运算预算。');
    return { rate, start, end, zones, probe, threshold: finite(raw.correlation, .1, 1, '相关门槛'), floor: finite(raw.minAmplitude, .01, 1, '直达增益门槛'), budget: integer(raw.maxDelay, 0, 8192, '延时预算') };
}
