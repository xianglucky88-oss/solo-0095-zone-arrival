import { plot } from './charts.js';
import { number } from './format.js';
import { milliseconds } from './clock.js';
import { calibrationFile, audioFile } from './artifacts.js';
import { auditionViews } from './audition-views.js';
export const views = [
    ['session', '会话素材', r => ({ metrics: [['分区数', r.spec.zones.length], ['采样率', r.spec.rate + ' Hz']], columns: ['分区', '录音采样点'], rows: r.measured.map(z => [z.name, z.pcm.length]) })],
    ['first', '首达检测', r => ({ art: plot(r.measured.map(z => ({ label: z.name, values: z.trace.map(p => p.score), marks: z.reading ? [z.reading.coarse - r.spec.start] : [] })), '归一化有符号相关'), columns: ['分区', '首达采样点', '相关绝对值'], rows: r.measured.map(z => [z.name, z.reading?.coarse, number(z.reading?.score, 4)]) })],
    ['refine', '细化采样', r => ({ columns: ['分区', '整数样点', '估计样点', '到达毫秒'], rows: r.measured.map(z => [z.name, z.reading?.coarse, number(z.reading?.sample, 4), number(milliseconds(z.reading?.sample, r.spec.rate), 4)]) })],
    ['polarity', '极性判读', r => ({ columns: ['分区', '首达符号', '有符号增益'], rows: r.measured.map(z => [z.name, z.reading?.polarity === -1 ? '反相' : z.reading ? '正相' : '未知', number(z.reading?.gain, 4)]) })],
    ['evidence', '信号证据', r => ({ columns: ['分区', '候选样点', '相关', '增益'], rows: r.measured.flatMap(z => z.peaks.map(p => [z.name, p.lag, number(p.score, 4), number(p.gain, 4)])) })],
    ['budget', '延时预算', r => ({ metrics: [['预算（样点）', r.spec.budget], ['目标（样点）', number(r.delay.target)]], columns: ['分区', '补偿（样点）', '反相'], rows: r.delay.rows.map(z => [z.name, number(z.delay, 4), z.invert === null ? '未知' : z.invert ? '是' : '否']) })],
    ['residual', '对齐残差', r => ({ columns: ['分区', '补偿后位置', '超出目标', '状态'], rows: r.delay.rows.map(z => [z.name, number(z.endsAt, 4), number(z.residual, 4), { aligned: '已对齐', unmeasured: '未检出', 'outside-budget': '超预算' }[z.status]]) })],
    ['listening', '校准试听', r => ({ metrics: [['可试听分区', r.mix.channels], ['共用增益', number(r.mix.gain, 4)]], files: r.mix.channels ? [audioFile(r.spec, r.mix)] : [], description: 'WAV 左声道为处理前，右声道为处理后。两者都只使用检出首达的分区。' })],
    ['compare', '对照波形', r => ({ art: plot([{ label: '原始', values: r.mix.before }, { label: '补偿', values: r.mix.after }], '对照波形'), metrics: [['输出采样点', r.mix.before.length]] })],
    ['export', '校准表', r => ({ metrics: [['分区数', r.delay.rows.length]], files: [calibrationFile(r.spec, r.delay)], description: 'JSON 延时以输入采样点计，含不可实施区域的残差。' })],
    ...auditionViews,
].map(([id, label, read]) => ({ id, label, read: (r, options) => ({ art: plot(r.measured.map(z => ({ label: z.name, values: z.pcm, marks: z.reading ? [z.reading.sample] : [] })), '录音与首达'), metrics: [['搜索窗', `${r.spec.start}–${r.spec.end}`]], ...read(r, options) }) }));
