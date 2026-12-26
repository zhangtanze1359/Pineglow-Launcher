#!/usr/bin/env node
/*
 * run-real-machine-sweep.cjs —— 真机回归总跑：一次把非重载脚本按顺序跑完并汇总。
 *
 * 覆盖（每个都自己启动/清理进程，串行执行，避免端口与 WebView2 用户目录互锁）：
 *   ① api-smoke（HTTP 域断言）
 *   ② verify-ui-pages-live（七视图渲染）
 *   ③ verify-ui-restart-persist-live（重启持久化）
 *   ④ verify-ui-panels-live（恢复点/来源/清缓存逐项点击）
 *   ⑤ verify-launch-pipeline-live（启动流水线快照 + 重启回读）
 *   ⑥ verify-ms-device-live（微软设备码真实握手）
 *   ⑦ verify-update-signature-live（更新清单验签 fail-closed）
 * 重载脚本（verify-offline-launch-live / verify-download-resume-live 要下 700MB+）不在此列，单独按需跑。
 *
 * 用法：node scripts/run-real-machine-sweep.cjs --app <EXE> [--out dir] [--json report.json]
 * 退出码 0 = 全部通过；1 = 有回归。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

function parseArgs(argv) {
	const out = { app: null, out: null, json: null };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === '--app') out.app = argv[++i];
		else if (a === '--out') out.out = argv[++i];
		else if (a === '--json') out.json = argv[++i];
	}
	return out;
}

const STEPS = [
	{ script: 'scripts/api-smoke.cjs', name: 'HTTP 域断言' },
	{ script: 'scripts/verify-ui-pages-live.cjs', name: '七视图渲染' },
	{ script: 'scripts/verify-ui-restart-persist-live.cjs', name: '重启持久化' },
	{ script: 'scripts/verify-ui-panels-live.cjs', name: '面板逐项点击' },
	{ script: 'scripts/verify-launch-pipeline-live.cjs', name: '启动流水线快照' },
	{ script: 'scripts/verify-ms-device-live.cjs', name: '微软设备码' },
	{ script: 'scripts/verify-update-signature-live.cjs', name: '更新验签' }
];

function main() {
	const args = parseArgs(process.argv.slice(2));
	if (!args.app) { console.error('用法: node scripts/run-real-machine-sweep.cjs --app <EXE> [--out dir] [--json report.json]'); process.exit(2); }
	const exe = path.resolve(args.app);
	if (!fs.existsSync(exe)) { console.error('找不到发布产物: ' + exe); process.exit(2); }
	const outDir = path.resolve(args.out || path.join(process.cwd(), 'evidence', 'sweep'));
	fs.mkdirSync(outDir, { recursive: true });
	const results = [];

	for (const step of STEPS) {
		const name = path.basename(step.script).replace('.cjs', '');
		const stepOut = path.join(outDir, name);
		const jsonPath = path.join(stepOut, 'report.json');
		const extra = name === 'api-smoke' ? ['--json', jsonPath, '--out', stepOut] : ['--out', stepOut, '--json', jsonPath];
		const started = Date.now();
		const r = spawnSync(process.execPath, [path.join('scripts', path.basename(step.script)), '--app', exe, ...extra], { encoding: 'utf8', timeout: 20 * 60 * 1000 });
		const out = `${r.stdout || ''}${r.stderr || ''}`;
		const summaryLine = out.split('\n').filter((l) => /RESULT=|API-SMOKE RESULT=/.test(l)).pop() || '(no summary)';
		const failedLines = out.split('\n').filter((l) => /^\[FAIL\]|^  - /.test(l)).slice(0, 8);
		results.push({ step: step.name, script: step.script, exitCode: r.status, summary: summaryLine.trim(), failed: failedLines, reportPath: fs.existsSync(jsonPath) ? jsonPath : null, seconds: Math.round((Date.now() - started) / 1000) });
		console.log(`\n=== ${step.name} (${path.basename(step.script)}) ===`);
		console.log('  ' + summaryLine.trim());
		failedLines.forEach((l) => console.log('  ' + l.trim()));
	}

	const failed = results.filter((r) => r.exitCode !== 0);
	const report = { generatedAt: new Date().toISOString(), app: exe, outDir, results };
	fs.writeFileSync(path.join(outDir, 'sweep-report.json'), JSON.stringify(report, null, 2), 'utf8');
	console.log(`\nSWEEP RESULT=${failed.length ? 'FAIL' : 'PASS'} steps=${results.length - failed.length}/${results.length} failed=${failed.map((f) => f.step).join(', ')}`);
	process.exit(failed.length ? 1 : 0);
}

main();
