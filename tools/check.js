import assert from 'node:assert/strict';
import { product, dualProduct } from '../domain/product.js';
import { verify } from './usage-check.js';
import { runDualAcceptance } from './dual-check.js';
const id = process.argv[2];
const dualIds = new Set(['dual', 'bus', 'dual-bus', 'twotake']);
if (id && dualIds.has(id)) {
    runDualAcceptance();
    process.exit(0);
}
const views = id ? product.views.filter(view => view.id === id) : product.views;
assert.ok(views.length, `Unknown workflow: ${id}`);
for (const view of views) {
    const report = verify(product, view);
    assert.ok(report.art?.svg || report.art?.rgba?.length, `${view.id} has no output`);
    console.log(`${view.id} | ${report.metrics.map(([label, value]) => `${label}=${value}`).join(' | ')}`);
}
if (!id) {
    // 双试声总线签档验收随全量检查一并运行；原单次校准十个工作流保持不变。
    runDualAcceptance();
}
assert.throws(() => product.load({ version: -1 }));
// 确保双产品视图也能逐项生成（其完整断言在 dual-check 中）。
assert.equal(dualProduct.views.length, 6);
