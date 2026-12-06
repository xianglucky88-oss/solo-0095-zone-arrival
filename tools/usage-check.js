import assert from 'node:assert/strict';
import { peak } from '../domain/signal.js';
export function verify(product, view) {
    const speaker = view.id.startsWith('speaker-');
    const input = speaker ? product.speakerSample() : product.sample();
    const r = product.load(input);
    if (speaker) {
        assert.equal(r.passed, true);
        assert.equal(r.signed, 0.75);
        const result = view.read(r);
        assert.ok(result.art?.svg || result.files?.length || result.rows?.length, `${view.id} has no output`);
        return result;
    }
    assert.deepEqual(r.measured.map(z => z.reading.coarse), [21, 52, 77]);
    assert.deepEqual(r.measured.map(z => z.reading.polarity), [1, -1, 1]);
    assert.equal(r.delay.rows.at(-1).status, 'outside-budget');
    assert.ok(Math.abs(r.delay.rows[0].delay - 45) < 1e-8);
    assert.ok(peak(r.mix.after) <= .98);
    const silent = product.load({ ...input, zones: [{ name: '静音', pcm: Array(166).fill(0) }] });
    assert.equal(silent.delay.rows[0].status, 'unmeasured');
    assert.equal(silent.mix.channels, 0);
    const all = product.load({ ...input, maxDelay: 80 });
    assert.ok(all.delay.rows.every(z => z.status === 'aligned'));
    const result = view.read(r);
    if (view.id === 'listening')
        assert.equal(new DataView(result.files[0].body).getUint16(22, true), 2);
    if (view.id === 'export')
        assert.equal(JSON.parse(result.files[0].body).zones.length, 3);
    return result;
}
