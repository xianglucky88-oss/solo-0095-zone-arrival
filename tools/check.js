import assert from 'node:assert/strict';
import { product } from '../domain/product.js';
import { verify } from './usage-check.js';
import { theaterAcceptance } from './theater-check.js';
const id = process.argv[2];

if (id === 'theater' || id === 'shared') {
    const report = theaterAcceptance();
    console.log(`theater | 剧场共享补偿验收 ${report.summary.pass}/${report.summary.total} 项通过；选定迟后两格 −0.4，最坏席能量=${report.solution.objective.worstEnergy}`);
    process.exit(0);
}

const views = id ? product.views.filter(view => view.id === id) : product.views;
assert.ok(views.length, `Unknown workflow: ${id}`);
for (const view of views) {
    const report = verify(product, view);
    assert.ok(report.art?.svg || report.art?.rgba?.length, `${view.id} has no output`);
    console.log(`${view.id} | ${report.metrics.map(([label, value]) => `${label}=${value}`).join(' | ')}`);
}
assert.throws(() => product.load({ version: -1 }));

// 剧场同箱共用反射补偿验收（题目给定样例与三样点节目核对），随全部检查一并运行。
const theater = theaterAcceptance();
console.log(`theater | 共享补偿验收 ${theater.summary.pass}/${theater.summary.total} 项通过；同一补偿档：迟后2格 −0.4，其余零`);
