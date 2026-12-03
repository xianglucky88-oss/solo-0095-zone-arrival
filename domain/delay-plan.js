import { delayFor } from './clock.js';
export function plan(measured, budget) {
    const values = measured.filter(x => x.reading).map(x => x.reading.sample);
    const ready = values.length > 0, first = ready ? Math.min(...values) : null, last = ready ? Math.max(...values) : null;
    const target = ready ? Math.min(last, first + budget) : null;
    return { target, first, last, rows: measured.map(zone => {
            if (!zone.reading)
                return { name: zone.name, status: 'unmeasured', delay: null, invert: null, endsAt: null, residual: null };
            const delay = delayFor(zone.reading, target, budget), endsAt = zone.reading.sample + delay, residual = endsAt - target;
            return { name: zone.name, status: residual > 1e-7 ? 'outside-budget' : 'aligned', delay, invert: zone.reading.polarity < 0, endsAt, residual };
        }) };
}
