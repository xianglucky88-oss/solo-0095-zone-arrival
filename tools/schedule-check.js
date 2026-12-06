import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
    trialScheduleCase,
    modifiedTrialScheduleCase,
    normalizeScheduleCase,
    evaluateAssignment,
    solveScheduleProof,
    selectedWaveforms,
} from '../domain/schedule-proof.js';
import { wavMono, wavAlignedPair } from '../domain/schedule-audio.js';

const here = dirname(fileURLToPath(import.meta.url));
const workspaceRoot = join(here, '..');

function approx(actual, expected, label) {
    assert.ok(
        Math.abs(actual - expected) <= 1e-10,
        `${label}：期望 ${expected}，实得 ${actual}`,
    );
}

function violationKinds(report) {
    return report.violations.map(v => `${v.kind}@${v.seat ?? v.box ?? ''}#${v.sample}`);
}

function printCandidateTable(title, normalized, fixedStarts) {
    console.log(`\n[${title}] 首达：`);
    for (const [key, arrival] of Object.entries(normalized.arrivals)) {
        const [box, seat] = key.split('\u0000');
        if (normalized.announcements.some(a => `${a.box}\u0000${a.seat}` === key))
            console.log(`  ${box} → ${seat}: 样点 ${arrival.index}（值 ${arrival.value}）`);
    }

    const [aStart, bCandidates] = fixedStarts;
    const rows = bCandidates.map(bStart => {
        const report = evaluateAssignment(normalized, [aStart, bStart]);
        const peakText = normalized.seatIds.map(seat => {
            const seatReport = report.seats.find(item => item.id === seat);
            return `${seat}峰值=${seatReport.peak.toFixed(4)}@${seatReport.peakSamples.join('/')}`;
        }).join('，');
        console.log(`  乙起播=${bStart}: ${report.ok ? '可签' : '不可签'}；${peakText}`);
        for (const violation of report.violations) {
            if (violation.kind === 'masking') {
                const sourceText = violation.sources
                    .map(s => `${s.label}(${s.announcementId}) 贡献 ${s.contribution.toFixed(4)}`)
                    .join(' + ');
                console.log(
                    `    保护冲突：保护 ${violation.protectedLabel}@${violation.seat} `
                    + `窗[${violation.window[0]},${violation.window[1]}) 样点 ${violation.sample}，`
                    + `其他公告有符号和=${violation.actualOtherSignedSum.toFixed(4)} > ${violation.limit}；来源：${sourceText}`,
                );
            } else if (violation.kind === 'seat-peak') {
                const sourceText = violation.sources
                    .map(s => `${s.label} 贡献 ${s.contribution.toFixed(4)}`)
                    .join(' + ');
                console.log(
                    `    席位峰值：${violation.seat} 样点 ${violation.sample} 值 ${violation.actualSignedSample.toFixed(4)} `
                    + `> ${violation.limit}；来源：${sourceText}`,
                );
            } else {
                console.log(`    ${violation.kind}: ${JSON.stringify(violation)}`);
            }
        }
        return { bStart, report };
    });
    return rows;
}

async function writeTrialArtifacts(caseName, input, solution) {
    const directory = join(workspaceRoot, 'output', 'schedule-proof', caseName);
    await mkdir(directory, { recursive: true });
    const waveforms = selectedWaveforms(solution);

    await writeFile(join(directory, 'schedule-proof.json'), JSON.stringify(solution, null, 2));

    for (const seat of waveforms.seats) {
        const body = wavMono(seat.samples, waveforms.sampleRate);
        await writeFile(join(directory, `${seat.id}-试听.wav`), Buffer.from(body));
    }
    for (const box of waveforms.boxes) {
        const body = wavMono(box.samples, waveforms.sampleRate);
        await writeFile(join(directory, `${box.id}-送播.wav`), Buffer.from(body));
    }

    const bBox = waveforms.boxes.find(box => box.id === '乙箱').samples;
    const bSeat = waveforms.seats.find(seat => seat.id === '乙席').samples;
    const pair = wavAlignedPair(bBox, bSeat, waveforms.sampleRate);
    await writeFile(join(directory, '同零帧对照-乙箱送播-乙席试听.wav'), Buffer.from(pair));

    return { directory, waveforms, pair };
}

