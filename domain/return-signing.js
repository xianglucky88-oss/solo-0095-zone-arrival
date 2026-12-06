// 返送试音签约领域：
// 1. 校验 N<=8 对设备、N×N 条有符号单位响应和三样点式回响窗；
// 2. 缺路、窗不全、窗内削顶、发声样点非零一律拒签；
// 3. 以一圈卷积的 l1 峰值界为约束，枚举每路至多六个非负增益档；
// 4. 最大化正权加权档位和，平手按话筒次序选择更高档。

export const MAX_RETURN_PAIRS = 8;
export const MAX_RETURN_GAIN_LEVELS = 6;
export const RETURN_LIMIT_MIN = 0;
export const RETURN_LIMIT_MAX = 1;

const COMPARISON_EPS = 1e-12;

export class ReturnSigningError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'ReturnSigningError';
    this.code = code;
    this.details = details;
  }
}

const isFiniteNumber = value => typeof value === 'number' && Number.isFinite(value);

function fail(code, message, details) {
  throw new ReturnSigningError(code, message, details);
}

function finiteNumber(value, label) {
  if (!isFiniteNumber(value)) fail('INVALID_NUMBER', `${label}必须是有限数值。`, { value });
  return value;
}

function nonnegativeNumber(value, label) {
  const number = finiteNumber(value, label);
  if (number < 0) fail('INVALID_NON_NEGATIVE', `${label}不能为负。`, { value: number });
  return number;
}

function positiveInteger(value, label, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (!Number.isInteger(value) || value < min || value > max) {
    fail('INVALID_INTEGER', `${label}必须是 ${min}–${max} 的整数。`, { value });
  }
  return value;
}

function readRouteCell(route, path) {
  if (Array.isArray(route)) return { samples: route, clipped: false };
  if (route && typeof route === 'object') {
    const samples = route.samples ?? route.response ?? route.values ?? route.window;
    if (!Array.isArray(samples)) {
      fail('INVALID_ROUTE', `${path} 的响应必须是数组，或含 samples/response 数组的对象。`);
    }
    return {
      samples,
      clipped: route.clipped === true || route.clip === true || route.clipping === true,
    };
  }
  if (route === null || route === undefined) {
    fail('MISSING_ROUTE', `${path} 缺少完整录音/响应记录，停止签增益档。`, { path });
  }
  fail('INVALID_ROUTE', `${path} 的记录格式无效。`, { route });
}

// 从完整同步录音中切出一条发声样点开始的回响窗，并除以已知脉冲幅度。
// clipCeiling 作用于未归一化的原始录音；归一化 PCM 常用 1，16-bit 整数可用 32767。
export function extractUnitResponse(recording, options = {}) {
  const {
    emissionSample = 0,
    windowLength,
    pulseAmplitude = 1,
    clipCeiling = 1,
    clipTolerance = 0,
    routeLabel = '路线',
  } = options;

  if (!Array.isArray(recording) && !(recording && typeof recording.length === 'number')) {
    fail('INVALID_RECORDING', `${routeLabel} 的录音必须是样点数组。`);
  }
  positiveInteger(emissionSample, `${routeLabel} 发声样点`, { min: 0 });
  positiveInteger(windowLength, `${routeLabel} 回响窗长度`);
  const amplitude = positiveNonZero(pulseAmplitude, `${routeLabel} 已知脉冲幅度`);
  const ceiling = finiteNumber(clipCeiling, `${routeLabel} 削顶阈值`);
  const tolerance = nonnegativeNumber(clipTolerance, `${routeLabel} 削顶容差`);

  const end = emissionSample + windowLength;
  if (recording.length < end) {
    fail('WINDOW_INCOMPLETE', `${routeLabel} 回响窗不全：需要 ${windowLength} 点，录音仅剩 ${recording.length - emissionSample} 点。`, {
      emissionSample,
      windowLength,
      recordingLength: recording.length,
      missingSamples: end - recording.length,
    });
  }

  const rawWindow = [];
  const unitWindow = [];
  for (let offset = 0; offset < windowLength; offset += 1) {
    const raw = recording[emissionSample + offset];
    if (!isFiniteNumber(raw)) {
      fail('INVALID_SAMPLE', `${routeLabel} 窗内第 ${offset} 个样点不是有限数值。`, { offset, raw });
    }
    rawWindow.push(raw);
    if (Math.abs(raw) >= ceiling - tolerance) {
      fail('CLIPPED_WINDOW', `${routeLabel} 回响窗内第 ${offset} 个样点削顶，停止签增益档。`, {
        offset,
        sample: raw,
        clipCeiling: ceiling,
      });
    }
    unitWindow.push(raw / amplitude);
  }

  // 发声样点就是窗内第 0 点。这里必须为零；任何非零都说明锚点/记录不合工单。
  if (unitWindow[0] !== 0) {
    fail('EMISSION_SAMPLE_NONZERO', `${routeLabel} 发声样点响应非零（${unitWindow[0]}），停止签增益档。`, {
      emissionSample,
      emissionResponse: unitWindow[0],
    });
  }

  return { response: unitWindow, rawWindow };
}

