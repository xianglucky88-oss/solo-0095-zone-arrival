import { element } from './dom.js';
import { download } from './download.js';
import { readSource } from './read-source.js';
import { scheduleProofChart } from './schedule-chart.js';
import {
    trialScheduleCase,
    modifiedTrialScheduleCase,
    solveScheduleProof,
    normalizeScheduleCase,
    selectedWaveforms,
} from '../domain/schedule-proof.js';
import { wavMono, wavAlignedPair } from '../domain/schedule-audio.js';

const notice = document.querySelector('#notice');
const sourceText = document.querySelector('#source-text');
const proofHost = document.querySelector('#proof');
const audioList = document.querySelector('#audio-list');
const pairAudio = document.querySelector('#pair-audio');
const boxSelect = document.querySelector('#box-select');
const seatSelect = document.querySelector('#seat-select');
const jsonButton = document.querySelector('#download-json');
const fileInput = document.querySelector('#source-file');

let source = trialScheduleCase();
let normalized = normalizeScheduleCase(source);
let result = solveScheduleProof(source);
let waves = result.ok ? selectedWaveforms(result) : null;
let objectUrls = [];

function formatNumber(value, places = 4) {
    return Number.isFinite(value) ? Number(value.toFixed(places)).toString() : '—';
}

function clearObjectUrls() {
    for (const url of objectUrls)
        URL.revokeObjectURL(url);
    objectUrls = [];
}

function table(columns, rows) {
    const host = element('table');
    const head = host.createTHead().insertRow();
    for (const label of columns) {
        const th = element('th', label);
        th.scope = 'col';
        head.append(th);
    }
    const body = host.createTBody();
    for (const row of rows) {
        const tr = body.insertRow();
        for (const cell of row) {
            const td = element('td');
            if (cell instanceof Node)
                td.append(cell);
            else
                td.textContent = cell ?? '—';
            tr.append(td);
        }
    }
    return host;
}

function metricList(entries) {
    const list = element('dl');
    for (const [label, value] of entries) {
        list.append(element('dt', label), element('dd', value ?? '—'));
    }
    return list;
}

function renderSummary() {
    const host = document.querySelector('#summary');
    host.replaceChildren();
    const verdict = element('p', result.ok
        ? `可签：${result.selected.assignment.map(a => `${a.label}第 ${a.start} 样点起播`).join('；')}`
        : `无解反馈：${result.message}`);
    verdict.className = `verdict ${result.ok ? 'signed' : 'no-solution'}`;
    host.append(verdict);

    const entries = [
        ['采样率', `${source.sampleRate ?? source.rate} Hz`],
        ['枚举排播组合', result.evaluated],
        ['可行组合', result.ok ? result.feasibleCount : 0],
    ];
    if (result.ok) {
        const selected = result.selected;
        entries.push(
            ['实声结束', `最后支撑样点 ${selected.lastSoundSample}（排他帧 ${selected.soundEndExclusive}，${formatNumber(selected.lastSoundSample / selected.sampleRate * 1000, 2)} ms）`],
            ['选择规则', result.selection.rule],
        );
    } else {
        entries.push(['冲突诊断组数', result.diagnostics?.length ?? 0]);
    }
    host.append(metricList(entries));
}

function renderArrivals() {
    const rows = Object.entries(normalized.arrivals).map(([key, arrival]) => {
        const [box, seat] = key.split('\u0000');
        return [
            box,
            seat,
            `≥ ${normalized.threshold}`,
            arrival.status === 'detected' ? arrival.index : '未测到',
            arrival.status === 'detected' ? formatNumber(arrival.value) : '补录',
            arrival.status === 'detected' ? '已检出' : '须补录',
        ];
    });
    document.querySelector('#arrival-table').replaceChildren(
        table(['箱', '席', '首达门槛', '首达样点', '首达值', '状态'], rows),
    );
}

function renderSchedule() {
    const host = document.querySelector('#schedule-table');
    if (!result.ok) {
        host.replaceChildren(table(['工单', '公告', '指定箱', '指定席', '起播', '保护窗'], [
            ['—', '无解，未生成签发排播', '—', '—', '—', '—'],
        ]));
        return;
    }
    const arrivalById = new Map(result.selected.arrivals.map(row => [row.announcementId, row.arrival]));
    const rows = result.selected.assignment.map(row => {
        const announcement = normalized.announcements.find(a => a.id === row.id);
        const arrival = arrivalById.get(row.id);
        let windowCell = '—';
        if (arrival?.status === 'detected') {
            const start = row.start + arrival.index + announcement.guardOffset;
            const end = start + announcement.guardLength;
            const tag = element('span', `[${start}, ${end})`);
            tag.className = 'window-tag';
            windowCell = tag;
        }
        return [
            `工单 ${row.order + 1}`,
            row.label,
            row.box,
            row.seat,
            `第 ${row.start} 样点`,
            arrival?.status === 'detected' ? `第 ${arrival.index} 样点` : '未测到',
            windowCell,
        ];
    });
    host.replaceChildren(table(['工单', '公告', '指定箱', '指定席', '选定起播', '本席首达', '半开保护窗'], rows));
}

