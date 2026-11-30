'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');
const { liveLauncher } = require(path.resolve('ui/tests/helpers/live-launcher.cjs'));

test('The next launch must not mark an unreported fast exit as history after the shared read failed', async () => {
    let release;
    const firstRead = new Promise(resolve => { release = resolve; });
    let statusReads = 0;
    let launches = 0;
    let exit = null;
    const timeline = [];
    const h = liveLauncher({
        config: { minimizeOnLaunch: false, autoCloseOnExit: false },
        async respond(url) {
            if (url.includes('/prelaunch')) return { ok: true, warnings: [], errors: [] };
            if (url.endsWith('/launch')) {
                launches++;
                timeline.push('launch #' + launches);
                if (launches === 1) {
                    exit = { eventId: 1, instanceId: 'b', exitCode: 1, durationMs: 24, quickExit: true, needsNotice: true };
                    timeline.push('event 1 recorded before success');
                    return { ok: true, pid: 123 };
                }
                return { ok: false, message: 'Second request failed before spawning a process' };
            }
            if (url === '/api/game-status') {
                statusReads++;
                if (statusReads === 1) {
                    timeline.push('shared history read pending');
                    await firstRead;
                    timeline.push('shared history read fails');
                    throw new Error('One transient I/O error while retrieving game status');
                }
                timeline.push('status #' + statusReads + ' sees ' + (exit?.eventId ?? 'none'));
                return { lastGameExit: exit };
            }
        },
    });
    h.T.setState({ config: h.raw.config });
    const toast = h.get('toast');
    let text = toast.textContent;
    const notices = [];
    Object.defineProperty(toast, 'textContent', {
        get: () => text,
        set(value) {
            text = value;
            if (/ExitCode 1|退出码\s*1/.test(value)) notices.push(value);
        },
    });
    try {
        const init = h.T.adoptGameExitBaseline();
        const play = h.T.doLaunch('b', 'QA launch 1');
        await h.flush();
        assert.equal(launches, 0, 'Play should share the pending initial request');
        release();
        await Promise.all([init, play]);
        assert.equal(launches, 1);
        await h.T.doLaunch('b', 'QA launch 2');
        assert.equal(launches, 2);
        await delay(4300);
        console.log(JSON.stringify({ timeline, statusReads, notices, baseline: h.T.getExitWatchBaseline() }));
        assert.equal(notices.length, 1, 'The unreported first exit must still notify exactly once');
    } finally {
        release();
        h.T.stopGameExitWatch();
    }
});
