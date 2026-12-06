import { element } from './dom.js';
function renderTable(columns, rows) {
    const table = element('table');
    const header = table.createTHead().insertRow();
    for (const label of columns) {
        const heading = element('th', label);
        heading.scope = 'col';
        header.append(heading);
    }
    const body = table.createTBody();
    for (const row of rows) {
        const entry = body.insertRow();
        for (const cell of row)
            entry.append(element('td', cell ?? '—'));
    }
    return table;
}
export function records(columns, rows, extraTables = []) {
    const host = document.querySelector('#records');
    const tables = [renderTable(columns ?? [], rows ?? []), ...extraTables.map(t => renderTable(t.columns, t.rows))];
    host.hidden = (columns?.length ?? 0) === 0 && extraTables.length === 0;
    host.replaceChildren(...tables);
}