function renderPeaks() {
    if (!waves) {
        document.querySelector('#peak-table').replaceChildren(element('p', '无解时没有可签发的全场波形。'));
        return;
    }
    const rows = [
        ...waves.seats.map(seat => [
            `席 · ${seat.id}`, '全场合成（含尾声）', `|peak|=${formatNumber(seat.peak)}`,
            seat.peakSamples.join('/'), `≤ ${seat.limit}`,
            seat.peak <= seat.limit + 1e-10 ? '达标' : '越限',
        ]),
        ...waves.boxes.map(box => [
            `箱 · ${box.id}`, '实际送播总线', `|peak|=${formatNumber(box.peak)}`,
            box.peakSamples.join('/'), `≤ ${box.limit}`,
            box.peak <= box.limit + 1e-10 ? '达标' : '越限',
        ]),
    ];
    document.querySelector('#peak-table').replaceChildren(
        table(['通道', '类型', '绝对峰值', '峰值样点', '上限', '判定'], rows),
    );
}

function sourceCell(sources) {
    const host = element('div');
    host.className = 'conflict-source';
    if (!sources?.length) {
        host.textContent = '—';
        return host;
    }
    for (const source of sources) {
        const line = element('div', `${source.label}（${source.announcementId}）起播 ${source.start}：有符号贡献 ${formatNumber(source.contribution)}`);
        host.append(line);
    }
    return host;
}

function flattenDiagnostics(diagnostics) {
    const rows = [];
    for (const diagnostic of diagnostics ?? []) {
        const candidate = diagnostic.assignment
            ? diagnostic.assignment.map(a => `${a.label}=${a.start}`).join('，')
            : `起播元组 [${diagnostic.starts.join(', ')}]`;
        for (const violation of diagnostic.violations ?? []) {
            const type = {
                masking: '保护窗遮盖越限',
                'seat-peak': '席位合成峰值越限',
                'box-send-peak': '箱送播幅值越限',
                'first-arrival-missing': '首达未测到',
            }[violation.kind] ?? violation.kind;
            const target = violation.protectedLabel
                ? `保护对象 ${violation.protectedLabel} / ${violation.seat ?? ''}`
                : violation.seat ?? violation.box ?? '—';
            const windowText = violation.window ? `窗 [${violation.window[0]}, ${violation.window[1]})` : '—';
            const actual = violation.actualOtherSignedSum ?? violation.actualSignedSample ?? violation.actual;
            rows.push([
                candidate,
                type,
                target,
                violation.sample === undefined ? '—' : `样点 ${violation.sample}（${formatNumber((violation.timeSeconds ?? violation.sample / result.sampleRate) * 1000, 2)} ms）`,
                `${windowText}；上限 ${formatNumber(violation.limit)}`,
                actual === undefined ? '—' : `${formatNumber(actual)}（|${formatNumber(violation.absoluteOtherSum ?? violation.absolutePeak ?? Math.abs(actual))}|）`,
                sourceCell(violation.sources),
            ]);
        }
    }
    return rows;
}

function renderConflicts() {
    const host = document.querySelector('#conflict-table');
    const diagnostics = result.ok ? result.rejectedDiagnostics ?? [] : result.diagnostics ?? [];
    const rows = flattenDiagnostics(diagnostics);
    if (result.ok && result.selected.violations.length === 0 && rows.length === 0) {
        host.replaceChildren(element('p', '选定排播在所有保护窗、席位峰值和箱送播约束下均无冲突。'));
        return;
    }
    if (!rows.length) {
        host.replaceChildren(element('p', result.ok ? '选定排播无冲突。' : '无解，但未保留可展示的冲突明细。'));
        return;
    }
    host.replaceChildren(table(
        ['候选起播', '问题', '保护对象/通道', '冲突样点', '窗口与上限', '有符号实测', '公告来源'],
        rows,
    ));
}

function renderProof() {
    if (!result.ok || !waves) {
        proofHost.replaceChildren(element('p', result.message));
        document.querySelector('#chart-legend').textContent = '';
        return;
    }
    proofHost.innerHTML = scheduleProofChart({ normalized, result, waves });
    document.querySelector('#chart-legend').textContent =
        '绿色半透明区间是受保护公告从本席实测首达起算的半开窗；红色虚线是幅值上限。波形直接使用签发幅度与完整卷积尾声，未做归一化或自动增益。';
}

