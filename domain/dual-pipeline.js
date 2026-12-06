import { dualInput, measureTake } from './dual-input.js';
import { evaluateSeats } from './first-arrival.js';
import { signPlan } from './bus-plan.js';
import { buildListening } from './dual-audio.js';

// 双试声总线签档完整工作流：校验 → 两次试声测量 → 席首达共同支持 → 总线签档 → 试听包。
export function loadDual(raw) {
    const spec = dualInput(raw);

    // 每席每试次走原相关链（带证据时直接采用测量记录）。
    const measuredBuses = spec.buses.map(bus => ({
        ...bus,
        seats: bus.seats.map(seat => {
            const measurements = seat.takes.map(take => measureTake(spec, take));
            const evidenceTakes = measurements.map(m => m.support
                ? { support: m.support, qualified: true }
                : { qualified: false, reason: 'no-qualified-peak' });
            return { ...seat, measurements, takes: evidenceTakes };
        }),
    }));

    const seats = evaluateSeats({ buses: measuredBuses });
    const plan = signPlan({
        buses: spec.buses.map(bus => ({ id: bus.id, name: bus.name, gears: bus.gears, budget: bus.budget })),
        seats,
        budget: spec.budget,
    });

    const result = { spec, measuredBuses, seats, plan };
    result.listening = buildListening(result, spec.rate);
    return result;
}

export function auditionFor(result, seatId) {
    return result.listening.get(seatId) ?? null;
}
