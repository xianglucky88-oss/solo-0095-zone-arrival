#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import {
    encodePcm16,
    solveSafeSchedule,
    verifyReceivedTable,
} from '../domain/safe-switch.js';
import { runAcceptance } from './safe-switch-scenarios.js';

function parseArgs(argv) {
    const options = { positional: [], strict: false };
    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        if (arg === '--out') options.out = argv[++i];
        else if (arg === '--table') options.table = argv[++i];
        else if (arg === '--wav') options.wav = argv[++i];
        else if (arg === '--report') options.report = argv[++i];
        else if (arg === '--strict') options.strict = true;
        else if (arg === '--help' || arg === '-h') options.help = true;
        else options.positional.push(arg);
    }
    return options;
}

async function readJson(path) {
    return JSON.parse(await readFile(resolve(path), 'utf8'));
}

async function writeJson(path, value) {
    await mkdir(resolve(path, '..'), { recursive: true });
    await writeFile(resolve(path), `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

async function writeWav(path, left, right, rate, gain) {
    await mkdir(resolve(path, '..'), { recursive: true });
    const buffer = encodePcm16(left, right, rate, gain);
    await writeFile(resolve(path), Buffer.from(buffer));
}

function printHelp() {
    console.log(`安全拨档表工具

用法:
  node tools/safe-switch.js acceptance [--out deliverables/acceptance]
  node tools/safe-switch.js solve <work-order.json> [--out dir] [--table path] [--wav path] [--report path]
  node tools/safe-switch.js verify <work-order.json> <table.json> [--out dir] [--report path] [--wav path] [--strict]

说明:
  solve  枚举合法拨档组合，返回最早完成的安全表；无解时输出旧档试听。
  verify 只按实收表复核，不替表选择或修改任何生效样点。
`);
}

async function main() {
    const [command, ...argv] = process.argv.slice(2);
    const args = parseArgs(argv);
    if (args.help || !command) {
        printHelp();
        if (!command) process.exitCode = 1;
        return;
    }

    if (command === 'acceptance') {
        const summary = await runAcceptance({ outDir: args.out ? resolve(args.out) : undefined });
        console.log(JSON.stringify({
            status: 'acceptance-complete',
            outDir: summary.outDir,
            solution: summary.solution,
            swapped: summary.swapped,
            deadlineThree: summary.deadlineThree,
        }, null, 2));
        return;
    }

    if (command === 'solve') {
        const [orderPath] = args.positional;
        if (!orderPath) throw new Error('solve 需要工单 JSON 路径。');
        const workOrder = await readJson(orderPath);
        const result = solveSafeSchedule(workOrder);
        const outDir = resolve(args.out ?? 'deliverables/solve');
        const tablePath = resolve(args.table ?? `${outDir}/safe-switch-table.json`);
        const wavPath = resolve(args.wav ?? `${outDir}/safe-switch-preview.wav`);
        const reportPath = resolve(args.report ?? `${outDir}/solution-report.json`);

        if (result.status === 'safe') {
            await writeJson(tablePath, {
                ...result.table,
                protectionGain: result.protection.protectionGain,
                audioFile: basename(wavPath),
            });
            await writeWav(wavPath, result.channels.left, result.channels.right, result.order.sampleRate, result.protection.protectionGain);
            await writeJson(reportPath, result);
            console.log(`safe table: ${tablePath}`);
            console.log(`PCM16 stereo: ${wavPath} (protectionGain=${result.protection.protectionGain})`);
            console.log(`events: ${result.table.events.map(e => `${e.processorId}@${e.sample}`).join(', ')}; completion=${result.table.completionSample}`);
        } else {
            await writeJson(tablePath, {
                ...result.fallback.table,
                protectionGain: result.fallback.protection.protectionGain,
                audioFile: basename(wavPath),
            });
            await writeWav(wavPath, result.fallback.channels.left, result.fallback.channels.right, result.order.sampleRate, result.fallback.protection.protectionGain);
            await writeJson(reportPath, result);
            console.log(`no-safe-schedule: ${result.reason}`);
            console.log(`old-only table: ${tablePath}`);
            console.log(`old-only PCM16 stereo: ${wavPath}`);
            if (args.strict) process.exitCode = 2;
        }
        return;
    }

    if (command === 'verify') {
        const [orderPath, tablePathArg] = args.positional;
        if (!orderPath || !tablePathArg) throw new Error('verify 需要工单 JSON 和实收拨档表 JSON 路径。');
        const workOrder = await readJson(orderPath);
        const receivedTable = await readJson(tablePathArg);
        const report = verifyReceivedTable(workOrder, receivedTable);
        const outDir = resolve(args.out ?? 'deliverables/verify');
        const reportPath = resolve(args.report ?? `${outDir}/verification-report.json`);
        const wavPath = resolve(args.wav ?? `${outDir}/verified-preview.wav`);
        await writeJson(reportPath, report);
        if (report.channels) {
            await writeWav(wavPath, report.channels.left, report.channels.right, report.order.sampleRate, report.protection.protectionGain);
        }
        console.log(JSON.stringify({
            status: report.status,
            valid: report.valid,
            errors: report.errors,
            firstViolation: report.firstViolation,
            table: report.table ? { completionSample: report.table.completionSample, events: report.table.events.map(e => `${e.processorId}@${e.sample}`) } : null,
            report: reportPath,
            wav: report.channels ? wavPath : null,
        }, null, 2));
        if (args.strict && !report.valid) process.exitCode = 2;
        return;
    }

    throw new Error(`未知命令：${command}`);
}

main().catch(error => {
    console.error(error.message);
    process.exit(1);
});
