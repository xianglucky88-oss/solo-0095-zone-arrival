import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
    decodeStereoPcm16,
    encodePcm16,
    pcm16Samples,
    solveSafeSchedule,
    verifyReceivedTable,
} from '../domain/safe-switch.js';

const firstRecording = [0.75, 0.75, -0.75, -0.25, 0.75, 0.75];
const secondRecording = firstRecording.map(value => -value);

export const acceptanceOrder = Object.freeze({
    version: 1,
    id: 'acceptance-equal-amplitude-anti-phase',
    sampleRate: 48000,
    programLength: 6,
    delayBudget: 2,
    limits: { amplitude: 0.3125, step: 0.3125 },
    writeSlots: [2, 3, 4],
    deadline: 4,
    processors: [
        {
            id: 'P1',
            name: '第一台',
            pcm: [...firstRecording],
            oldDelay: 0,
            newDelay: 1,
        },
        {
            id: 'P2',
            name: '第二台',
            pcm: [...secondRecording],
            oldDelay: 0,
            newDelay: 0.5,
        },
    ],
});

export const swappedTable = Object.freeze({
    version: 1,
    kind: 'safe-switch-table',
    workOrderId: acceptanceOrder.id,
    sampleRate: 48000,
    programLength: 6,
    listeningLength: 7,
    deadline: 4,
    completionSample: 4,
    eventCount: 2,
    events: [
        {
            effectiveOrder: 1,
            processorId: 'P2',
            processorIndex: 1,
            processorName: '第二台',
            inputOrder: 1,
            sample: 3,
            oldDelay: 0,
            newDelay: 0.5,
        },
        {
            effectiveOrder: 2,
            processorId: 'P1',
            processorIndex: 0,
            processorName: '第一台',
            inputOrder: 0,
            sample: 4,
            oldDelay: 0,
            newDelay: 1,
        },
    ],
});

export const deadlineThreeOrder = Object.freeze({
    ...acceptanceOrder,
    id: 'acceptance-deadline-3-fallback',
    deadline: 3,
});

