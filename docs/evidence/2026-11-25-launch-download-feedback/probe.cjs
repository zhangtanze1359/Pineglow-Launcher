'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { liveLauncher } = require(path.resolve(process.argv[2], 'ui/tests/helpers/live-launcher.cjs'));
const tick = () => new Promise(resolve => setImmediate(resolve));
const hold = () => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  return { pending, release };
};
const report = (scenario, observation) => console.log(JSON.stringify({ scenario, ...observation }));

async function download(slowEndpoint, rejected) {
  const slow = hold();
  const fixture = liveLauncher({
    async respond(endpoint) {
      if (endpoint === '/api/versions') return { local: ['1.21.1'] };
      if (endpoint === slowEndpoint) await slow.pending;
      if (endpoint === '/api/versions/remote') {
        if (rejected) throw new Error('controlled version source timeout');
        return { versions: [{ id: '1.21.1', type: 'release' }] };
      }
      if (endpoint === '/api/downloads') return { tasks: [{ id: 'fixture-1', name: 'Fixture queue', status: 'downloading' }] };
    },
  });
  await fixture.go('home');
  const pending = fixture.go('downloads');
  await tick();
  const before = { homeHidden: fixture.get('view-home').hidden, downloadsHidden: fixture.get('view-downloads').hidden };
  assert.equal(before.homeHidden, true);
  assert.equal(before.downloadsHidden, true);
  slow.release();
  await pending;
  const after = { downloadsHidden: fixture.get('view-downloads').hidden, states: fixture.ctx.SG.downloads.getState() };
  assert.equal(after.downloadsHidden, false);
  assert.equal(after.states.versions.status, rejected ? 'error' : 'ready');
  assert.equal(after.states.tasks.status, 'ready');
  const html = fixture.get('view-downloads').innerHTML;
  assert.match(html, /Fixture queue/);
  assert.match(html, /1\.21\.1/);
  report('download', { slowEndpoint, rejected, before, after });
}

async function launch(rejected) {
  const precheck = hold();
  const preCheckPath = '/api/instances/b/prelaunch-check';
  const launchPath = '/api/instances/b/launch';
  const fixture = liveLauncher({
    async respond(endpoint) {
      if (endpoint === preCheckPath) {
        await precheck.pending;
        if (rejected) {
          return { ok: false, errors: ['controlled Java install failure'], warnings: [],
            issues: [{ severity: 'error', code: 'java.resolve-failed', action: 'select-java', message: 'controlled Java install failure' }] };
        }
        return { ok: true, errors: [], warnings: [] };
      }
      if (endpoint === launchPath) return { ok: true };
    },
  });
  await fixture.go('home');
  const play = fixture.document.getElementById('btnPlay');
  assert.ok(play);
  const pending = fixture.click(play);
  await tick();
  const count = endpoint => fixture.calls.filter(call => call.path === endpoint).length;
  const before = {
    precheck: count(preCheckPath), launch: count(launchPath), launchAnimation: play.classList.contains('is-launching'),
  };
  assert.deepEqual(before, { precheck: 1, launch: 0, launchAnimation: false });
  precheck.release();
  await pending;
  await tick();
  const modal = fixture.document.getElementById('modalHost');
  const after = {
    launch: count(launchPath),
    errorVisible: !modal.hidden && modal.innerHTML.includes('controlled Java install failure'),
    fixActionVisible: !modal.hidden && modal.innerHTML.includes('id="pcFix"'),
  };
  assert.equal(after.launch, rejected ? 0 : 1);
  assert.equal(after.errorVisible, rejected);
  assert.equal(after.fixActionVisible, false);
  report('launch', { rejected, before, after });
}

(async () => {
  await download('/api/versions/remote', false);
  await download('/api/versions/remote', true);
  await download('/api/downloads', false);
  await launch(true);
  await launch(false);
  console.log('observations=5, assertions_failed=0 (known behavior, no product fix)');
})().catch(error => { console.error(error); process.exitCode = 1; });