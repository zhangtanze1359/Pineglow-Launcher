'use strict';
const path = require('node:path');
const { performance } = require('node:perf_hooks');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const repeat = 20;
const delayMs = 70;
const cases = ['/api/versions/remote', '/api/downloads'];

async function observe(createFixture, slowPath) {
  let entered = false;
  const h = createFixture({
    async respond(endpoint) {
      if (entered && endpoint === slowPath) await sleep(delayMs);
      if (endpoint === '/api/versions') return { local: ['1.21.1'] };
      if (endpoint === '/api/versions/remote') return {
        versions: [{ id: '1.21.1', type: 'release', installed: false }],
      };
      if (endpoint === '/api/downloads') return {
        tasks: [{ id: 'sample', status: 'downloading', name: 'fixture task' }],
      };
    },
  });
  await h.go('home');
  entered = true;
  const view = h.get('view-downloads');
  const start = performance.now();
  const opening = h.go('downloads');
  const seen = {};
  while (Object.keys(seen).length < 3) {
    if (performance.now() - start > 2000) throw new Error('download DOM did not become ready');
    if (!view.hidden) {
      const elapsed = performance.now() - start;
      if (view.querySelector('.dl-layout')) seen.shell ??= elapsed;
      if (view.querySelector('.dl-task')) seen.tasks ??= elapsed;
      if (view.querySelector('[data-dlver="1.21.1"]')) seen.versions ??= elapsed;
    }
    if (Object.keys(seen).length < 3) await sleep(1);
  }
  await opening;
  return seen;
}

function percentile(samples, q) {
  const sorted = [...samples].sort((a, b) => a - b);
  return Number(sorted[Math.ceil(sorted.length * q) - 1].toFixed(2));
}

(async () => {
  for (const [label, root] of [['baseline', process.argv[2]], ['candidate', process.argv[3]]]) {
    const { liveLauncher } = require(path.resolve(root, 'ui/tests/helpers/live-launcher.cjs'));
    for (const slowPath of cases) {
      const observations = [];
      for (let i = 0; i < repeat; i++) {
        const ms = await observe(liveLauncher, slowPath);
        observations.push(ms);
        console.log(JSON.stringify({ kind: 'sample', label, slowPath, sample: i + 1, ms }));
      }
      const stats = Object.fromEntries(['shell', 'tasks', 'versions'].map(metric => {
        const values = observations.map(item => item[metric]);
        return [metric, { p50: percentile(values, 0.5), p95: percentile(values, 0.95) }];
      }));
      console.log(JSON.stringify({ kind: 'summary', label, slowPath, delayMs, repeat, stats }));
    }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });