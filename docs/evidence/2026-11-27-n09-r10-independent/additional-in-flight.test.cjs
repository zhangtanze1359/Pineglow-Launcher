'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const vm = require('node:vm');

const helperPath = path.join(process.cwd(), 'ui/tests/helpers/live-launcher.cjs');
const originalHelper = fs.readFileSync(helperPath, 'utf8');
const helperWithStartup = originalHelper
	.replace('ctx.document = document;', `ctx.document = document;
		let start;
		const defaultListener = document.addEventListener.bind(document);
		document.addEventListener = (type, listener, ...args) => {
			if (type === 'DOMContentLoaded') start = listener;
			else defaultListener(type, listener, ...args);
		};`)
	.replace('return { ctx, document, T:', 'return { start, ctx, document, T:');
assert.notEqual(helperWithStartup, originalHelper);
const helperModule = { exports: {} };
vm.compileFunction(helperWithStartup, ['require', 'module', '__dirname'], { filename: helperPath })(
	createRequire(helperPath), helperModule, path.dirname(helperPath));
const { liveLauncher } = helperModule.exports;

function deferred() {
	let resolve;
	const promise = new Promise(done => { resolve = done; });
	return { promise, resolve };
}

function exit(eventId, instanceId, exitCode, durationMs = 40) {
	const quickExit = durationMs < 15_000;
	return { eventId, instanceId, exitCode, durationMs, quickExit, needsNotice: quickExit || exitCode !== 0 };
}

function status(runningCount, ...exits) {
	const last = exits.at(-1) ?? null;
	return { runningCount, exits, lastGameExit: last, lastEventId: last?.eventId ?? 0 };
}

async function fixture({ startupGate, launch, gameStatus }) {
	const h = liveLauncher({
		config: { minimizeOnLaunch: false, autoCloseOnExit: false },
		respond(path, init) {
			if (path === '/api/state' && startupGate) return startupGate.promise;
			if (path.endsWith('/launch') && init.method === 'POST') {
				return launch ? launch(path) : { ok: true, pid: 101, exitEventBase: 0 };
			}
		},
	});
	await h.flush();

	const queries = [];
	const fetchDefault = h.ctx.fetch;
	h.ctx.fetch = async (url, init) => {
		const request = new URL(url, 'http://localhost');
		if (request.pathname !== '/api/game-status') return fetchDefault(url, init);
		const since = request.searchParams.get('since');
		queries.push(since);
		const response = await gameStatus(queries.length, since);
		if (response === 503) return { ok: false, status: 503, json: async () => ({ error: 'forced retry' }) };
		return { ok: true, status: 200, json: async () => response };
	};

	const timers = new Map();
	const setDefault = h.ctx.setTimeout;
	const clearDefault = h.ctx.clearTimeout;
	h.ctx.setTimeout = (callback, delay) => {
		if (callback !== h.T.gameExitTick && delay !== 10_000) return setDefault(callback, delay);
		const key = Symbol('fixture timer');
		timers.set(key, { callback, delay });
		return key;
	};
	h.ctx.clearTimeout = key => {
		if (typeof key === 'symbol') timers.delete(key);
		else clearDefault(key);
	};
	const pending = () => [...timers.values()].filter(timer => timer.callback === h.T.gameExitTick);
	function runNextPoll() {
		const entry = [...timers.entries()].find(([, timer]) => timer.callback === h.T.gameExitTick);
		assert.ok(entry, 'production code must schedule the next poll');
		const [key, timer] = entry;
		timers.delete(key);
		return timer.callback();
	}
	function advanceNotices() {
		const ready = [...timers.entries()].filter(([, timer]) => timer.callback !== h.T.gameExitTick);
		for (const [key, timer] of ready) {
			if (!timers.delete(key)) continue;
			assert.equal(timer.delay, 10_000);
			timer.callback();
		}
	}

	const writes = [];
	const toast = h.get('toast');
	let currentText = toast.textContent;
	Object.defineProperty(toast, 'textContent', {
		configurable: true,
		get: () => currentText,
		set(text) {
			currentText = text;
			const code = /ExitCode (-?\d+)/.exec(text);
			if (code) writes.push(Number(code[1]));
		},
	});
	const launchGame = id => h.T.doLaunchInternal(id, 'Instance ' + id.toUpperCase());
	return { h, launchGame, queries, pending, runNextPoll, advanceNotices, writes };
}

