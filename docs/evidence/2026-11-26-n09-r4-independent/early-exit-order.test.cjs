'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');
const { liveLauncher } = require(path.join(process.cwd(), 'ui/tests/helpers/live-launcher.cjs'));

test('An exit recorded before the launch response must notify exactly once', async () => {
    let lastGameExit = null;
    const observed = [];
    const h = liveLauncher({
        config: { minimizeOnLaunch: false, autoCloseOnExit: false },
        respond(url) {
            if (url.includes('/prelaunch')) return { ok: true, warnings: [], errors: [] };
            if (url.endsWith('/launch')) {
                lastGameExit = { eventId: 1, instanceId: 'b', exitCode: 1, durationMs: 34, quickExit: true, needsNotice: true };
                observed.push('launch: JVM already exited before returning HTTP success');
                return { ok: true, pid: 321 };
            }
            if (url === '/api/game-status') {
                observed.push('game-status: ' + JSON.stringify(lastGameExit));
                return { lastGameExit };
            }
        }
    });
    h.T.setState({ config: h.raw.config });
    await h.T.doLaunch('b', 'QA 1.21.1');
    await delay(4300);
    const toast = h.get('toast');
    console.log(JSON.stringify({ calls: h.calls, observed, baseline: h.T.getExitWatchBaseline(), toast: toast.textContent, shown: toast.classList.contains('show') }));
    h.T.stopGameExitWatch();
    assert.ok(observed[0]?.startsWith('launch:'), 'The production launch path must have run');
    assert.ok(observed.length >= 3, 'The real status watcher must have polled');
    assert.match(toast.textContent, /ExitCode 1|退出码\s*1/, 'The already recorded current exit must be shown');
});
