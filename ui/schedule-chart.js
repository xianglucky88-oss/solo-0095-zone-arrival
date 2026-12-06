import { svg, line, text, polyline } from '../domain/svg.js';

const PALETTE = ['#176d63', '#874930', '#4c4f99', '#95672b', '#7a3b69', '#2f6f8f', '#5b6b2f', '#8a4b20'];

function xAt(sample, axisLength, left, plotWidth) {
    if (axisLength <= 1)
        return left;
    return left + (sample / (axisLength - 1)) * plotWidth;
}

function formatNumber(value) {
    return Number(value.toFixed(4)).toString();
}

export function scheduleProofChart({ normalized, result, waves }) {
    const selected = result.selected;
    const assignmentById = new Map(selected.assignment.map(row => [row.id, row]));
    const arrivalById = new Map(selected.arrivals.map(row => [row.announcementId, row.arrival]));

    const traces = [
        ...waves.seats.map((seat, index) => ({
            id: `seat:${seat.id}`,
            label: `席 · ${seat.id}`,
            values: seat.samples,
            limit: seat.limit,
            peak: seat.peak,
            color: PALETTE[index % PALETTE.length],
            kind: 'seat',
            seatId: seat.id,
        })),
        ...waves.boxes.map((box, index) => ({
            id: `box:${box.id}`,
            label: `箱 · ${box.id} 实际送播`,
            values: box.samples,
            limit: box.limit,
            peak: box.peak,
            color: PALETTE[(index + 3) % PALETTE.length],
            kind: 'box',
            boxId: box.id,
        })),
    ];

    const windowEnds = [];
    for (const announcement of normalized.announcements) {
        const assignment = assignmentById.get(announcement.id);
        const arrival = arrivalById.get(announcement.id);
        if (!assignment || !arrival || arrival.status !== 'detected')
            continue;
        const start = assignment.start + arrival.index + announcement.guardOffset;
        windowEnds.push(start + announcement.guardLength);
    }
    const axisLength = Math.max(2, ...traces.map(trace => trace.values.length), ...windowEnds);

    const width = 1160;
    const left = 142;
    const right = 28;
    const plotWidth = width - left - right;
    const laneHeight = 86;
    const top = 20;
    const height = top + traces.length * laneHeight + 34;
    const maxAmplitude = 27;

    const body = traces.map((trace, laneIndex) => {
        const cy = top + laneIndex * laneHeight + 38;
        const scale = maxAmplitude / Math.max(trace.limit || 1, trace.peak || 0, 1e-9);
        const x = sample => xAt(sample, axisLength, left, plotWidth);
        const y = value => cy - value * scale;
        let drawing = '';

        drawing += `<rect x="${left}" y="${cy - 31}" width="${plotWidth}" height="62" fill="${laneIndex % 2 ? '#f7f3e9' : '#fffdf6'}" stroke="#d8d1c2"/>`;
        drawing += line(left, cy, left + plotWidth, cy, '#9aa39c', 1);

        const limitY = trace.limit * scale;
        drawing += `<line x1="${left}" y1="${cy - limitY}" x2="${left + plotWidth}" y2="${cy - limitY}" stroke="#c65d45" stroke-width="1" stroke-dasharray="5 4"/>`;
        drawing += `<line x1="${left}" y1="${cy + limitY}" x2="${left + plotWidth}" y2="${cy + limitY}" stroke="#c65d45" stroke-width="1" stroke-dasharray="5 4"/>`;

        if (trace.kind === 'seat') {
            for (const announcement of normalized.announcements) {
                if (announcement.seat !== trace.seatId)
                    continue;
                const assignment = assignmentById.get(announcement.id);
                const arrival = arrivalById.get(announcement.id);
                if (!assignment || !arrival || arrival.status !== 'detected')
                    continue;
                const w0 = assignment.start + arrival.index + announcement.guardOffset;
                const w1 = w0 + announcement.guardLength;
                const rx = x(w0);
                const rw = Math.max(2, x(w1) - rx);
                drawing += `<rect x="${rx.toFixed(2)}" y="${cy - 29}" width="${rw.toFixed(2)}" height="58" fill="rgba(23,109,99,0.14)" stroke="#176d63" stroke-width="1.2"/>`;
                drawing += text(rx + 3, cy - 34, `保护 ${announcement.label}`, '#176d63');
            }
        }

        const stride = Math.max(1, Math.ceil(trace.values.length / 1400));
        const points = trace.values.flatMap((value, index) =>
            index % stride === 0 || index === trace.values.length - 1
                ? [[x(index).toFixed(2), y(value).toFixed(2)]]
                : []);
        drawing += polyline(points, trace.color, 1.8);

        for (const sample of trace.peakSamples ?? []) {
            if (sample < trace.values.length)
                drawing += `<circle cx="${x(sample).toFixed(2)}" cy="${y(trace.values[sample]).toFixed(2)}" r="3.2" fill="${trace.color}"/>`;
        }

        drawing += text(12, cy - 10, trace.label, '#222822');
        drawing += text(12, cy + 10, `峰值 ${formatNumber(trace.peak)}｜上限 ${formatNumber(trace.limit)}`, '#47554f');
        return drawing;
    }).join('');

    const axisY = height - 10;
    const axisTicks = [0, Math.floor((axisLength - 1) / 2), axisLength - 1];
    const axis = axisTicks.map(sample => text(xAt(sample, axisLength, left, plotWidth) - 12, axisY, `样点 ${sample}`, '#47554f')).join('');
    return svg(width, height, body + axis, '同一零帧的箱送播与各席合成波形；绿色区间为保护窗，红色虚线为幅值上限');
}