function positiveNonZero(value, label) {
  const number = finiteNumber(value, label);
  if (number <= 0) fail('INVALID_PULSE_AMPLITUDE', `${label}必须为正数。`, { value: number });
  return number;
}

function normalizeResponseMatrix(value, pairCount, expectedWindowLength, sourceLabel = 'responses') {
  if (!Array.isArray(value)) {
    fail('INVALID_RESPONSES', `${sourceLabel} 必须是“箱×话筒”的二维数组。`);
  }
  if (value.length !== pairCount) {
    fail('RESPONSE_SHAPE', `${sourceLabel} 应有 ${pairCount} 个扬声器行，实际为 ${value.length}。`);
  }

  const matrix = [];
  let windowLength = expectedWindowLength ?? null;

  for (let speaker = 0; speaker < pairCount; speaker += 1) {
    const row = value[speaker];
    const speakerLabel = `第 ${speaker + 1} 只箱`;
    if (!Array.isArray(row)) fail('RESPONSE_SHAPE', `${speakerLabel} 必须是数组。`);
    if (row.length !== pairCount) {
      fail('RESPONSE_SHAPE', `${speakerLabel} 应有 ${pairCount} 条话筒记录，实际为 ${row.length}。`);
    }

    const normalizedRow = [];
    for (let microphone = 0; microphone < pairCount; microphone += 1) {
      const path = `${speakerLabel}->第 ${microphone + 1} 支话筒`;
      const route = readRouteCell(row[microphone], path);
      if (route.clipped) fail('CLIPPED_WINDOW', `${path} 标记为窗内削顶，停止签增益档。`, { path });

      const samples = route.samples;
      if (!Array.isArray(samples) || samples.length === 0) {
        fail('INVALID_ROUTE', `${path} 的回响窗必须是非空数组。`, { path });
      }
      samples.forEach((sample, offset) => {
        if (!isFiniteNumber(sample)) {
          fail('INVALID_SAMPLE', `${path} 第 ${offset} 个响应样点不是有限数值。`, { path, offset });
        }
      });

      if (expectedWindowLength != null && samples.length < expectedWindowLength) {
        fail('WINDOW_INCOMPLETE', `${path} 回响窗不全：工单要求 ${expectedWindowLength} 点，实际 ${samples.length} 点。`, {
          path,
          expected: expectedWindowLength,
          actual: samples.length,
        });
      }
      if (windowLength === null) windowLength = samples.length;
      if (samples.length !== windowLength) {
        fail('WINDOW_LENGTH_MISMATCH', `${path} 的窗长 ${samples.length} 与本工单共同窗长 ${windowLength} 不一致。`, {
          path,
          actual: samples.length,
          expected: windowLength,
        });
      }
      if (samples[0] !== 0) {
        fail('EMISSION_SAMPLE_NONZERO', `${path} 发声样点响应为 ${samples[0]}，必须为零，停止签增益档。`, {
          path,
          emissionResponse: samples[0],
        });
      }
      normalizedRow.push(samples.slice());
    }
    matrix.push(normalizedRow);
  }

  positiveInteger(windowLength, '共同回响窗长度', { min: 1, max: 1_000_000 });
  return { responses: matrix, windowLength };
}

