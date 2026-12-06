import { sample } from './sample.js';
import { calibrate } from './pipeline.js';
import { views } from './views.js';
import { theaterWorkOrder } from './theater-case.js';
import { isTheaterWorkOrder, loadTheaterWorkOrder } from './theater-session.js';

function load(raw) {
    if (isTheaterWorkOrder(raw)) return loadTheaterWorkOrder(raw);
    return calibrate(raw);
}

// 页面操作区控件：仅在“选席试听对照”工作流出现席位与节目选择。
function controls(state) {
    if (state?.view !== 'theater-listen') return [];
    const order = state.result?.kind === 'theater' ? state.result.order : theaterWorkOrder();
    const options = state.options ?? {};
    const seatValue = options.theaterSeat ?? order.defaultSeat;
    const programValue = options.theaterProgram ?? order.defaultProgram;
    const seatName = id => order.seats.find(s => s.id === id)?.name ?? id;
    const programName = id => order.programs.find(p => p.id === id)?.name ?? id;
    return [
        {
            label: '试听席位',
            options: order.seats.map(s => [s.id, s.name]),
            value: seatValue,
            run: value => {
                state.options = { ...state.options, theaterSeat: value };
                return `已选${seatName(value)}：原、改单位响应对听同一节目，共用同一补偿档与保护增益。`;
            },
        },
        {
            label: '单声节目',
            options: order.programs.map(p => [p.id, p.name]),
            value: programValue,
            run: value => {
                state.options = { ...state.options, theaterProgram: value };
                return `节目已换为「${programName(value)}」，相叠与尾长已重算。`;
            },
        },
    ];
}

export const product = { sample, load, views, controls };
