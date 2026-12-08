import { applyGain, protectionGain } from './align.js';

// 试拨表附两路试听：预测原接线 与 改线（选中配置）。防过载前各窗已在计划里达标，
// 两条声轨共用同一保护增益。无解时两路同为原接线。
export function trialMixes(spec, plan) {
    const original = plan.original.pcm;
    const rewired = plan.feasible ? plan.selected.pcm : plan.original.pcm;
    const gain = protectionGain(original, rewired);
    return {
        gain,
        length: original.length,
        original: applyGain(original, gain),
        rewired: applyGain(rewired, gain),
        rewiredAvailable: plan.feasible,
    };
}

// 签后立体声：左为预测原接线，右为现场声，共用保护增益。
export function signedMixes(plan, live, gain) {
    return { left: applyGain(plan.original.pcm, gain), right: applyGain(live, gain), gain };
}
