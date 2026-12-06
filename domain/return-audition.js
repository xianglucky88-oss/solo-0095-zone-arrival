// 返送试听渲染：
// - 左声道为断开返送的话筒录音（只有节目经扬声器->话筒响应）；
// - 右声道使用获签档位，把每支话筒的实际样点即时送回配对箱；
// - 节目可以提前结束，递推仍持续到共同截止样点；
// - 每个话筒导出一个立体声 WAV：L=断开版，R=获签返送版。
// protectionGain 是所有声道共用的原保护增益，只在送入 WAV 量化前统一乘一次；
// 签约约束和闭环递推使用工单中的单位响应与获签档位。

import { peak } from './signal.js';
import { wav as encodeStereoWav } from './wav.js';

function normalizeProgramTracks(programs, pairCount) {
  let tracks = programs;
  if (tracks == null) tracks = [];

  if (tracks && typeof tracks === 'object' && !Array.isArray(tracks)) {
    tracks = Array.from({ length: pairCount }, (_, index) => tracks[index] ?? tracks[String(index)] ?? []);
  }

  if (Array.isArray(tracks) && tracks.length === pairCount && tracks.every(track => Array.isArray(track))) {
    return tracks.map(track => track.map((sample, index) => {
      if (!Number.isFinite(sample)) throw new Error(`节目第 ${index} 样点不是有限数值。`);
      return sample;
    }));
  }

  if (Array.isArray(tracks) && tracks.every(sample => typeof sample === 'number' && Number.isFinite(sample))) {
    // 单个节目轨默认只送给第 0 对（例如题给“只让甲箱发脉冲”）。
    return [tracks.slice(), ...Array.from({ length: pairCount - 1 }, () => [])];
  }

  if (Array.isArray(tracks) && tracks.length === 0) {
    return Array.from({ length: pairCount }, () => []);
  }

  throw new Error('节目必须是长度为设备数的样点数组矩阵，或单个扬声器节目轨。');
}

function resolveFrameCount(options, order) {
  const explicit = options.frameCount ?? options.length ?? order.frameCount;
  if (Number.isInteger(explicit) && explicit >= 1) return explicit;

  const through = options.throughSample ?? order.throughSample ?? options.cutoffSample ?? order.cutoffSample;
  if (Number.isInteger(through) && through >= 0) return through + 1;

  const programLength = Math.max(0, ...(order.programs ?? []).map(track => Array.isArray(track) ? track.length : 0));
  if (programLength > 0) return programLength;

  throw new Error('必须提供 frameCount/length，或含 throughSample/cutoffSample 的共同截止样点。');
}

export function simulateReturnAudition(order, options = {}) {
  const responses = order.responses;
  const gains = order.gains ?? order.selectedGains;
  if (!Array.isArray(responses) || responses.length === 0) throw new Error('缺少响应矩阵，无法渲染返送试听。');
  const pairCount = responses.length;
  if (!Array.isArray(gains) || gains.length !== pairCount) throw new Error('缺少与设备数一致的获签增益档。');
  const windowLength = order.windowLength ?? responses[0][0].length;
  const programs = normalizeProgramTracks(options.programs ?? order.programs, pairCount);
  const frameCount = resolveFrameCount(options, order);

  const openMicrophones = Array.from({ length: pairCount }, () => new Array(frameCount).fill(0));
  const closedMicrophones = Array.from({ length: pairCount }, () => new Array(frameCount).fill(0));
  const openSpeakers = Array.from({ length: pairCount }, () => new Array(frameCount).fill(0));
  const closedSpeakers = Array.from({ length: pairCount }, () => new Array(frameCount).fill(0));

  for (let sample = 0; sample < frameCount; sample += 1) {
    // 节目与返送在箱端相加。断开版没有返送支路。
    for (let speaker = 0; speaker < pairCount; speaker += 1) {
      const programSample = programs[speaker][sample] ?? 0;
      openSpeakers[speaker][sample] = programSample;
    }

    // 话筒信号由此前箱输出与回响窗卷积得到。工单要求 h[0]=0，
    // 因而同一样点的即时返送不会形成零延迟代数环。
    for (let microphone = 0; microphone < pairCount; microphone += 1) {
      let openValue = 0;
      let closedValue = 0;
      for (let speaker = 0; speaker < pairCount; speaker += 1) {
        const response = responses[speaker][microphone];
        for (let tap = 0; tap < windowLength; tap += 1) {
          const sourceSample = sample - tap;
          if (sourceSample < 0) continue;
          const coefficient = response[tap] ?? 0;
          openValue += coefficient * openSpeakers[speaker][sourceSample];
          closedValue += coefficient * closedSpeakers[speaker][sourceSample];
        }
      }
      openMicrophones[microphone][sample] = openValue;
      closedMicrophones[microphone][sample] = closedValue;
    }

    // 每支话筒只返送到同序号配对箱，使用获签档位。
    for (let speaker = 0; speaker < pairCount; speaker += 1) {
      const programSample = programs[speaker][sample] ?? 0;
      closedSpeakers[speaker][sample] = programSample + gains[speaker] * closedMicrophones[speaker][sample];
    }
  }

  return {
    frameCount,
    windowLength,
    open: openMicrophones,
    closed: closedMicrophones,
    speakerOpen: openSpeakers,
    speakerClosed: closedSpeakers,
    peaks: {
      open: openMicrophones.map(peak),
      closed: closedMicrophones.map(peak),
    },
  };
}

export function renderMicrophoneWavs(order, options = {}) {
  const simulation = simulateReturnAudition(order, options);
  const sampleRate = positiveSampleRate(options.sampleRate ?? order.sampleRate ?? 16000);
  const protectionGain = options.protectionGain ?? order.protectionGain ?? 1;
  if (!Number.isFinite(protectionGain) || protectionGain < 0) {
    throw new Error('原保护增益必须是非负有限数值。');
  }
  const names = order.pairNames ?? Array.from({ length: order.pairCount ?? order.responses.length }, (_, i) => `话筒${i + 1}`);

  return simulation.open.map((rawLeft, microphone) => {
    const rawRight = simulation.closed[microphone];
    const left = rawLeft.map(sample => sample * protectionGain);
    const right = rawRight.map(sample => sample * protectionGain);
    const body = encodeStereoWav(left, right, sampleRate);
    const name = options.fileNames?.[microphone] ?? `return-microphone-${microphone + 1}.wav`;
    return {
      microphoneIndex: microphone,
      label: names[microphone] ?? `话筒${microphone + 1}`,
      name,
      type: 'audio/wav',
      sampleRate,
      protectionGain,
      rawLeft,
      rawRight,
      left,
      right,
      peakLeft: peak(left),
      peakRight: peak(right),
      rawPeakLeft: peak(rawLeft),
      rawPeakRight: peak(rawRight),
      wavClamped: left.some(value => Math.abs(value) > 1) || right.some(value => Math.abs(value) > 1),
      body,
    };
  });
}

function positiveSampleRate(value) {
  if (!Number.isInteger(value) || value < 1 || value > 2_147_483_647) {
    throw new Error('采样率必须是正整数。');
  }
  return value;
}