async function writeJson(path, value) {
    await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function wavReport(buffer) {
    return decodeStereoPcm16(buffer);
}

async function writeExecutionSheet(path, summary) {
    const s = summary.solution;
    const swapped = summary.swapped;
    const d3 = summary.deadlineThree;
    const lines = [
        '# 安全拨档执行表（验收工单）',
        '',
        '- 样点坐标为零基：`sample=3` 表示第 3 个样点时刻；事件在该输出样点立即读取新延时。',
        '- 采样率：48000 Hz；节目长度：6 样点；试听长度：`ceil(6 + max(0, 0, 1, 0.5)) = 7` 样点。',
        '- 两项上限：绝对声幅 ≤ 0.3125；相邻样点绝对差 ≤ 0.3125（首样点与零比较，末样点与零比较）。',
        `- 共用保护增益：${s.protectionGain}；WAV 为立体声 PCM16，左声道全程全旧档，右声道执行实切换。`,
        '',
        '## 按生效顺序执行',
        '',
        '| 顺序 | 生效样点 | 处理器 | 动作 | 旧延时 | 新延时 |',
        '| ---: | ---: | --- | --- | ---: | ---: |',
        ...s.events.map(event => {
            const processor = acceptanceOrder.processors[event.processorId === 'P1' ? 0 : 1];
            return `| ${event.effectiveOrder} | ${event.sample} | ${event.processorId} ${processor.name} | 写入新档并立即生效 | ${processor.oldDelay} | ${processor.newDelay} |`;
        }),
        '',
        '## 安全复核结果',
        '',
        `- 最优右声道浮点序列：\`[${s.rightFloat.join(', ')}]\``,
        `- 右声道 PCM16 整数：\`[${s.rightPcm16.join(', ')}]\`；左声道 PCM16 全为 0。`,
        `- 最大绝对声幅：${s.safety.maxAmplitude}；最大相邻差（含首尾零比较）：${s.safety.maxAdjacentDifference}。`,
        '- 结论：两项均不超过 0.3125，本表是最早完成（完成样点 4）且平手序最优的安全表。',
        '',
        '## 实收调换表复核',
        '',
        `- 调换表为 P2@3、P1@4；右声道序列：\`[${swapped.rightFloat.join(', ')}]\`。`,
        `- 第 4 样点跳变：\`|−0.25 − 0.125| = 0.375 > 0.3125\`。`,
        `- 复核结论：${swapped.firstViolation.kind} 超限，首个超限样点为 ${swapped.firstViolation.sample}；该表不得作为安全执行表。`,
        '',
        '## 截止刻提前到 3',
        '',
        `- 合法候选只有 P1@2→P2@3 与 P2@2→P1@3；候选数 ${d3.candidateCount}。`,
        `- 两者均在第 2 样点超限（分别为 0.75 和 0.375 的声幅/跳变），因此无安全拨档表。`,
        `- 按规则退回旧档试听：${summary.paths.oldOnlyFallback}；旧档反相混音为全零，长度仍按工单所有旧/新延时最大值取 7 样点。`,
        '',
        '## 复现命令',
        '',
        '```sh',
        'npm run safe-check',
        'node tools/safe-switch.js verify deliverables/acceptance/work-order.json deliverables/acceptance/swapped-table.json',
        '```',
        '',
        '机器可读表：`safe-switch-table.json`；试听：`safe-switch-preview.wav`；完整证据：`acceptance-report.json`。',
        '',
    ];
    await writeFile(path, lines.join('\n'), 'utf8');
}

export async function runAcceptance(options = {}) {
    const outDir = options.outDir ?? join(process.cwd(), 'deliverables', 'acceptance');
    await mkdir(outDir, { recursive: true });

    await writeJson(join(outDir, 'work-order.json'), acceptanceOrder);
    await writeJson(join(outDir, 'swapped-table.json'), swappedTable);
    await writeJson(join(outDir, 'deadline-3-work-order.json'), deadlineThreeOrder);

    const solution = solveSafeSchedule(acceptanceOrder);
    if (solution.status !== 'safe') {
        throw new Error(`验收工单未找到安全表：${solution.reason}`);
    }

    const tablePath = join(outDir, 'safe-switch-table.json');
    const deliveredTable = {
        ...solution.table,
        protectionGain: solution.protection.protectionGain,
        audio: {
            file: 'safe-switch-preview.wav',
            format: 'PCM16 signed little-endian stereo',
            sampleRate: solution.order.sampleRate,
            left: 'all-old-profile',
            right: 'received-executed-switch',
        },
    };
    await writeJson(tablePath, deliveredTable);

    const previewBuffer = encodePcm16(
        solution.channels.left,
        solution.channels.right,
        solution.order.sampleRate,
        solution.protection.protectionGain,
    );
    const previewPath = join(outDir, 'safe-switch-preview.wav');
    await writeFile(previewPath, Buffer.from(previewBuffer));
    const previewPcm = wavReport(previewBuffer);

    const swapped = verifyReceivedTable(acceptanceOrder, swappedTable);
    await writeJson(join(outDir, 'swapped-verification.json'), swapped);
    const swappedBuffer = encodePcm16(
        swapped.channels.left,
        swapped.channels.right,
        swapped.order.sampleRate,
        swapped.protection.protectionGain,
    );
    await writeFile(join(outDir, 'swapped-switching-diagnostic.wav'), Buffer.from(swappedBuffer));

    const deadlineThree = solveSafeSchedule(deadlineThreeOrder, { includeAttempts: true });
    await writeJson(join(outDir, 'deadline-3-report.json'), deadlineThree);
    const fallbackBuffer = encodePcm16(
        deadlineThree.fallback.channels.left,
        deadlineThree.fallback.channels.right,
        deadlineThree.order.sampleRate,
        deadlineThree.fallback.protection.protectionGain,
    );
    const fallbackPath = join(outDir, 'old-only-fallback.wav');
    await writeFile(fallbackPath, Buffer.from(fallbackBuffer));
    const fallbackPcm = wavReport(fallbackBuffer);

    const expectedRight = [0, 0, 0, -0.25, -0.25, 0, 0.1875];
    const actualRight = solution.channels.right.map(value => Number(value.toFixed(12)));
    const summary = {
        outDir,
        paths: {
            workOrder: join(outDir, 'work-order.json'),
            table: tablePath,
            preview: previewPath,
            swappedTable: join(outDir, 'swapped-table.json'),
            swappedVerification: join(outDir, 'swapped-verification.json'),
            swappedDiagnostic: join(outDir, 'swapped-switching-diagnostic.wav'),
            deadlineThreeWorkOrder: join(outDir, 'deadline-3-work-order.json'),
            deadlineThreeReport: join(outDir, 'deadline-3-report.json'),
            oldOnlyFallback: fallbackPath,
        },
        solution: {
            status: solution.status,
            completionSample: solution.table.completionSample,
            events: solution.table.events.map(event => ({
                effectiveOrder: event.effectiveOrder,
                processorId: event.processorId,
                sample: event.sample,
            })),
            length: solution.table.listeningLength,
            protectionGain: solution.protection.protectionGain,
            rightFloat: actualRight,
            rightPcm16: pcm16Samples(solution.channels.right, solution.protection.protectionGain),
            leftPcm16: pcm16Samples(solution.channels.left, solution.protection.protectionGain),
            rightPcm16Decoded: previewPcm.right.map(value => Number(value.toFixed(6))),
            safety: solution.safety,
        },
        swapped: {
            status: swapped.status,
            valid: swapped.valid,
            firstViolation: swapped.safety.firstViolation,
            rightFloat: swapped.channels.right.map(value => Number(value.toFixed(12))),
        },
        deadlineThree: {
            status: deadlineThree.status,
            allowedSlots: deadlineThree.search.allowedSlots,
            candidateCount: deadlineThree.search.candidateCount,
            firstAttemptViolations: deadlineThree.search.attempts.map(attempt => ({
                events: attempt.events,
                firstViolation: attempt.right.firstViolation,
            })),
            fallbackLength: deadlineThree.fallback.table.listeningLength,
            fallbackRight: deadlineThree.fallback.channels.right.map(value => Number(value.toFixed(12))),
            fallbackPcm16Decoded: fallbackPcm.right.map(value => Number(value.toFixed(6))),
        },
        expectedRight,
    };
    await writeJson(join(outDir, 'acceptance-report.json'), summary);
    await writeExecutionSheet(join(outDir, '安全拨档表.md'), summary);
    return summary;
}
