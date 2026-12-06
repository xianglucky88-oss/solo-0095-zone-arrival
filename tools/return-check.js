import assert from 'node:assert/strict';
import { signReturn } from '../domain/return-signing.js';
import { renderMicrophoneWavs } from '../domain/return-audition.js';
import { canonicalReturnOrder } from '../domain/return-fixture.js';
import { product } from '../domain/product.js';

function assertCanonicalVector() {
  const result = signReturn(canonicalReturnOrder);
  assert.equal(result.signed, true, result.message);
  assert.equal(result.code, 'SIGNED');
  assert.deepEqual(result.gains, [0.5, 0.25]);
  assert.deepEqual(result.worstPeaks, [0.5, 0.25]);
  assert.ok(Math.abs(result.objective - 1.25) < 1e-12);
  assert.equal(result.feasibleCombinations, 3);
  assert.equal(result.totalCombinations, 4);

  const artifacts = renderMicrophoneWavs(result);
  assert.equal(artifacts.length, 2);
  const [jia, yi] = artifacts;

  // 题给零基样点时刻：第 3 样点。
  assert.equal(jia.rawLeft[3], 0, '甲话筒断开版第 3 样点应为零');
  assert.equal(jia.rawRight[3], -19 / 256, '甲话筒返送版 WAV 量化前应为 -19/256');
  assert.equal(yi.rawLeft[3], 0, '乙话筒断开版第 3 样点应为零');
  assert.equal(yi.rawRight[3], 0, '乙话筒返送版第 3 样点应为零');

  // 完整递推向量（保留到第 4 样点，共 5 帧）。
  assert.deepEqual(jia.rawLeft, [0, 0.5, -0.25, 0, 0]);
  assert.deepEqual(jia.rawRight, [0, 0.5, -0.09375, -19 / 256, -7 / 1024]);
  assert.deepEqual(yi.rawLeft, [0, 0.25, 0, 0, 0]);
  assert.deepEqual(yi.rawRight, [0, 0.25, 0.09375, 0, -19 / 2048]);

  // WAV 为每话筒一个立体声 16-bit PCM：L=断开，R=获签返送。
  for (const artifact of artifacts) {
    const view = new DataView(artifact.body);
    assert.equal(view.getUint16(22, true), 2, 'WAV 必须是双声道');
    assert.equal(view.getUint16(34, true), 16, 'WAV 必须是 16-bit PCM');
    assert.equal(view.getUint32(24, true), canonicalReturnOrder.sampleRate);
    assert.equal(artifact.body.byteLength, 44 + artifact.left.length * 4);
  }
  const jiaView = new DataView(jia.body);
  const rightFrame3Offset = 44 + 3 * 4 + 2;
  assert.equal(jiaView.getInt16(44 + 3 * 4, true), 0, '左声道第 3 帧量化值为零');
  assert.equal(jiaView.getInt16(rightFrame3Offset, true), Math.round((-19 / 256) * 32767), '右声道第 3 帧按 16-bit 量化');

  console.log('return | 甲档=0.5 | 乙档=0.25 | 甲最坏峰=0.5 | 乙最坏峰=0.25 | 甲R[3]=-19/256');
  return result;
}

function assertMissingRouteLocksGains() {
  const missing = structuredClone(canonicalReturnOrder);
  // 测乙箱（speaker=1）时缺少甲话筒（microphone=0）记录。
  missing.responses[1][0] = null;
  const blocked = signReturn(missing);
  assert.equal(blocked.signed, false);
  assert.equal(blocked.status, 'rejected');
  assert.equal(blocked.code, 'MISSING_ROUTE');
  assert.equal(blocked.gains, null, '缺路时必须扣住增益档');
  assert.equal(blocked.worstPeaks, null);

  // 其余三路完整，但仍不能签约。
  assert.equal(missing.responses[0][0].length, 3);
  assert.equal(missing.responses[0][1].length, 3);
  assert.equal(missing.responses[1][1].length, 3);

  // 原始录音矩阵路径同样识别缺路。
  const captures = { ...canonicalReturnOrder, responses: undefined, captures: canonicalReturnOrder.responses.map(row => row.map(route => route.slice())) };
  const captureResult = signReturn(captures);
  assert.equal(captureResult.signed, true, '完整原始录音矩阵应等价于读数矩阵');
  assert.deepEqual(captureResult.gains, [0.5, 0.25]);

  const missingCapture = { ...captures, captures: canonicalReturnOrder.responses.map((row, s) => row.map((route, m) => (s === 1 && m === 0 ? null : route.slice()))) };
  const blockedCapture = signReturn(missingCapture);
  assert.equal(blockedCapture.signed, false);
  assert.equal(blockedCapture.code, 'MISSING_ROUTE');

  console.log('return | 缺路=拒签并锁档 | 原始录音提取=通过');
}

