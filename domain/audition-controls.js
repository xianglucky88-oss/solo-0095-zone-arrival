import { dispatchBatch, captureRecording, signOff, reselectBatch, rollbackBatch, delayChanged } from './audition-batch.js';

// 试音批次操作的控制描述。run 只改会话态并返回提示信息；时钟来自批次状态。
export function auditionControls(result, state) {
    const audition = state.audition;
    if (!audition || !result.audition)
        return [];
    const { spec, plan } = result.audition;
    const batch = audition.batch;
    const controls = [{
        label: batch ? '重新下发当前批次' : '生成当前批次',
        run: () => {
            const next = dispatchBatch(audition);
            return `已下发批次 ${next.id}（开始时点 ${next.startedAt}）。`;
        },
    }];
    if (batch) {
        // 重选：从试拨表候选里挑一个可行/原配置，撤本批签单和现场试听。
        const options = plan.options.map((option, index) => [String(index), `${option.signs.map(s => s > 0 ? '+' : '-').join(' ')}｜翻 ${option.flips}｜最差 ${option.worstRatio.toFixed(3)}${option.feasible ? '' : '·不达标'}`]);
        controls.push({
            label: '重选极性配置', value: String(batch.selectedIndex), options,
            run: value => {
                const index = Number(value);
                reselectBatch(audition, index);
                return `已重选配置 [${plan.options[index].signs.join(', ')}]，本批签单和现场试听已撤。`;
            },
        });
        controls.push({
            label: '回拨原接线',
            run: () => {
                rollbackBatch(audition);
                return '已回拨原接线并另起批次，本批签单和现场试听已撤。';
            },
        });
        controls.push({
            label: '改延时（模拟延时计划变更）',
            run: () => {
                delayChanged(audition);
                return '延时已变更：撤本批签单和现场试听，另起批次。';
            },
        });
        // 采集一条归属本批的全开实录：按当前试拨表选中配置合成贴近预测的现场声。
        controls.push({
            label: '采集本批全开实录',
            run: () => {
                const option = plan.options[batch.selectedIndex] ?? plan.options[0];
                const candidate = plan.candidates.find(entry => entry.signs.every((sign, i) => sign === option.signs[i]));
                const recorded = captureRecording(audition, plan, { signs: candidate.signs, origin: spec.zero, pcm: candidate.pcm.map((v, i) => v * (1 + .004 * Math.sin(i / 3))) });
                return `已采集实录 ${recorded.id}，归属批次 ${recorded.batchId}（采集时点 ${recorded.capturedAt}）。`;
            },
        });
        controls.push({
            label: '正式签单',
            disabled: !batch.recordings.length || !!batch.signed,
            run: () => {
                const signed = signOff(audition, spec, plan);
                return `签单核验通过：实录 ${signed.recordingId}，签单时点 ${signed.signedAt}。`;
            },
        });
    }
    return controls;
}
