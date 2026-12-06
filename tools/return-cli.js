#!/usr/bin/env node
// 返送签约命令行：
//   node tools/return-cli.js [work-order.json] [output-directory]
// 不带参数时使用题给两对设备校验向量，并把 WAV/报告写到 out/return-signing。
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { signReturn } from '../domain/return-signing.js';
import { renderMicrophoneWavs } from '../domain/return-audition.js';
import { canonicalReturnOrder } from '../domain/return-fixture.js';

const inputPath = process.argv[2];
const outputDirectory = resolve(process.argv[3] ?? 'out/return-signing');

const workOrder = inputPath
  ? JSON.parse(await readFile(resolve(inputPath), 'utf8'))
  : canonicalReturnOrder;

const signing = signReturn(workOrder);
await mkdir(outputDirectory, { recursive: true });

if (!signing.signed) {
  const report = {
    signed: false,
    code: signing.code,
    message: signing.message,
    gains: signing.gains,
    worstPeaks: signing.worstPeaks,
    details: signing.details ?? {},
  };
  await writeFile(resolve(outputDirectory, 'signing.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.error(`返送签约停签：${signing.code} ${signing.message}`);
  console.error(`报告已写入 ${resolve(outputDirectory, 'signing.json')}`);
  process.exitCode = 2;
} else {
  const artifacts = renderMicrophoneWavs(signing);
  const microphoneReports = [];

  for (const artifact of artifacts) {
    const wavPath = resolve(outputDirectory, artifact.name);
    await writeFile(wavPath, Buffer.from(artifact.body));
    microphoneReports.push({
      microphoneIndex: artifact.microphoneIndex,
      label: artifact.label,
      wavFile: artifact.name,
      sampleRate: artifact.sampleRate,
      channels: 2,
      pcmBits: 16,
      channelLayout: { left: 'disconnected', right: 'signed-return' },
      frameCount: artifact.left.length,
      protectionGain: artifact.protectionGain,
      peakLeftBeforeQuantization: artifact.peakLeft,
      peakRightBeforeQuantization: artifact.peakRight,
      rawPeakLeft: artifact.rawPeakLeft,
      rawPeakRight: artifact.rawPeakRight,
      wavClamped: artifact.wavClamped,
      // 题给验收点：甲话筒第 3 样点右声道量化前为 -19/256。
      sample3RightPreQuantization: artifact.rawRight[3] ?? null,
    });
  }

  const report = {
    signed: true,
    code: signing.code,
    message: signing.message,
    sampleRate: signing.sampleRate,
    pairCount: signing.pairCount,
    windowSamples: signing.windowLength,
    commonPeakLimit: signing.peakLimit,
    weights: signing.weights,
    gainChoices: signing.gainChoices,
    pairNames: signing.pairNames,
    selectedGains: signing.gains,
    worstPeaks: signing.worstPeaks,
    objective: signing.objective,
    feasibleCombinations: signing.feasibleCombinations,
    totalCombinations: signing.totalCombinations,
    tieBreak: signing.tieBreak,
    coupling: signing.coupling,
    microphones: microphoneReports,
  };
  await writeFile(resolve(outputDirectory, 'signing.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');

  console.log(`已获签：${signing.pairNames.map((name, i) => `${name}=${signing.gains[i]}`).join('，')}`);
  console.log(`各话筒一圈最坏峰值：${signing.worstPeaks.map((peak, i) => `${signing.pairNames[i]}=${peak}`).join('，')}`);
  for (const microphone of microphoneReports) {
    console.log(`WAV：${resolve(outputDirectory, microphone.wavFile)}（${microphone.label}，L 断开 / R 返送）`);
  }
  console.log(`报告：${resolve(outputDirectory, 'signing.json')}`);
}