for (const normal of [false, true]) {
	test(normal ? '2. Normal A exit stays silent and B still notifies' : '1. Staggered A/B quick exits each notify once', async () => {
		const a = normal ? exit(1, 'a', 0, 300_000) : exit(1, 'a', 11);
		const b = exit(2, 'b', 22, 3_000);
		const f = await fixture({ gameStatus: n => n === 1 ? status(1, a) : status(0, b) });
		await f.launchGame('a');
		await f.launchGame('b');
		assert.equal(f.pending().length, 1);
		assert.equal(f.pending()[0].delay, 2_000);
		await f.runNextPoll();
		assert.deepEqual(f.writes, normal ? [] : [11]);
		assert.equal(f.pending().length, 1);
		await f.runNextPoll();
		f.advanceNotices();
		f.advanceNotices();
		assert.deepEqual(f.writes, normal ? [22] : [11, 22]);
		assert.deepEqual(f.queries, ['0', '1']);
		assert.equal(f.pending().length, 0);
	});
}

test('3. Two exits in one response notify in order, once each, using the notice timer', async () => {
	const f = await fixture({ gameStatus: () => status(0, exit(1, 'a', 11), exit(2, 'b', 22)) });
	await f.launchGame('a');
	await f.launchGame('b');
	await f.runNextPoll();
	assert.deepEqual(f.writes, [11]);
	assert.ok(f.h.get('toast').classList.contains('show'));
	f.advanceNotices();
	assert.deepEqual(f.writes, [11, 22]);
	f.advanceNotices();
	assert.deepEqual(f.writes, [11, 22]);
	assert.equal(f.h.get('toast').classList.contains('show'), false);
	assert.equal(f.pending().length, 0);
});

test('4. Restarting one instance does not replay its handled exit', async () => {
	const a = exit(1, 'a', 11);
	const f = await fixture({
		launch: () => ({ ok: true, pid: 101, exitEventBase: a.eventId }),
		gameStatus: n => n === 1 ? status(0, a, exit(2, 'a', 12)) : status(0, exit(2, 'a', 12), exit(3, 'a', 13)),
	});
	await f.launchGame('a');
	await f.runNextPoll();
	f.advanceNotices();
	await f.launchGame('a');
	await f.runNextPoll();
	f.advanceNotices();
	assert.deepEqual(f.queries, ['1', '2']);
	assert.deepEqual(f.writes, [12, 13]);
	assert.equal(f.pending().length, 0);
});

test('5. A stale idle response must not cancel the watch started by a later successful launch', async () => {
	const deliverOld = deferred();
	const a = exit(1, 'a', 11);
	const b = exit(2, 'b', 22);
	let bExited = false;
	const f = await fixture({
		launch: path => path.includes('/b/') ? { ok: true, pid: 102, exitEventBase: 1 } : { ok: true, pid: 101, exitEventBase: 0 },
		gameStatus: async n => {
			if (n !== 1) return bExited ? status(0, b) : status(1);
			const oldSnapshot = status(0, a);
			await deliverOld.promise;
			return oldSnapshot;
		},
	});
	await f.launchGame('a');
	const oldPoll = f.runNextPoll();
	assert.deepEqual(f.queries, ['0']);
	await f.launchGame('b');
	assert.equal(f.pending().length, 1, 'B success schedules its first poll');
	deliverOld.resolve();
	await oldPoll;
	assert.deepEqual(f.writes, [11]);
	const pendingAfterOld = f.pending().length;
	bExited = true;
	if (pendingAfterOld > 0) await f.runNextPoll();
	f.advanceNotices();
	f.advanceNotices();
	console.log(JSON.stringify({ scenario: 'stale-idle', order: ['A launch success', 'idle snapshot captured after A exit and response held', 'B launch success', 'old idle response delivered', 'B exits'], pendingAfterOld, queries: f.queries, noticeCodes: f.writes }));
	assert.deepEqual({ pendingAfterOld, queries: f.queries, notices: f.writes },
		{ pendingAfterOld: 1, queries: ['0', '1'], notices: [11, 22] });
});

test('6. Failed status read retries from the same cursor and delivers the exit once', async () => {
	const f = await fixture({ gameStatus: n => n === 1 ? 503 : status(0, exit(1, 'a', 11)) });
	await f.launchGame('a');
	await f.runNextPoll();
	assert.deepEqual(f.writes, []);
	assert.equal(f.pending().length, 1);
	await f.runNextPoll();
	f.advanceNotices();
	assert.deepEqual(f.queries, ['0', '0']);
	assert.deepEqual(f.writes, [11]);
	assert.equal(f.pending().length, 0);
});

