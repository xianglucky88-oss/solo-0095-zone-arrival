// 工单验收用的剧场同箱场景（题目给定数据，原样固化为领域素材）。
//
// 单位试脉冲（第 0 样点幅度 1）下：
//  甲席在第 3、5 样点录得 0.5、0.25，录音在第 5 样点结束；
//  乙席在第 4、6 样点录得 -0.5、-0.125，录音在第 6 样点结束。
// 其余样点皆零；下标 0 即共同发射零点，零点前无声（数组以前导零表示）。

export const THEATER_RATE = 48000;

export function theaterWorkOrder() {
    return {
        kind: 'theater-shared-reflection',
        version: 1,
        rate: THEATER_RATE,
        emissionZero: 0,
        threshold: 0.1,          // 直达门槛
        directWindow: 2,         // 直达窗两点
        tolerance: 0,            // 容差零
        budget: 0.5,             // 总附加预算
        searchWindow: { start: 0, end: 6 },
        delays: [
            { delay: 1, levels: [0, -0.2] },
            { delay: 2, levels: [0, -0.2, -0.4, -0.5] },
            { delay: 4, levels: [0, 0.2] },
        ],
        seats: [
            { id: 'A', name: '甲席', response: [0, 0, 0, 0.5, 0, 0.25], end: 5 },
            { id: 'B', name: '乙席', response: [0, 0, 0, 0, -0.5, 0, -0.125], end: 6 },
        ],
        programs: [
            { id: 'three-pulse', name: '三样点节目（第 0、2 样点单位脉冲）', samples: [1, 0, 1] },
            { id: 'unit-pulse', name: '单位试脉冲（仅第 0 样点）', samples: [1] },
        ],
        defaultSeat: 'A',
        defaultProgram: 'three-pulse',
    };
}
