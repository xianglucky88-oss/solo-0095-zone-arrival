import { svg, polyline, line, text } from './svg.js';
export function plot(traces, label) {
    const width = 680, lane = 86, palette = ['#176d63', '#874930', '#4c4f99', '#95672b'];
    const h = Math.max(1, traces.length) * lane + 12;
    const drawing = traces.map(({ label, values, marks = [] }, i) => {
        const y = i * lane + 53, mark = (index) => 10 + index / (Math.max(1, values.length - 1)) * (width - 20);
        const stride = Math.max(1, Math.ceil(values.length / 1000));
        const sampled = values.flatMap((v, j) => j % stride === 0 || j === values.length - 1 ? [[mark(j), y - v * 30]] : []);
        return text(12, y - 34, label) + line(10, y, width - 10, y, '#aaa') + polyline(sampled, palette[i % palette.length], 1.45) + marks.map(x => line(mark(x), y - 32, mark(x), y + 30, '#c65d45', 1.5)).join('');
    }).join('');
    return { svg: svg(width, h, drawing, label) };
}
