'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { liveLauncher } = require(resolve('ui/tests/helpers/live-launcher.cjs'));

const option = (h, id) => h.document.querySelector('[data-source="' + id + '"]');
const selected = (h) => h.T.getState().config.downloadSource;

test('failed BMCLAPI save is retryable and success agrees with a fresh API read', async () => {
  const h = liveLauncher({ config: { downloadSource: 'official', useMirror: false } });
  await h.go('settings');
  await h.click(h.get('btnSourceChange'));
  const mirror = option(h, 'bmclapi');
  h.failures.add('/api/sources/select');
  await h.click(mirror);
  assert.equal(mirror.disabled, false);
  assert.equal(h.get('modalHost').hidden, false);
  assert.equal(selected(h), 'official');
  assert.equal((await h.api.getSources()).selected, 'official');
  h.failures.clear();
  await h.click(mirror);
  assert.equal(selected(h), 'bmclapi');
  assert.equal((await h.api.getSources()).selected, 'bmclapi');
  assert.equal(h.get('btnSourceChange').textContent, h.ctx.SG.t('set.sourceCurrent', { name: 'BMCLAPI' }));
  assert.equal(h.get('toast').textContent, h.ctx.SG.t('set.sourceSwitched', { name: 'BMCLAPI' }));
  assert.equal(h.calls.filter(r => r.path === '/api/sources/select').length, 2);
});

for (const ok of [true, false]) {
  test('late save leaves another dialog and its contents alone, ok=' + ok, async () => {
    let finish;
    const h = liveLauncher({ config: { downloadSource: 'official', useMirror: false },
      respond: (p) => p === '/api/sources/select' ? new Promise(r => { finish = r; }) : undefined });
    await h.go('settings');
    await h.click(h.get('btnSourceChange'));
    const inFlight = h.click(option(h, 'bmclapi'));
    await h.flush();
    h.T.openModal('<div class="modal-title">Independent dialog</div>');
    const before = h.get('modalHost').innerHTML;
    const nav = h.T.getNavSeq();
    await h.click(h.get('btnSourceChange'));
    assert.equal(h.get('modalHost').innerHTML, before);
    finish({ ok, selected: 'bmclapi', useMirror: true });
    await inFlight;
    assert.equal(h.get('modalHost').innerHTML, before);
    assert.equal(h.get('modalHost').hidden, false);
    assert.equal(h.T.getNavSeq(), nav);
    assert.equal(selected(h), ok ? 'bmclapi' : 'official');
    assert.equal(h.calls.filter(r => r.path === '/api/sources/select').length, 1);
    await h.click(h.get('btnSourceChange'));
    assert.ok(option(h, 'bmclapi'));
  });
}
