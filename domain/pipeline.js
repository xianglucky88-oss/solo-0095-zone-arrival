import { input } from './input.js';
import { measure } from './measurement.js';
import { plan } from './delay-plan.js';
import { mixes } from './mix.js';
import { certifySpeaker } from './speaker-certification.js';
export function calibrate(raw) {
    if (raw?.kind === 'speaker-validation' || raw?.type === 'speaker-validation')
        return certifySpeaker(raw);
    const spec = input(raw), measured = spec.zones.map(zone => measure(spec, zone));
    const delay = plan(measured, spec.budget);
    return { spec, measured, delay, mix: mixes(measured, delay) };
}
