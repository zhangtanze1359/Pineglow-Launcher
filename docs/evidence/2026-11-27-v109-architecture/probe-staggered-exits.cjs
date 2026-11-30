'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { liveLauncher } = require(path.resolve(process.cwd(), 'ui/tests/helpers/live-launcher.cjs'));

async function main() {
	const exits = [];
	const scheduledPolls = new Map();
	let polls = 0;
	const launcher = await liveLauncher({
		config: { autoCloseOnExit: false, minimizeOnLaunch: false },
		respond(pathname) {
			if (pathname === '/api/game-status') {
				polls++;
				return { exits: exits.slice(), lastGameExit: exits.at(-1) || null, lastEventId: exits.length };
			}
			if (pathname === '/api/instances/a/launch') return { ok: true, pid: 101, exitEventBase: 0 };
			if (pathname === '/api/instances/b/launch') return { ok: true, pid: 102, exitEventBase: 0 };
		},
	});
	await launcher.flush();
	const realSetTimeout = launcher.ctx.setTimeout;
	const realClearTimeout = launcher.ctx.clearTimeout;
	launcher.ctx.setTimeout = (callback, delay) => {
		if (callback !== launcher.T.gameExitTick) return realSetTimeout(callback, delay);
		const timer = Symbol('poll');
		scheduledPolls.set(timer, callback);
		return timer;
	};
	launcher.ctx.clearTimeout = timer => {
		if (typeof timer === 'symbol') scheduledPolls.delete(timer);
		else realClearTimeout(timer);
	};
	async function runScheduledPoll() {
		const next = scheduledPolls.entries().next().value;
		if (!next) return;
		const [timer, callback] = next;
		scheduledPolls.delete(timer);
		await callback();
	}
	function quickExit(eventId, instanceId, exitCode) {
		exits.push({ eventId, instanceId, exitCode, durationMs: eventId === 1 ? 100 : 3000, quickExit: true, needsNotice: true });
	}
	launcher.T.setState({ config: {}, instances: [], accounts: [], java: [] });
	await launcher.T.doLaunchInternal('a', 'Instance A');
	await launcher.T.doLaunchInternal('b', 'Instance B');
	const launches = launcher.calls.filter(call => call.path.endsWith('/launch') && call.method === 'POST');
	assert.deepEqual(launches.map(call => call.path), ['/api/instances/a/launch', '/api/instances/b/launch']);
	assert.equal(scheduledPolls.size, 1, 'Both launch responses must arrive before either exit');
	quickExit(1, 'a', 11);
	await runScheduledPoll();
	const toast = launcher.get('toast');
	assert.match(toast.textContent, /ExitCode 11/);
	console.log(`A退出后: polls=${polls} pendingPolls=${scheduledPolls.size} cursor=${launcher.T.getExitWatchBaseline()}`);
	quickExit(2, 'b', 22);
	await runScheduledPoll();
	launcher.T.finishExitNotice();
	console.log(`B退出后: polls=${polls} cursor=${launcher.T.getExitWatchBaseline()} toast=${toast.textContent}`);
	assert.match(toast.textContent, /ExitCode 22/, 'B must be notified without a third launch');
	launcher.T.stopGameExitWatch();
}

main().catch(error => {
	console.error(error);
	process.exitCode = 1;
});
