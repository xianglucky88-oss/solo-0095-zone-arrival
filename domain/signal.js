export const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
export const mean = samples => samples.reduce((sum, value) => sum + value, 0) / samples.length;
export const center = samples => { const offset = mean(samples); return samples.map(v => v - offset); };
export const energy = samples => dot(samples, samples);
export const peak = samples => samples.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
