import { product, dualProduct } from '../domain/product.js';
import { createSession, replaceSource } from './session.js';
import { draw } from './screen.js';
import { bind } from './inputs.js';
import { commands } from './commands.js';
import { element } from './dom.js';

// 两种产品并存：single 为原单次校准（version 1），dual 为两次试声总线签档（version 2）。
const modes = {
    single: { label: '单次校准（原）', product },
    dual: { label: '双试声 · 总线签档', product: dualProduct },
};
const state = createSession(product);
state.mode = 'single';
const activeProduct = () => modes[state.mode].product;

function renderModeSwitch() {
    const host = document.querySelector('#mode-switch');
    host.replaceChildren(...Object.entries(modes).map(([key, mode]) => {
        const button = element('button', mode.label);
        button.type = 'button';
        button.setAttribute('aria-pressed', String(state.mode === key));
        button.onclick = () => switchMode(key);
        return button;
    }));
}

const render = () => {
    renderModeSwitch();
    draw(activeProduct(), state, value => {
        state.view = value;
        state.options = {};
        render();
    });
    commands(activeProduct(), state, render);
};

function loadSource(source) {
    replaceSource(activeProduct(), state, source);
    document.querySelector('#source-text').value = JSON.stringify(state.source, null, 2);
    render();
}

function switchMode(mode) {
    if (state.mode === mode)
        return;
    state.mode = mode;
    state.options = {};
    state.message = '';
    state.view = modes[mode].product.views[0].id;
    replaceSource(modes[mode].product, state, modes[mode].product.sample());
    document.querySelector('#source-text').value = JSON.stringify(state.source, null, 2);
    document.querySelector('#notice').textContent = state.message;
    render();
}

bind(loadSource, () => activeProduct().sample(), message => { document.querySelector('#notice').textContent = message; });
replaceSource(product, state, product.sample());
document.querySelector('#source-text').value = JSON.stringify(state.source, null, 2);
render();
