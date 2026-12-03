import { jsonFile } from './format.js';
import { wav } from './wav.js';
export function calibrationFile(spec, plan) { return jsonFile('zone-calibration', { version: 1, sampleRate: spec.rate, targetSample: plan.target, zones: plan.rows }, '下载分区校准表'); }
export function audioFile(spec, mix) { return { name: 'zone-comparison.wav', body: wav(mix.before, mix.after, spec.rate), type: 'audio/wav', label: '下载 WAV（左原始／右校准）' }; }
