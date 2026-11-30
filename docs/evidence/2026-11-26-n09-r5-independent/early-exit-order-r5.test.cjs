'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');
const { liveLauncher } = require(path.resolve('ui/tests/helpers/live-launcher.cjs'));

function harness(hook) {
    let current = null;
    let reads = 0;
    const sequence = [];
    const h = liveLauncher({
        config: { minimizeOnLaunch: false, autoCloseOnExit: false },
        async respond(url) {
            if (url.includes('/prelaunch')) return { ok: true, warnings: [], errors: [] };
            if (url.endsWith('/launch')) {
                sequence.push('POST launch');
                current = { eventId: 11, instanceId: 'b', exitCode: 1, durationMs: 34, quickExit: true, needsNotice: true };
                sequence.push('JVM exits before launch response');
                return { ok: true, pid: 321 };
            }
            if (url === '/api/game-status') {
                const number = ++reads;
                sequence.push('GET game-status #' + number);
                if (hook) await hook(number);
                sequence.push('status #' + number + ' reads event ' + (current?.eventId ?? 'none'));
                return { lastGameExit: current };
            }
        }
    });
    h.T.setState({ config: h.raw.config });
    const toast = h.get('toast');
    let message = toast.textContent;
    const notices = [];
    Object.defineProperty(toast, 'textContent', {
        get: () => message,
        set(value) {
            message = value;
            if (/ExitCode 1|退出码\s*1/.test(value)) notices.push(value);
        },
    });
    return { h, sequence, notices };
}

test('r4 regression: fast exit before successful launch response is shown exactly once', async () => {
    const { h, sequence, notices } = harness();
    try {
        await h.T.doLaunch('b', 'QA 1.21.1');
        await delay(4350);
        console.log(JSON.stringify({ sequence, notices, baseline: h.T.getExitWatchBaseline() }));
        assert.equal(notices.length, 1);
        assert.equal(h.get('toast').classList.contains('show'), true);
        assert.ok(sequence.indexOf('status #1 reads event none') < sequence.indexOf('POST launch'));
    } finally { h.T.stopGameExitWatch(); }
});

test('init read still pending during first launch must never adopt the new exit as history', async () => {
    let resume;
    const waiting = new Promise(resolve => { resume = resolve; });
    const { h, sequence, notices } = harness(number => number === 1 ? waiting : undefined);
    try {
        const initialRead = h.T.adoptGameExitBaseline();
        const launch = h.T.doLaunch('b', 'QA 1.21.1');
        // A single shared in-flight read also passes: it waits, then the launch proceeds.
        // On two concurrent reads, the second has already sent POST when the first is released.
        await delay(150);
        resume();
        await Promise.all([initialRead, launch]);
        await delay(4350);
        console.log(JSON.stringify({ sequence, notices, baseline: h.T.getExitWatchBaseline() }));
        assert.equal(notices.length, 1, 'A pending init read must not silently adopt the current exit');
    } finally {
        resume();
        h.T.stopGameExitWatch();
    }
});
