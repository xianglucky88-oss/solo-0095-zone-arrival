// 剧场工单素材的载入入口：识别剧场共享补偿工单形状，生成同一领域结果，
// 供页面视图、下载与 Node 验收共用。普通分区校准素材仍走 pipeline.calibrate。
import { normalizeWorkOrder, solveSharedCompensation } from './shared-plan.js';
import { buildTheaterReport } from './theater-report.js';

export function isTheaterWorkOrder(raw) {
    return Boolean(raw && typeof raw === 'object' && (
        raw.kind === 'theater-shared-reflection'
        || (Array.isArray(raw.delays) && Array.isArray(raw.seats)
            && raw.seats.some(seat => seat && Array.isArray(seat.response)))
    ));
}

export function loadTheaterWorkOrder(raw) {
    const order = normalizeWorkOrder(raw);
    const solution = solveSharedCompensation(raw);
    const report = buildTheaterReport(raw);
    return { kind: 'theater', order, solution, report };
}