function collectCaptureMatrix(input, pairCount, expectedWindowLength) {
  const captures = input.captures ?? input.recordings ?? input.routes;
  const windowLength = positiveInteger(
    expectedWindowLength ?? input.windowSamples ?? input.windowLength,
    '工单回响窗长度',
  );

  let cells = captures;
  if (Array.isArray(captures) && captures.some(route => route && typeof route === 'object' && (route.speaker != null || route.box != null))) {
    cells = Array.from({ length: pairCount }, () => Array(pairCount).fill(null));
    for (const route of captures) {
      const speaker = route.speaker ?? route.box ?? route.speakerIndex;
      const microphone = route.microphone ?? route.mic ?? route.microphoneIndex;
      if (!Number.isInteger(speaker) || !Number.isInteger(microphone) || speaker < 0 || speaker >= pairCount || microphone < 0 || microphone >= pairCount) {
        fail('INVALID_ROUTE_REFERENCE', '扁平录音路线必须包含有效的 speaker/microphone 下标。', { route });
      }
      cells[speaker][microphone] = route;
    }
  }

  if (!Array.isArray(cells) || cells.length !== pairCount) {
    fail('CAPTURE_SHAPE', 'captures/recordings 必须是 N×N 矩阵，或带 speaker/microphone 的路线列表。');
  }

  const responses = Array.from({ length: pairCount }, () => Array(pairCount).fill(null));
  for (let speaker = 0; speaker < pairCount; speaker += 1) {
    if (!Array.isArray(cells[speaker])) fail('CAPTURE_SHAPE', `第 ${speaker + 1} 只箱的录音行必须是数组。`);
    for (let microphone = 0; microphone < pairCount; microphone += 1) {
      const path = `第 ${speaker + 1} 只箱->第 ${microphone + 1} 支话筒`;
      const cell = cells[speaker][microphone];
      if (cell === null || cell === undefined) {
        fail('MISSING_ROUTE', `${path} 缺少记录；四路及以上设备要求全部 N×N 路线完整，停止签增益档。`, { path });
      }
      const recording = Array.isArray(cell) ? cell : cell.recording ?? cell.samples ?? cell.pcm;
      const emissionSample = Array.isArray(cell) ? 0 : cell.emissionSample ?? cell.emission ?? input.emissionSample ?? 0;
      const extracted = extractUnitResponse(recording, {
        emissionSample,
        windowLength,
        pulseAmplitude: input.pulseAmplitude ?? input.knownPulseAmplitude ?? 1,
        clipCeiling: input.clipCeiling ?? input.clipThreshold ?? 1,
        clipTolerance: input.clipTolerance ?? 0,
        routeLabel: path,
      });
      if (!Array.isArray(cell) && cell.clipped === true) {
        fail('CLIPPED_WINDOW', `${path} 被标记为削顶，停止签增益档。`, { path });
      }
      responses[speaker][microphone] = extracted.response;
    }
  }
  return { responses, windowLength };
}

function normalizeGainChoices(value, pairCount) {
  if (value === undefined || value === null) fail('MISSING_GAIN_CHOICES', '工单必须提供每路可选增益档。');

  let perChannel;
  const looksLikePerChannel = Array.isArray(value) && value.length === pairCount && value.some(item => Array.isArray(item));
  if (looksLikePerChannel) {
    perChannel = value;
  } else if (Array.isArray(value) && value.every(item => isFiniteNumber(item))) {
    perChannel = Array.from({ length: pairCount }, () => value);
  } else if (Array.isArray(value) && Array.isArray(value[0])) {
    // 允许每路列表长度不同，但首项即数组时按每路处理。
    perChannel = value;
  } else {
    fail('INVALID_GAIN_CHOICES', '增益档必须是一个公共数值列表，或长度等于设备数的每路列表。');
  }

  return perChannel.map((levels, index) => {
    const label = `第 ${index + 1} 路`;
    if (!Array.isArray(levels) || levels.length < 1 || levels.length > MAX_RETURN_GAIN_LEVELS) {
      fail('INVALID_GAIN_LEVELS', `${label} 必须有 1–${MAX_RETURN_GAIN_LEVELS} 个非负增益档。`, { count: levels?.length });
    }
    const normalized = levels.map((gain, position) => {
      const number = nonnegativeNumber(gain, `${label}第 ${position + 1} 档`);
      return number;
    });
    return normalized.sort((a, b) => a - b);
  });
}

