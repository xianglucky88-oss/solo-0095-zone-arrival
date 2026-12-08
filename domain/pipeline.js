import { input } from './input.js';
import { measure } from './measurement.js';
import { plan } from './delay-plan.js';
import { mixes } from './mix.js';
import { auditionInput } from './audition-input.js';
import { planAudition } from './audition-plan.js';
import { trialMixes } from './audition-mix.js';
import { createAuditionState, dispatchBatch } from './audition-batch.js';

export function calibrate(raw, now = () => Date.now()) {
    const spec = input(raw), measured = spec.zones.map(zone => measure(spec, zone));
    const delay = plan(measured, spec.budget);
    const result = { spec, measured, delay, mix: mixes(measured, delay) };
    // 多驱动分频极性试音为独立素材段；无该段时原工作流保持不变。
    if (raw.audition) {
        const audition = auditionInput(raw, spec.rate);
        const auditionPlan = planAudition(audition);
        const state = createAuditionState(now);
        const preferredIndex = Math.max(0, auditionPlan.options.findIndex(option => option.signs.every((sign, i) => sign === auditionPlan.selected.signs[i])));
        state.batch = dispatchBatch(state, preferredIndex);
        result.audition = { spec: audition, plan: auditionPlan, mixes: trialMixes(audition, auditionPlan), state };
    }
    return result;
}
