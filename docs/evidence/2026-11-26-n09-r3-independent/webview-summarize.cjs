const fs = require('node:fs');
const path = require('node:path');
const evidence = process.argv[2];
const columns = ['skeleton', 'tasks', 'versions'];
let incomplete = false;
const perGroup = [];
function quantile(rows, column, p) {
  const values = rows.map(row => row[column]).sort((a, b) => a - b);
  return Number(values[Math.ceil(p * values.length) - 1].toFixed(1));
}
for (const packageId of ['v108', 'r3']) {
  const events = fs.readFileSync(path.join(evidence, packageId + '-events.ndjson'), 'utf8').trim().split('\n').map(JSON.parse);
  const samples = events.filter(event => event.type === 'sample');
  const ids = samples.map(sample => sample.n);
  if (samples.length !== 20 || ids.some((n, i) => n !== i + 1) || !events.some(x => x.type === 'complete' && x.count === 20)) throw Error(packageId + ' incomplete');
  const valid = samples.filter(sample => sample.valid && columns.every(key => Number.isFinite(sample[key])));
  const expectedEndpoints = valid.every(row => ['/api/downloads', '/api/versions/remote'].every(endpoint =>
    events.filter(event => event.type === 'response' && event.n === row.n && event.pathname === endpoint).length === 1));
  incomplete ||= valid.length !== 20 || !expectedEndpoints;
  const start = events.find(event => event.type === 'begin').ts;
  const end = events.find(event => event.type === 'complete').ts;
  console.log(JSON.stringify({ packageId, total: samples.length, valid: valid.length, failed: samples.length - valid.length,
    skipped: 0, expectedEndpoints, start, end, elapsedSeconds: (Date.parse(end) - Date.parse(start)) / 1000,
    userAgent: samples[0].userAgent }));
  for (const scenario of ['all', 'fast', 'slow-versions', 'slow-tasks', 'offline-versions']) {
    const rows = valid.filter(row => scenario === 'all' || row.scenario === scenario);
    if (!rows.length) continue;
    perGroup.push({ packageId, scenario, n: rows.length, ...Object.fromEntries(columns.flatMap(column =>
      [[column + 'P50', quantile(rows, column, 0.50)], [column + 'P95', quantile(rows, column, 0.95)]])) });
  }
}
const keys = Object.keys(perGroup[0]);
fs.writeFileSync(path.join(evidence, 'webview-percentiles.csv'), [keys.join(','), ...perGroup.map(row => keys.map(k => row[k]).join(','))].join('\n') + '\n');
console.table(perGroup);
process.exitCode = incomplete ? 1 : 0;