test('7. Exit recorded before startup success arrives 400 ms later', async () => {
	let response = status(1);
	const f = await fixture({
		launch: async () => {
			await new Promise(resolve => setTimeout(resolve, 400));
			return { ok: true, pid: 101, exitEventBase: 5 };
		},
		gameStatus: () => response,
	});
	const started = Date.now();
	const launch = f.launchGame('a');
	await f.h.flush();
	response = status(0, exit(6, 'a', 11));
	assert.deepEqual(f.queries, []);
	await launch;
	await f.runNextPoll();
	assert.deepEqual(f.queries, ['5']);
	assert.deepEqual(f.writes, [11]);
	console.log('Delayed launch response observed in ' + (Date.now() - started) + ' ms');
});

test('8. Initialization overlaps first launch without swallowing that launch exit', async () => {
	const startupGate = deferred();
	const launchGate = deferred();
	const f = await fixture({
		startupGate,
		launch: () => launchGate.promise,
		gameStatus: () => status(0, exit(6, 'a', 11)),
	});
	const init = f.h.start();
	await f.h.flush();
	assert.ok(f.h.calls.some(call => call.path === '/api/state'));
	const launch = f.launchGame('a');
	await f.h.flush();
	assert.ok(f.h.calls.some(call => call.path.endsWith('/launch')));
	assert.deepEqual(f.queries, []);
	startupGate.resolve(structuredClone(f.h.raw));
	await init;
	assert.deepEqual(f.queries, []);
	launchGate.resolve({ ok: true, pid: 101, exitEventBase: 5 });
	await launch;
	await f.runNextPoll();
	assert.deepEqual(f.queries, ['5']);
	assert.deepEqual(f.writes, [11]);
});

test('9. Failed observation followed by another launch cannot reclassify the first exit as history', async () => {
	let launches = 0;
	const firstExit = exit(8, 'a', 11);
	const f = await fixture({
		launch: () => {
			launches++;
			return { ok: true, pid: 100 + launches, exitEventBase: launches === 1 ? 7 : 8 };
		},
		gameStatus: n => n === 1 ? 503 : status(1, firstExit),
	});
	assert.deepEqual(f.queries, []);
	await f.launchGame('a');
	await f.runNextPoll();
	await f.launchGame('b');
	await f.runNextPoll();
	assert.deepEqual(f.queries, ['7', '7']);
	assert.deepEqual(f.writes, [11]);
	assert.equal(f.pending().length, 1);
});


test('10. A stale HTTP failure leaves B polling timer in place', async () => {
	const failedOld = deferred();
	const f = await fixture({
		gameStatus: n => n === 1 ? failedOld.promise : status(0, exit(1, 'a', 11), exit(2, 'b', 22)),
	});
	await f.launchGame('a');
	const oldPoll = f.runNextPoll();
	await f.launchGame('b');
	const nextTimer = f.pending()[0];
	assert.ok(nextTimer);
	failedOld.resolve(503);
	await oldPoll;
	assert.equal(f.pending().length, 1);
	assert.equal(f.pending()[0], nextTimer, 'stale failure must not replace the new timer');
	await f.runNextPoll();
	f.advanceNotices();
	f.advanceNotices();
	assert.deepEqual(f.writes, [11, 22]);
	assert.deepEqual(f.queries, ['0', '0']);
	assert.equal(f.pending().length, 0);
});

test('11. Late idle status while the new query is in flight delivers A once without rescheduling', async () => {
	const oldStatus = deferred();
	const newStatus = deferred();
	const f = await fixture({ gameStatus: n => n === 1 ? oldStatus.promise : newStatus.promise });
	await f.launchGame('a');
	const oldPoll = f.runNextPoll();
	await f.launchGame('b');
	const newPoll = f.runNextPoll();
	assert.deepEqual(f.queries, ['0', '0']);
	assert.equal(f.pending().length, 0);
	const a = exit(1, 'a', 11);
	oldStatus.resolve(status(0, a));
	await oldPoll;
	assert.deepEqual(f.writes, [11]);
	assert.equal(f.pending().length, 0);
	newStatus.resolve(status(0, a, exit(2, 'b', 22)));
	await newPoll;
	f.advanceNotices();
	f.advanceNotices();
	assert.deepEqual(f.writes, [11, 22]);
	assert.equal(f.pending().length, 0);
});
