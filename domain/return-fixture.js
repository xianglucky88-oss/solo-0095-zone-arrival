// 返送试音的标准校验向量：两对扬声器/话筒、三样点回响窗、单位试脉冲。
// 矩阵方向固定为 responses[扬声器][话筒][回响偏移]。
export const canonicalReturnOrder = {
  version: 1,
  sampleRate: 16000,
  pairCount: 2,
  windowSamples: 3,
  peakLimit: 0.5,
  weights: [2, 1],
  gainChoices: [
    [0.25, 0.5],
    [0.25, 0.5],
  ],
  pairNames: ['甲', '乙'],
  responses: [
    // 甲箱 -> 甲话筒、乙话筒
    [
      [0, 0.5, -0.25],
      [0, 0.25, 0],
    ],
    // 乙箱 -> 甲话筒、乙话筒
    [
      [0, 0.5, 0],
      [0, 0.5, 0],
    ],
  ],
  // 只有甲箱在第 0 样点播放单位节目脉冲；保留到第 4 样点（含）。
  programs: [
    [1, 0, 0, 0, 0],
    [0, 0, 0, 0, 0],
  ],
  throughSample: 4,
  protectionGain: 1,
};

export const canonicalExpectedSigning = {
  gains: [0.5, 0.25],
  worstPeaks: [0.5, 0.25],
  objective: 1.25,
  microphoneASample3BeforeWav: -19 / 256,
};
