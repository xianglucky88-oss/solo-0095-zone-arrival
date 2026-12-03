export function wav(before, after, rate) {
    const buffer = new ArrayBuffer(44 + before.length * 4), view = new DataView(buffer);
    const tag = (offset, label) => [...label].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
    tag(0, 'RIFF');
    view.setUint32(4, buffer.byteLength - 8, true);
    tag(8, 'WAVE');
    tag(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 2, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * 4, true);
    view.setUint16(32, 4, true);
    view.setUint16(34, 16, true);
    tag(36, 'data');
    view.setUint32(40, before.length * 4, true);
    const pcm = value => Math.round(Math.max(-1, Math.min(1, value)) * 32767);
    for (let i = 0; i < before.length; i++) {
        view.setInt16(44 + i * 4, pcm(before[i]), true);
        view.setInt16(46 + i * 4, pcm(after[i]), true);
    }
    return buffer;
}
