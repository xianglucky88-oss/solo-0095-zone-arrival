export const milliseconds = (sample, rate) => sample * 1000 / rate;
export function delayFor(reading, target, budget) { return Math.max(0, Math.min(budget, target - reading.sample)); }