function addAudioItem(title, samples, rate, filename) {
    const body = wavMono(samples, rate);
    const url = URL.createObjectURL(new Blob([body], { type: 'audio/wav' }));
    objectUrls.push(url);

    const item = element('div');
    item.className = 'audio-item';
    item.append(element('strong', title));

    const audio = element('audio');
    audio.controls = true;
    audio.src = url;
    item.append(audio);

    const button = element('button', '下载 WAV');
    button.type = 'button';
    button.onclick = () => download({ name: filename, body, type: 'audio/wav', label: '下载' });
    item.append(button);
    audioList.append(item);
}

function renderPair() {
    if (!waves)
        return;
    const box = waves.boxes.find(item => item.id === boxSelect.value) ?? waves.boxes[0];
    const seat = waves.seats.find(item => item.id === seatSelect.value) ?? waves.seats[0];
    const body = wavAlignedPair(box.samples, seat.samples, result.sampleRate);
    const url = URL.createObjectURL(new Blob([body], { type: 'audio/wav' }));
    objectUrls.push(url);

    pairAudio.replaceChildren();
    const wrap = element('div');
    wrap.className = 'audio-item';
    wrap.append(element('strong', `同零帧对照：左 ${box.id} 送播／右 ${seat.id} 试听`));
    const audio = element('audio');
    audio.controls = true;
    audio.src = url;
    wrap.append(audio);
    const button = element('button', '下载对照 WAV');
    button.type = 'button';
    button.onclick = () => download({
        name: `同零帧对照-${box.id}-${seat.id}.wav`,
        body,
        type: 'audio/wav',
        label: '下载',
    });
    wrap.append(button);
    pairAudio.append(wrap);
}

function renderAudio() {
    clearObjectUrls();
    audioList.replaceChildren();
    pairAudio.replaceChildren();
    boxSelect.replaceChildren();
    seatSelect.replaceChildren();

    if (!waves) {
        audioList.append(element('p', '无解时不生成试听文件。'));
        return;
    }

    for (const box of waves.boxes) {
        const option = element('option', box.id);
        option.value = box.id;
        boxSelect.append(option);
    }
    for (const seat of waves.seats) {
        const option = element('option', seat.id);
        option.value = seat.id;
        seatSelect.append(option);
    }
    if (waves.seats.some(seat => seat.id === '乙席'))
        seatSelect.value = '乙席';

    for (const seat of waves.seats)
        addAudioItem(`席试听 · ${seat.id}`, seat.samples, result.sampleRate, `${seat.id}-试听.wav`);
    for (const box of waves.boxes)
        addAudioItem(`实际送播 · ${box.id}`, box.samples, result.sampleRate, `${box.id}-送播.wav`);

    renderPair();
}

function render() {
    renderSummary();
    renderArrivals();
    renderSchedule();
    renderPeaks();
    renderConflicts();
    renderProof();
    renderAudio();
}

function applySource(raw) {
    const nextNormalized = normalizeScheduleCase(raw);
    const nextResult = solveScheduleProof(raw);
    source = raw;
    normalized = nextNormalized;
    result = nextResult;
    waves = result.ok ? selectedWaveforms(result) : null;
    sourceText.value = JSON.stringify(source, null, 2);
    notice.textContent = result.ok
        ? `校样完成，选定 ${result.selected.assignment.map(a => `${a.label}=${a.start}`).join('、')}。`
        : result.message;
    render();
}

document.querySelector('#apply').onclick = () => {
    try {
        applySource(JSON.parse(sourceText.value));
    } catch (error) {
        notice.textContent = error.message;
    }
};
document.querySelector('#load-baseline').onclick = () => applySource(trialScheduleCase());
document.querySelector('#load-modified').onclick = () => applySource(modifiedTrialScheduleCase());
jsonButton.onclick = () => download({
    name: 'schedule-proof.json',
    body: JSON.stringify(result, null, 2),
    type: 'application/json',
    label: '下载',
});
fileInput.onchange = async () => {
    const file = fileInput.files?.[0];
    if (!file)
        return;
    try {
        const raw = await readSource(file);
        applySource(raw);
    } catch (error) {
        notice.textContent = error.message;
    } finally {
        fileInput.value = '';
    }
};
document.querySelector('#make-pair').onclick = renderPair;
boxSelect.onchange = renderPair;
seatSelect.onchange = renderPair;

sourceText.value = JSON.stringify(source, null, 2);
render();