function normalizeWeights(value, pairCount) {
  const weights = value ?? Array.from({ length: pairCount }, () => 1);
  if (!Array.isArray(weights) || weights.length !== pairCount) {
    fail('INVALID_WEIGHTS', `权重必须是长度 ${pairCount} 的正权数组。`);
  }
  return weights.map((weight, index) => {
    const number = finiteNumber(weight, `第 ${index + 1} 支话筒权重`);
    if (number <= 0) fail('INVALID_WEIGHT', `第 ${index + 1} 支话筒权重必须为正数。`, { weight: number });
    return number;
  });
}

function normalizeNames(value, pairCount) {
  const names = Array.isArray(value) ? value : [];
  return Array.from({ length: pairCount }, (_, index) => {
    const name = names[index];
    return typeof name === 'string' && name.trim() ? name : `话筒${index + 1}`;
  });
}

export function normalizeReturnOrder(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    fail('INVALID_WORK_ORDER', '返送工单必须是 JSON 对象。');
  }

  const pairCount = Number(
    input.pairCount ?? input.channelCount ?? input.deviceCount ?? input.microphoneCount ?? input.speakerCount ?? input.pairs?.length ?? input.responses?.length ?? input.matrix?.length,
  );
  positiveInteger(pairCount, '扬声器/话筒对数', { min: 1, max: MAX_RETURN_PAIRS });

  const limit = finiteNumber(input.peakLimit ?? input.limit ?? input.commonPeakLimit ?? input.circlePeakLimit, '一圈峰值共同上限');
  if (limit < RETURN_LIMIT_MIN || limit > RETURN_LIMIT_MAX) {
    fail('INVALID_PEAK_LIMIT', `共同上限必须介于 ${RETURN_LIMIT_MIN} 和 ${RETURN_LIMIT_MAX} 之间。`, { limit });
  }

  const weights = normalizeWeights(input.weights ?? input.pairWeights ?? input.microphoneWeights, pairCount);
  const gainChoices = normalizeGainChoices(
    input.gainChoices ?? input.gainLevels ?? input.gearLevels ?? input.gears ?? input.levels,
    pairCount,
  );

  const hasDirectResponses = input.responses !== undefined || input.readings !== undefined || input.matrix !== undefined;
  const measurement = hasDirectResponses
    ? normalizeResponseMatrix(input.responses ?? input.readings ?? input.matrix, pairCount, input.windowSamples ?? input.windowLength ?? null)
    : collectCaptureMatrix(input, pairCount, input.windowSamples ?? input.windowLength);

  const sampleRate = input.sampleRate ?? input.rate ?? input.sampleRateHz ?? 16000;
  positiveInteger(sampleRate, '共同采样率', { min: 1, max: 2_147_483_647 });

  const protectionGain = nonnegativeNumber(
    input.protectionGain ?? input.guardGain ?? input.protection ?? input.outputGain ?? 1,
    '原保护增益',
  );

  let throughSample = null;
  if (input.throughSample !== undefined || input.endSample !== undefined || input.cutoffSample !== undefined) {
    throughSample = positiveInteger(input.throughSample ?? input.endSample ?? input.cutoffSample, '共同截止样点', { min: 0 });
  }

  return {
    version: input.version ?? 1,
    sampleRate,
    pairCount,
    windowLength: measurement.windowLength,
    peakLimit: limit,
    weights,
    gainChoices,
    pairNames: normalizeNames(input.pairNames ?? input.microphoneNames ?? input.names, pairCount),
    responses: measurement.responses,
    programs: input.programs ?? input.program ?? input.shortProgram ?? null,
    throughSample,
    protectionGain,
  };
}

// coupling[microphone][speaker] = 该箱到该话筒有符号单位响应的绝对和。
// 任意峰值不超过 1 的输入经一圈后，该话筒最坏峰值正是 Σ_speaker g_s * coupling[mic][speaker]。
export function couplingMatrix(responses) {
  const pairCount = responses.length;
  return Array.from({ length: pairCount }, (_, microphone) =>
    Array.from({ length: pairCount }, (_, speaker) =>
      responses[speaker][microphone].reduce((sum, sample) => sum + Math.abs(sample), 0),
    ),
  );
}

export function worstPeaksForGains(gains, coupling) {
  return coupling.map(row => row.reduce((sum, coefficient, speaker) => sum + coefficient * gains[speaker], 0));
}

