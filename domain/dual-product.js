import { dualSample } from './dual-sample.js';
import { loadDual } from './dual-pipeline.js';
import { dualViews } from './dual-views.js';

// 双试声总线签档产品：与原单次校准 product 并存，原链路保持不变。
export const dualProduct = {
    sample: dualSample,
    load: loadDual,
    views: dualViews,
    // 试听视图的席/试次切换控件；状态保存在会话 state.options 中。
    controls(state) {
        const ready = state?.result?.plan?.seats?.filter(s => s.status === 'ready') ?? [];
        const seatId = state.options?.seat && ready.some(s => s.id === state.options.seat)
            ? state.options.seat
            : ready[0]?.id ?? '';
        return [
            {
                label: '试听席',
                options: ready.map(s => [s.id, s.name]),
                value: seatId,
                run: value => { state.options = { ...state.options, seat: value, take: 0 }; },
            },
            {
                label: '试次',
                options: [['0', '第一次试声'], ['1', '第二次试声']],
                value: String(state.options?.take ?? 0),
                run: value => { state.options = { ...state.options, take: Number(value) }; },
            },
        ];
    },
};
