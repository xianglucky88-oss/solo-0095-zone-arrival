import { windowRms } from './audition-plan.js';
import { protectionGain } from './align.js';

// 正式签单核验：同试音、同会话零点的全开实录。
export function verifyRecording(spec, plan, recording) {
    const checks = [];
    const note = (id, label, passed, detail) => checks.push({ id, label, passed: !!passed, detail });
    note('session', '同会话零点', recording.origin === spec.zero, `实录零点 ${recording.origin}，会话零点 ${spec.zero}`);
    note('polarity', '实拨极性合表', recording.signs.length === plan.selected.signs.length && recording.signs.every((sign, i) => sign === plan.selected.signs[i]), `实拨 [${recording.signs.join(', ')}] 对表 [${plan.selected.signs.join(', ')}]`);
    // 实录足全长：不少于预测全开混音长度。
    note('length', '实录足全长', recording.pcm.length >= plan.length, `实录 ${recording.pcm.length} 样点，全长 ${plan.length}`);
    const windowRows = spec.windows.map(window => {
        const predicted = windowRms(plan.selected.pcm, window);
        const measured = windowRms(recording.pcm, window);
        const floorOk = measured >= window.floor;
        const error = predicted > 1e-12 ? Math.abs(measured - predicted) / predicted : Math.abs(measured - predicted);
        const errorOk = error <= spec.tolerance;
        return { name: window.name, floor: window.floor, predicted, measured, error, floorOk, errorOk };
    });
    note('floor', '各窗实录均方根达标', windowRows.every(row => row.floorOk), '逐窗见试音核验表');
    note('error', '对预测的均方根误差在容限内', windowRows.every(row => row.errorOk), `容限 ${spec.tolerance}`);
    return {
        passed: plan.feasible && checks.every(check => check.passed) && windowRows.every(row => row.floorOk && row.errorOk),
        checks,
        windows: windowRows,
        gain: protectionGain(plan.original.pcm, recording.pcm),
    };
}