function objectiveBetter(candidate, best, pairCount) {
  const objectiveDelta = candidate.objective - best.objective;
  const tolerance = COMPARISON_EPS * Math.max(1, Math.abs(candidate.objective), Math.abs(best.objective));
  if (objectiveDelta > tolerance) return true;
  if (objectiveDelta < -tolerance) return false;

  // 加权和平手：按话筒次序，在第一个不同的档位选择处取更高数值档。
  for (let microphone = 0; microphone < pairCount; microphone += 1) {
    if (candidate.gains[microphone] !== best.gains[microphone]) {
      return candidate.gains[microphone] > best.gains[microphone];
    }
  }
  return false;
}

// 穷举至多 6^8=1,679,616 个组合；DFS 中增量维护各话筒峰值界。
export function selectReturnGains(order) {
  const { pairCount, gainChoices, weights, peakLimit } = order;
  const coupling = order.coupling ?? couplingMatrix(order.responses);
  const gains = new Array(pairCount).fill(0);
  const peaks = new Array(pairCount).fill(0);
  let best = null;
  let totalCombinations = 0;
  let feasibleCombinations = 0;

  const visit = (microphone, objective) => {
    if (microphone === pairCount) {
      totalCombinations += 1;
      const withinLimit = peaks.every(peak => peak <= peakLimit + COMPARISON_EPS);
      if (!withinLimit) return;
      feasibleCombinations += 1;
      const candidate = {
        gains: gains.slice(),
        objective,
        worstPeaks: peaks.slice(),
      };
      if (!best || objectiveBetter(candidate, best, pairCount)) best = candidate;
      return;
    }

    for (const gain of gainChoices[microphone]) {
      gains[microphone] = gain;
      const added = coupling.map((row, speaker) => row[microphone] * gain);
      for (let mic = 0; mic < pairCount; mic += 1) peaks[mic] += added[mic];
      visit(microphone + 1, objective + weights[microphone] * gain);
      for (let mic = 0; mic < pairCount; mic += 1) peaks[mic] -= added[mic];
    }
  };

  visit(0, 0);

  if (!best) return null;
  return {
    ...best,
    worstPeaks: worstPeaksForGains(best.gains, coupling),
    coupling,
    feasibleCombinations,
    totalCombinations,
    tieBreak: 'maximize positive-weighted gain sum; tie by higher gear in microphone order',
  };
}

function rejectedResult(error) {
  return {
    ok: false,
    signed: false,
    status: 'rejected',
    code: error.code,
    message: error.message,
    gains: null,
    selectedGains: null,
    worstPeaks: null,
    details: error.details ?? {},
  };
}

// 主入口：领域校验失败返回 signed:false；只有存在满足峰值约束的最优档位才获签。
export function signReturn(input) {
  let order;
  try {
    order = normalizeReturnOrder(input);
  } catch (error) {
    if (error instanceof ReturnSigningError) return rejectedResult(error);
    throw error;
  }

  const selection = selectReturnGains(order);
  if (!selection) {
    return {
      ok: false,
      signed: false,
      status: 'no-feasible-plan',
      code: 'NO_FEASIBLE_GAIN_PLAN',
      message: `没有任何档位组合能使每支话筒一圈最坏峰值不超过共同上限 ${order.peakLimit}，停签。`,
      gains: null,
      selectedGains: null,
      worstPeaks: null,
      pairCount: order.pairCount,
      sampleRate: order.sampleRate,
      windowLength: order.windowLength,
      peakLimit: order.peakLimit,
      weights: order.weights,
      gainChoices: order.gainChoices,
      pairNames: order.pairNames,
      responses: order.responses,
      coupling: couplingMatrix(order.responses),
      totalCombinations: order.gainChoices.reduce((count, levels) => count * levels.length, 1),
    };
  }

  return {
    ok: true,
    signed: true,
    status: 'signed',
    code: 'SIGNED',
    message: '返送增益档已获签。',
    pairCount: order.pairCount,
    sampleRate: order.sampleRate,
    windowLength: order.windowLength,
    peakLimit: order.peakLimit,
    weights: order.weights,
    gainChoices: order.gainChoices,
    pairNames: order.pairNames,
    responses: order.responses,
    protectionGain: order.protectionGain,
    throughSample: order.throughSample,
    programs: order.programs,
    ...selection,
  };
}

// 便于测试/调用的语义别名。
export const signReturnPlan = signReturn;
