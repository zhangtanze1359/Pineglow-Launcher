'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { liveLauncher } = require(path.resolve('ui/tests/helpers/live-launcher.cjs'));

const delayMs = 10000;
const samples = 20;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const label = process.argv[2];

async function observe(slow, sample) {
  let active = false;
  const h = liveLauncher({ async respond(endpoint) {
    if (active && endpoint === slow) await sleep(delayMs);
    if (endpoint === '/api/versions') return { local: [] };
    if (endpoint === '/api/versions/remote') return {
      versions: [{ id: '1.21.1', type: 'release', installed: false }],
    };
    if (endpoint === '/api/downloads') return {
      tasks: [{ id: 'qa', status: 'downloading', name: 'QA task' }],
    };
  } });
  await h.go('home');
  active = true;
  const view = h.get('view-downloads');
  const seen = {};
  const begin = performance.now();
  const open = h.go('downloads');
  while (Object.keys(seen).length < 3) {
    const elapsed = performance.now() - begin;
    assert(elapsed < 15000, 'Download view or panels did not appear');
    if (!view.hidden) {
      if (view.querySelector('.dl-layout')) seen.shell ??= elapsed;
      if (view.querySelector('.dl-task')) seen.tasks ??= elapsed;
      if (view.querySelector('[data-dlver="1.21.1"]')) seen.versions ??= elapsed;
    }
    if (Object.keys(seen).length < 3) await sleep(5);
  }
  await open;
  console.log(JSON.stringify({ label, slow, sample, ...seen }));
  return seen;
}

(async () => {
  for (const slow of ['/api/versions/remote', '/api/downloads']) {
    const all = [];
    for (let i = 0; i < samples; i += 5) {
      all.push(...await Promise.all(Array.from({ length: 5 }, (_, j) => observe(slow, i + j + 1))));
    }
    const stats = {};
    for (const key of ['shell', 'tasks', 'versions']) {
      const numbers = all.map(row => row[key]).sort((a, b) => a - b);
      stats[key] = { p50: +numbers[9].toFixed(2), p95: +numbers[18].toFixed(2) };
    }
    const fast = slow === '/api/downloads' ? 'versions' : 'tasks';
    if (label === 'candidate') assert(all.every(row => row.shell < 500 && row[fast] < 500));
    console.log(JSON.stringify({ kind: 'summary', label, slow, delayMs, samples, parallel: 5, stats }));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
