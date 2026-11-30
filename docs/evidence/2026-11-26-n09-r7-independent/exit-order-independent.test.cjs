'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { liveLauncher } = require(path.resolve('ui/tests/helpers/live-launcher.cjs'));

function fixture({ failFirstRead = false, failSecondLaunch = false, exitSecondLaunch = false, waitBeforeResponse } = {}) {
    const history = [];
    const notices = [];
    const timeline = [];
    let launches = 0;
    let reads = 0;
    let latest = null;
    const register = (eventId, exitCode) => {
        latest = { eventId, instanceId: 'b', exitCode, durationMs: 28, quickExit: true, needsNotice: true };
        history.push(eventId);
        timeline.push('JVM exits: event ' + eventId + ', code ' + exitCode);
    };
    const h = liveLauncher({
        config: { minimizeOnLaunch: false, autoCloseOnExit: false },
        async respond(url) {
            if (url.includes('/prelaunch')) return { ok: true, warnings: [], errors: [] };
            if (url.endsWith('/launch')) {
                const launch = ++launches;
                const exitEventBase = latest?.eventId ?? 0;
                timeline.push('POST launch ' + launch + ' with event base ' + exitEventBase);
                if (launch === 2 && failSecondLaunch) return { ok: false, message: 'First observation still outstanding; second launch rejected' };
                if (launch === 1 || exitSecondLaunch) register(launch, launch === 1 ? 1 : 7);
                if (waitBeforeResponse) await waitBeforeResponse;
                timeline.push('success response ' + launch);
                return { ok: true, pid: 300 + launch, exitEventBase };
            }
            if (url === '/api/game-status') {
                reads++;
                timeline.push('GET status #' + reads + ' sees event ' + (latest?.eventId ?? 'none'));
                if (failFirstRead && reads === 1) throw new Error('Transient game status failure');
                return { lastGameExit: latest };
            }
        },
    });
    h.T.setState({ config: h.raw.config });
    const toast = h.get('toast');
    let text = toast.textContent;
    Object.defineProperty(toast, 'textContent', {
        get: () => text,
        set(value) {
            text = value;
            const code = /ExitCode\s+(\d+)/.exec(value);
            if (code) notices.push(Number(code[1]));
        },
    });
    return { h, history, notices, timeline, play: () => h.T.doLaunch('b', '1.21.1 QA') };
}

test('Delayed launch response: current fast exit is shown exactly once', async () => {
    let release;
    const waitBeforeResponse = new Promise(done => { release = done; });
    const f = fixture({ waitBeforeResponse });
    try {
        const play = f.play();
        await f.h.flush();
        assert.deepEqual(f.history, [1]);
        assert.equal(f.h.calls.filter(x => x.path === '/api/game-status').length, 0);
        release();
        await play;
        assert.equal(await f.h.T.gameExitTick(), 'notified');
        assert.equal(await f.h.T.gameExitTick(), 'none');
        assert.deepEqual(f.notices, [1]);
        console.log(JSON.stringify({ timeline: f.timeline, notices: f.notices }));
    } finally { release(); f.h.T.stopGameExitWatch(); }
});

test('Production play does not read history before the first launch', async () => {
    const f = fixture();
    try {
        await f.play();
        assert.ok(f.timeline[0]?.startsWith('POST launch 1'));
        assert.equal(f.h.calls.filter(x => x.path === '/api/game-status').length, 0);
        await f.h.T.gameExitTick();
        await f.h.T.gameExitTick();
        assert.deepEqual(f.notices, [1]);
        console.log(JSON.stringify({ timeline: f.timeline, notices: f.notices }));
    } finally { f.h.T.stopGameExitWatch(); }
});

test('Failed first observation and another click cannot adopt an unreported exit as history', async () => {
    const f = fixture({ failFirstRead: true, failSecondLaunch: true });
    try {
        await f.play();
        assert.equal(await f.h.T.gameExitTick(), 'none');
        await f.play();
        assert.equal(f.h.T.getExitWatchBaseline(), 0);
        assert.equal(await f.h.T.gameExitTick(), 'notified');
        assert.equal(await f.h.T.gameExitTick(), 'none');
        assert.deepEqual(f.notices, [1]);
        console.log(JSON.stringify({ timeline: f.timeline, notices: f.notices }));
    } finally { f.h.T.stopGameExitWatch(); }
});

test('Two quick exits before the next observation each require one notice', async () => {
    const f = fixture({ failFirstRead: true, exitSecondLaunch: true });
    try {
        await f.play();
        assert.equal(await f.h.T.gameExitTick(), 'none');
        await f.play();
        assert.equal(f.h.T.getExitWatchBaseline(), 0, 'Later launch did not raise base');
        await f.h.T.gameExitTick();
        await f.h.T.gameExitTick();
        console.log(JSON.stringify({ timeline: f.timeline, events: f.history, notices: f.notices }));
        assert.deepEqual(f.notices.slice().sort((a, b) => a - b), [1, 7]);
    } finally { f.h.T.stopGameExitWatch(); }
});
