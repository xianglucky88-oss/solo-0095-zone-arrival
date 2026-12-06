import { signReturn } from '../domain/return-signing.js';
import { renderMicrophoneWavs } from '../domain/return-audition.js';
import { canonicalReturnOrder } from '../domain/return-fixture.js';
import { download } from './download.js';
import { element } from './dom.js';

const sourceText = document.querySelector('#source-text');
const notice = document.querySelector('#notice');
const resultTable = document.querySelector('#result-table');
const resultTitle = document.querySelector('#result-title');
const metrics = document.querySelector('#metrics');
const exportsPanel = document.querySelector('#exports');
const fileInput = document.querySelector('#source-file');

let artifacts = [];

function setNotice(message, isError = false) {
    notice.textContent = message;
    notice.className = isError ? 'error-text' : '';
}

function addMetric(label, value) {
    metrics.append(element('dt', label), element('dd', String(value)));
}

function formatNumber(value) {
    if (!Number.isFinite(value)) return '—';
    return String(Number(value.toFixed(8)));
}

function buildTable(rows) {
    const table = element('table');
    const head = element('thead');
    const headRow = element('tr');
    for (const label of ['话筒', '获签档', '最坏峰值', '断开版第3点', '返送版第3点', '右声道峰值']) {
        headRow.append(element('th', label));
    }
    head.append(headRow);
    table.append(head);

    const body = element('tbody');
    for (const row of rows) {
        const tr = element('tr');
        for (const value of row) tr.append(element('td', value));
        body.append(tr);
    }
    table.append(body);
    return table;
}

function downloadReport(result) {
    const report = {
        ...result,
        microphones: artifacts.map(({ body, ...metadata }) => ({
            ...metadata,
            wavFile: metadata.name,
        })),
    };
    download({
        name: 'return-signing.json',
        type: 'application/json',
        body: JSON.stringify(report, null, 2),
    });
}

function renderSigned(result) {
    resultTitle.textContent = '已获签';
    resultTitle.className = 'ok-text';
    metrics.replaceChildren();
    addMetric('共同峰值上限', result.peakLimit);
    addMetric('加权档位和', formatNumber(result.objective));
    addMetric('可行组合', `${result.feasibleCombinations} / ${result.totalCombinations}`);
    addMetric('采样率', `${result.sampleRate} Hz`);
    addMetric('保护增益', result.protectionGain ?? 1);

    artifacts = renderMicrophoneWavs(result);
    resultTable.replaceChildren(element('h2', '各话筒签约结果'));
    resultTable.append(buildTable(artifacts.map((artifact, index) => [
        artifact.label,
        formatNumber(result.gains[index]),
        formatNumber(result.worstPeaks[index]),
        formatNumber(artifact.rawLeft[3]),
        formatNumber(artifact.rawRight[3]),
        formatNumber(artifact.peakRight),
    ])));

    exportsPanel.replaceChildren();
    for (const artifact of artifacts) {
        const button = element('button', `下载 ${artifact.label} WAV（左断开／右返送）`);
        button.type = 'button';
        button.onclick = () => download({ name: artifact.name, body: artifact.body, type: artifact.type });
        exportsPanel.append(button);
    }
    const jsonButton = element('button', '下载签约 JSON');
    jsonButton.type = 'button';
    jsonButton.onclick = () => downloadReport(result);
    exportsPanel.append(jsonButton);
}

function renderRejected(result) {
    artifacts = [];
    resultTitle.textContent = '停签';
    resultTitle.className = 'error-text';
    metrics.replaceChildren();
    addMetric('原因代码', result.code);
    addMetric('档位', result.gains ?? '已锁定');
    resultTable.replaceChildren(element('h2', '未获签'));
    const message = element('p', result.message);
    message.className = 'error-text';
    resultTable.append(message);
    exportsPanel.replaceChildren();
}

async function applySource() {
    try {
        const order = JSON.parse(sourceText.value);
        const result = signReturn(order);
        if (result.signed) renderSigned(result);
        else renderRejected(result);
        setNotice(result.message, !result.signed);
    } catch (error) {
        artifacts = [];
        resultTitle.textContent = '输入无效';
        resultTitle.className = 'error-text';
        resultTable.replaceChildren(element('h2', '工单解析失败'), element('p', error.message));
        exportsPanel.replaceChildren();
        setNotice(error.message, true);
    }
}

sourceText.value = JSON.stringify(canonicalReturnOrder, null, 2);
document.querySelector('#sign-button').addEventListener('click', applySource);
document.querySelector('#reset-button').addEventListener('click', () => {
    sourceText.value = JSON.stringify(canonicalReturnOrder, null, 2);
    applySource();
});
fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    if (file.size > 16 * 1024 * 1024) {
        setNotice('工单超过 16 MiB。', true);
        return;
    }
    sourceText.value = await file.text();
    fileInput.value = '';
    await applySource();
});

applySource();
