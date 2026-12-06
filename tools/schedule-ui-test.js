import { test } from 'node:test';
import assert from 'node:assert/strict';

class FakeElement {
    constructor(tag = 'div') {
        this.tagName = String(tag).toUpperCase();
        this.children = [];
        this._text = '';
        this.value = '';
        this.className = '';
        this.id = '';
        this.src = '';
        this.type = '';
        this.scope = '';
        this.controls = false;
        this.files = null;
        this.onclick = null;
        this.onchange = null;
        this.innerHTML = '';
        this.style = {};
    }
    get textContent() { return this._text; }
    set textContent(value) {
        this._text = String(value ?? '');
        this.children = [];
    }
    append(...nodes) {
        for (const node of nodes) {
            if (node === undefined || node === null)
                continue;
            this.children.push(node);
            if (node instanceof FakeElement)
                node.parent = this;
        }
    }
    replaceChildren(...nodes) {
        this.children = [];
        this.append(...nodes);
    }
    createTHead() { return new FakeElement('thead'); }
    createTBody() { return new FakeElement('tbody'); }
    insertRow() {
        const row = new FakeElement('tr');
        this.children.push(row);
        return row;
    }
}

test('排播页面模块可渲染试单并切换反相场景', async () => {
    const hosts = new Map();
    const documentStub = {
        createElement: tag => new FakeElement(tag),
        querySelector(selector) {
            if (!hosts.has(selector))
                hosts.set(selector, new FakeElement(selector));
            return hosts.get(selector);
        },
    };
    const previousDocument = globalThis.document;
    const previousNode = globalThis.Node;
    globalThis.Node = FakeElement;
    globalThis.document = documentStub;

    try {
        await import('../ui/schedule-app.js');

        const proof = hosts.get('#proof');
        const audioList = hosts.get('#audio-list');
        const pairAudio = hosts.get('#pair-audio');
        assert.match(proof.innerHTML, /<svg[\s\S]*保护 乙公告/);
        assert.equal(audioList.children.length, 4);
        assert.equal(pairAudio.children.length, 1);

        hosts.get('#load-modified').onclick();
        assert.match(hosts.get('#notice')._text, /甲公告=0、乙公告=0/);
        assert.ok(hosts.get('#summary').children.some(node => node._text.includes('可签')));

        hosts.get('#load-baseline').onclick();
        assert.match(hosts.get('#notice')._text, /甲公告=0、乙公告=2/);

        hosts.get('#make-pair').onclick();
        assert.equal(pairAudio.children.length, 1);
    } finally {
        globalThis.document = previousDocument;
        globalThis.Node = previousNode;
    }
});