function assertMeasurementGuards() {
  const incomplete = structuredClone(canonicalReturnOrder);
  incomplete.responses[0][0] = [0, 0.5];
  assert.equal(signReturn(incomplete).code, 'WINDOW_INCOMPLETE');

  const clipped = structuredClone(canonicalReturnOrder);
  clipped.responses[0][0] = { samples: [0, 1, 0.5], clipped: true };
  assert.equal(signReturn(clipped).code, 'CLIPPED_WINDOW');

  const clippedRecording = {
    ...canonicalReturnOrder,
    responses: undefined,
    captures: canonicalReturnOrder.responses.map((row, s) => row.map((route, m) => (s === 0 && m === 0 ? [0, 1, 0] : route.slice()))),
  };
  assert.equal(signReturn(clippedRecording).code, 'CLIPPED_WINDOW');

  const nonzeroEmission = structuredClone(canonicalReturnOrder);
  nonzeroEmission.responses[0][0] = [0.1, 0.5, -0.25];
  assert.equal(signReturn(nonzeroEmission).code, 'EMISSION_SAMPLE_NONZERO');

  const tooManyPairs = structuredClone(canonicalReturnOrder);
  tooManyPairs.pairCount = 9;
  tooManyPairs.responses = Array.from({ length: 9 }, () => Array.from({ length: 9 }, () => [0, 1]));
  assert.equal(signReturn(tooManyPairs).code, 'INVALID_INTEGER');

  const tooManyLevels = structuredClone(canonicalReturnOrder);
  tooManyLevels.gainChoices = [Array.from({ length: 7 }, (_, i) => i / 10), Array.from({ length: 7 }, (_, i) => i / 10)];
  assert.equal(signReturn(tooManyLevels).code, 'INVALID_GAIN_LEVELS');

  console.log('return | 窗不全/削顶/发声非零/边界数量=拒签');
}

function assertOptimizationRules() {
  const impossible = {
    pairCount: 1,
    sampleRate: 16000,
    windowSamples: 2,
    peakLimit: 0.1,
    weights: [1],
    gainChoices: [[0.5]],
    responses: [[[0, 1]]],
  };
  const noPlan = signReturn(impossible);
  assert.equal(noPlan.signed, false);
  assert.equal(noPlan.code, 'NO_FEASIBLE_GAIN_PLAN');
  assert.equal(noPlan.gains, null);
  assert.equal(noPlan.worstPeaks, null);

  const withZero = signReturn({ ...impossible, gainChoices: [[0, 0.5]] });
  assert.equal(withZero.signed, true);
  assert.deepEqual(withZero.gains, [0]);
  assert.deepEqual(withZero.worstPeaks, [0]);

  // 两个加权和同为 0.6 的可行组合；平手时话筒 0 优先高档 0.4。
  const tie = {
    pairCount: 2,
    sampleRate: 16000,
    windowSamples: 2,
    peakLimit: 0.7,
    weights: [1, 1],
    gainChoices: [
      [0.2, 0.4],
      [0.2, 0.4],
    ],
    responses: [
      [[0, 1], [0, 1]],
      [[0, 1], [0, 1]],
    ],
  };
  const tied = signReturn(tie);
  assert.equal(tied.signed, true);
  assert.deepEqual(tied.gains, [0.4, 0.2]);
  tied.worstPeaks.forEach(peak => assert.ok(Math.abs(peak - 0.6) < 1e-12));
  assert.equal(tied.feasibleCombinations, 3);
  assert.equal(tied.totalCombinations, 4);

  console.log('return | 无解=停签 | 零档可行 | 平手按话筒次序取高档');
}

function assertOriginalFirstArrivalStillWorks() {
  const result = product.load(product.sample());
  assert.equal(result.spec.zones.length, 3);
  assert.deepEqual(result.measured.map(zone => zone.reading.coarse), [21, 52, 77]);
  assert.equal(result.delay.rows.length, 3);
  assert.ok(result.mix.channels > 0);
  console.log('return | 原首达校准工作流仍可独立使用');
}

assertCanonicalVector();
assertMissingRouteLocksGains();
assertMeasurementGuards();
assertOptimizationRules();
assertOriginalFirstArrivalStillWorks();
console.log('return checks passed');
