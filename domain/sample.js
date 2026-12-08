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

    // 多驱动分频极性试音：四只箱的独奏 PCM，同采样率、同监听位、同发声零点。
    // 数字延时未录进素材，渲染时按延时计划施加；交接窗为会话时钟上的半开窗。
    const length = 240;
    const soloLength = 200;
    const cabinets = [
        { name: '参考箱', delay: 0, burst: [[8, 1], [96, 1], [168, 1]] },
        { name: '低音箱', delay: 0, burst: [[8, -1], [96, -1], [168, -1]] },
        { name: '中音箱', delay: 7.25, burst: [[88, 1]] },
        { name: '高音箱', delay: 11.75, burst: [[156, 1]] },
    ].map((cabinet, index) => {
        const pcm = Array.from({ length: soloLength }, (_, i) => Number((Math.sin(i * (1.37 + index * .21)) * .004).toFixed(6)));
        const shape = [.5, .8, .62, -.31, .14];
        for (const [start, polarity] of cabinet.burst)
            shape.forEach((value, k) => { pcm[start + k] = Number((pcm[start + k] + value * polarity).toFixed(6)); });
        return { name: cabinet.name, delay: cabinet.delay, pcm };
    });
    const windows = [
        { name: '低频交接', start: 4, end: 12, minRms: .18 },
        { name: '中频交接', start: 92, end: 100, minRms: .08 },
        { name: '高频交接', start: 164, end: 172, minRms: .08 },
    ];

    return {
        version: 1, rate: 16000, window: [12, 96], correlation: .68, minAmplitude: .12, maxDelay: 45, probe, zones,
        audition: {
            sessionZero: 0, tolerance: .12, minRms: .08,
            cabinets, windows,
            // 未归属的现场候选：采集时点在批次开始后才可归属本批。
            live: [],
        },
        _lengthHint: length,
    };
}
