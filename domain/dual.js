// 双试声 · 物理总线签档的统一领域入口。
// 纯规则函数与完整工作流都可从这里导入；原单次校准仍在 domain/pipeline.js。
export { dualInput, measureTake } from './dual-input.js';
export { seatFirstArrival, evaluateSeats, evidenceSpan, normalizeTake, intersectRanges } from './first-arrival.js';
export { signPlan, legalGears, optimalTarget, compareGearSequences } from './bus-plan.js';
export { atSample, splatProbe } from './fractional.js';
export { protectGain, renderTakeChannels, axisIndex, axisSample, emissionAxis, buildSeatAudition, buildListening, AUDITION_CEILING } from './dual-audio.js';
export { dualSample, levelVariant, cancelJiaSupport, polarityConflictVariant, allUnsupported, cloneDocument, DUAL_PROBE, DUAL_RATE } from './dual-sample.js';
export { dualViews } from './dual-views.js';
export { dualProduct } from './dual-product.js';
export { loadDual as calibrateDual, loadDual, auditionFor } from './dual-pipeline.js';
