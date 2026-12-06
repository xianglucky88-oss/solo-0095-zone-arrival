function writeAscii(view, offset, text) {
    for (let i = 0; i < text.length; i += 1)
        view.setUint8(offset + i, text.charCodeAt(i));
}

function pcm16(value) {
    const clamped = Math.max(-1, Math.min(1, value));
    return Math.round(clamped * 32767);
}

/**
 * Encode aligned, same-zero-frame PCM16 WAV channels.
 * No normalization or gain is applied: the caller's signed issuance amplitudes
 * and complete tails are preserved (16-bit quantization only).
 */
export function wavPcm16(channels, sampleRate) {
    requireChannels(channels);
    const count = channels.length;
    const length = Math.max(...channels.map(channel => channel.length));
    const normalized = channels.map(channel => {
        if (channel.length === length)
            return channel;
        const padded = new Array(length).fill(0);
        for (let i = 0; i < channel.length; i += 1)
            padded[i] = channel[i];
        return padded;
    });

    const dataBytes = length * count * 2;
    const buffer = new ArrayBuffer(44 + dataBytes);
    const view = new DataView(buffer);
    writeAscii(view, 0, 'RIFF');
    view.setUint32(4, 36 + dataBytes, true);
    writeAscii(view, 8, 'WAVE');
    writeAscii(view, 12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, count, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * count * 2, true);
    view.setUint16(32, count * 2, true);
    view.setUint16(34, 16, true);
    writeAscii(view, 36, 'data');
    view.setUint32(40, dataBytes, true);

    let offset = 44;
    for (let sample = 0; sample < length; sample += 1) {
        for (let channel = 0; channel < count; channel += 1) {
            view.setInt16(offset, pcm16(normalized[channel][sample] ?? 0), true);
            offset += 2;
        }
    }
    return buffer;
}

function requireChannels(channels) {
    if (!Array.isArray(channels) || channels.length < 1 || channels.length > 8)
        throw new Error('WAV 至少需要一个声道，至多八个声道。');
    if (!channels.every(channel => Array.isArray(channel) && channel.length > 0))
        throw new Error('WAV 声道须为非空样点数组。');
}

export function wavMono(samples, sampleRate) {
    return wavPcm16([samples], sampleRate);
}

export function wavAlignedPair(left, right, sampleRate) {
    return wavPcm16([left, right], sampleRate);
}

export function wavArtifact(name, body, label) {
    return { name, body, type: 'audio/wav', label };
}