export async function runPrescribedChecks({ writeArtifacts = true } = {}) {
    const baseline = trialScheduleCase();
    const baselineCase = normalizeScheduleCase(baseline);
    const baselineRows = printCandidateTable('原试单（甲→甲末项 +0.5）', baselineCase, [0, [0, 1, 2]]);

    const b0 = baselineRows.find(row => row.bStart === 0).report;
    const b1 = baselineRows.find(row => row.bStart === 1).report;
    const b2 = baselineRows.find(row => row.bStart === 2).report;

    assert.equal(b0.ok, false, '基线乙在 0 时必须不可签');
    assert.ok(b0.violations.some(v => v.kind === 'seat-peak' && v.seat === '甲席' && v.sample === 2),
        '乙=0 应在甲席第 2 样点因尾响同相叠加超峰值');
    approx(b0.violations.find(v => v.kind === 'seat-peak' && v.seat === '甲席' && v.sample === 2)
        .actualSignedSample, 0.65, '甲席第2样点合成');

    assert.equal(b1.ok, false, '基线乙在 1 时必须不可签');
    assert.ok(b1.violations.some(v => v.kind === 'masking'
        && v.protectedAnnouncementId === '乙' && v.seat === '乙席' && v.sample === 1),
        '乙=1 时乙席第1样点应落在乙的保护窗内且被甲尾响遮盖');
    const guardConflict = b1.violations.find(v => v.kind === 'masking' && v.sample === 1);
    approx(guardConflict.actualOtherSignedSum, 0.2, '保护窗内其他公告有符号和');
    assert.deepEqual(guardConflict.sources.map(s => s.announcementId), ['甲']);
    assert.ok(b1.violations.some(v => v.kind === 'seat-peak' && v.seat === '乙席' && v.sample === 1),
        '乙=1 时乙席第1样点合成 0.7 也超过席位峰值');

    assert.equal(b2.ok, true, '基线只有乙=2 可签');
    assert.deepEqual(violationKinds(b2), []);

    const baselineSolution = solveScheduleProof(baseline);
    assert.equal(baselineSolution.ok, true);
    assert.equal(baselineSolution.status, 'signed');
    assert.deepEqual(baselineSolution.selected.starts, [0, 2]);
    assert.equal(baselineSolution.feasibleCount, 1);

    const baselineWave = selectedWaveforms(baselineSolution);
    const yi = baselineWave.seats.find(seat => seat.id === '乙席').samples;
    assert.deepEqual(yi, [0, 0.2, 0.5, 0, -0.25], '乙席同零帧波形须保留第4样点负尾声');
    approx(yi[4], -0.25, '乙席第4样点负尾声');
    const yiWav = wavMono(yi, 8000);
    const yiWavNegativeTail = new DataView(yiWav).getInt16(44 + 4 * 2, true);
    assert.equal(yiWavNegativeTail, -8192, 'WAV 试听须保留 -0.25 签发幅度的16位量化');

    console.log(`\n基线选定：甲起播=0，乙起播=2；实声结束排他帧=${baselineSolution.selected.soundEndExclusive}（第4样点为最后负尾声）。`);

    let baselineArtifacts;
    if (writeArtifacts)
        baselineArtifacts = await writeTrialArtifacts('baseline-a-to-a-plus-0.5', baseline, baselineSolution);
    console.log(`基线波形：乙席 = [${yi.join(', ')}]`);
    if (baselineArtifacts)
        console.log(`基线 artifacts: ${baselineArtifacts.directory}`);

    const modified = modifiedTrialScheduleCase();
    const modifiedCase = normalizeScheduleCase(modified);
    const modifiedRows = printCandidateTable('改样（甲箱→甲席末项改为 -0.5）', modifiedCase, [0, [0, 1, 2]]);
    const m0 = modifiedRows.find(row => row.bStart === 0).report;
    const m1 = modifiedRows.find(row => row.bStart === 1).report;
    const m2 = modifiedRows.find(row => row.bStart === 2).report;

    assert.equal(m0.ok, true, '改符号后同刻开播乙=0 必须可签');
    assert.equal(m1.ok, false, '改符号后乙=1 仍应因保护窗/峰值不可签');
    assert.equal(m2.ok, true, '改符号后乙=2 仍可签');
    approx(m0.seats.find(s => s.id === '甲席').samples[2], 0.15, '反相尾响抵消后甲席第2样点');

    const modifiedSolution = solveScheduleProof(modified);
    assert.equal(modifiedSolution.ok, true);
    assert.deepEqual(modifiedSolution.selected.starts, [0, 0], '最早实声结束的同刻排播应胜出');
    assert.equal(modifiedSolution.selected.soundEndExclusive, 3);
    const modifiedWave = selectedWaveforms(modifiedSolution);
    const modifiedJia = modifiedWave.seats.find(seat => seat.id === '甲席').samples;
    const modifiedYi = modifiedWave.seats.find(seat => seat.id === '乙席').samples;
    approx(modifiedJia[2], 0.15, '修改后甲席第2样点合成');
    assert.deepEqual(modifiedYi, [0.5, 0.2, -0.25], '修改后同刻乙席完整尾声');

    console.log(`\n改样选定：甲起播=0，乙起播=0；实声结束排他帧=${modifiedSolution.selected.soundEndExclusive}，同刻开播可签。`);

    let modifiedArtifacts;
    if (writeArtifacts)
        modifiedArtifacts = await writeTrialArtifacts('modified-a-to-a-minus-0.5', modified, modifiedSolution);
    console.log(`改样甲席 = [${modifiedJia.map(v => Number(v.toFixed(12))).join(', ')}]`);
    console.log(`改样乙席 = [${modifiedYi.join(', ')}]`);
    if (modifiedArtifacts)
        console.log(`改样 artifacts: ${modifiedArtifacts.directory}`);

    const impossible = trialScheduleCase();
    impossible.seatPeakLimit = 0.01;
    const noSolution = solveScheduleProof(impossible);
    assert.equal(noSolution.ok, false);
    assert.equal(noSolution.status, 'no-solution');
    assert.ok(noSolution.diagnostics.length > 0, '无解时须返回冲突反馈');
    console.log(`\n无解反馈检查通过：枚举 ${noSolution.evaluated} 种，保留 ${noSolution.diagnostics.length} 组冲突诊断。`);

    return { baselineSolution, modifiedSolution, baselineArtifacts, modifiedArtifacts };
}

const invokedDirectly = process.argv[1]
    && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
    runPrescribedChecks()
        .then(() => console.log('\n排播校样试单全部核对通过。'))
        .catch(error => {
            console.error(error);
            process.exitCode = 1;
        });
}
