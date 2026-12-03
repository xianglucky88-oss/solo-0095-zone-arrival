export function sample() {
    const probe = [0, 0.4, -0.7, 0.8, -0.55, 0.2, 0.09, -0.14, 0.07, 0.18, -0.11, 0];
    const zones = [['前场', 21, 0.67, 91], ['侧场', 52, -0.87, 117], ['后场', 77, 0.78, 132]].map(([name, delay, gain, echo], z) => {
        const pcm = Array.from({ length: 166 }, (_, i) => Math.sin(i * (1.83 + z * .116)) * .008);
        for (let i = 0; i < probe.length; i++) {
            pcm[delay + i] += probe[i] * gain;
            pcm[echo + i] += probe[i] * .23;
        }
        return { name, pcm: pcm.map(v => Number(v.toFixed(5))) };
    });
    return { version: 1, rate: 16000, window: [12, 96], correlation: .68, minAmplitude: .12, maxDelay: 45, probe, zones };
}
