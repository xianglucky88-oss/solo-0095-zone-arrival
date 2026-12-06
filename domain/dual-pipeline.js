import { order } from './dual-order.js';
import { assertPositiveGain, classifyHigh, checkLane } from './dual-reconcile.js';
import { reconstruct, zeroWeights, arrival } from './dual-arrival.js';
import { listening } from './dual-listening.js';

// 双路到声证据主流程。
export function reconcile(raw, probe, window) {
    const spec = order(raw);
    assertPositiveGain(spec);
    const marks = classifyHigh(spec);

    // 每档低路独立做相容性检查；一套全段相容的换算只在该档通过时成立。
    const laneChecks = spec.lanes.map(lane => checkLane(spec, lane, marks));
    const compatibleChecks = laneChecks.filter(c => c.compatible);

    // 主重建曲线：好点原样；坏点优先用相容档换算，否则取允许量化幅值。
    const rebuilt = reconstruct(spec, marks, laneChecks);

    // 无相容档只认高路好点：坏点零权重，取峰时相关窗不读这些样点或其邻点。
    const weights = compatibleChecks.length ? rebuilt.values.map(() => 1) : zeroWeights(spec, marks);

    const result = arrival(spec, probe, rebuilt.values, weights, window);

    // 所有相容高路曲线均须支持同一最早合格峰、分样点首达和极性，才可校准并试听。
    const perLane = compatibleChecks.map(check => {
        const single = reconstruct(spec, marks, [check]);
        const w = single.values.map(() => 1);
        const r = arrival(spec, probe, single.values, w, window);
        return { lane: check.lane.name, reading: r.reading, status: r.status };
    });

    let calibrated = false;
    let gateReason = '';
    if (result.status === 'unmeasured') {
        gateReason = '全无峰按未测得。';
    } else if (compatibleChecks.length) {
        const ref = result.reading;
        const mismatch = perLane.find(p => !p.reading
            || p.reading.coarse !== ref.coarse
            || p.reading.polarity !== ref.polarity
            || Math.abs(p.reading.sample - ref.sample) > 0.1);
        if (mismatch) {
            gateReason = `相容档 ${mismatch.lane} 的首峰/分样点首达/极性不一致，须复测。`;
        } else {
            calibrated = true;
        }
    } else {
        // 无相容档：只认高路好点得到的峰，可校准但坏点在试听中间断。
        calibrated = true;
    }

    const monitor = calibrated ? listening(rebuilt, weights) : null;

    return {
        spec,
        marks,
        lanes: laneChecks.map(c => ({
            name: c.lane.name,
            compatible: c.compatible,
            points: c.points.length,
            spread: c.spread,
            maxError: c.maxError,
            reasons: c.reasons,
        })),
        rebuilt,
        weights,
        trace: result.trace,
        peaks: result.peaks,
        reading: result.reading,
        status: result.status,
        perLane,
        calibrated,
        gateReason,
        listening: monitor,
    };
}
