export function speakerSample() {
    return {
        kind: 'speaker-validation',
        version: 1,
        rate: 16000,
        interval: 1,
        singleLength: 3,
        pairLength: 2,
        protectionGain: 1.5,
        pressureLimit: 0.8,
        tiers: [0.5, 0.75, 1],
        segments: [
            { impulses: [1], pressure: [0.25, 0.25, -0.25, 0] },
            { impulses: [1, 1], pressure: [0.25, 1, 0.5, -0.25] },
            { impulses: [1, -0.5], pressure: [0.25, -0.125, -0.625, 0.125] },
        ],
    };
}
