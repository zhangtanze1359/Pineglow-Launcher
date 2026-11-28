'use strict';
/* gen-api-inventory.cjs —— 以后端路由登记为唯一来源，生成机器可读的 API 契约清单。
 *
 * 为什么是这个方向：前端 api.js 与后端的对应关系以前靠人肉记忆，
 * `docs/api-reference.md` 已被标记为过期不可信。`LocalApiService.Routing.cs`
 * 里的 `r.Add(ApiRoute.Exact(...))` 是实际生效的路由表（另有表驱动测试守住），
 * 所以契约从它派生，而不是手写第二份真相。
 *
 * 用法：node scripts/gen-api-inventory.cjs [--check]
 *   默认写 docs/api-inventory.json；--check 只校验两者一致（给门槛用）。
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const ROUTING = path.join(ROOT, 'dev', 'PineglowLauncher', 'Pineglow.Launcher.Services', 'LocalApiService.Routing.cs');
const OUT = path.join(ROOT, 'docs', 'api-inventory.json');

function parse() {
	const src = fs.readFileSync(ROUTING, 'utf8');
	const re = /r\.Add\(ApiRoute\.(Exact|Range)\(\s*"([A-Z]+)"\s*,\s*(\d+|Any)\s*,\s*(?:"([^"]*)")?/g;
	const routes = [];
	let m;
	while ((m = re.exec(src)) !== null) {
		routes.push({ kind: m[1], method: m[2], segments: m[3], label: m[4] || '' });
	}
	if (!routes.length) throw new Error('no routes parsed from ' + ROUTING);
	return { generated: new Date().toISOString(), source: 'dev/PineglowLauncher/Pineglow.Launcher.Services/LocalApiService.Routing.cs', routes };
}

function main() {
	const inventory = parse();
	const json = JSON.stringify(inventory, null, 2) + '\n';
	if (process.argv.includes('--check')) {
		const current = fs.readFileSync(OUT, 'utf8');
		const a = JSON.parse(current);
		const b = inventory;
		const norm = r => r.method + ' ' + r.segments + ' ' + r.kind + ' ' + r.label;
		const sa = new Set(a.routes.map(norm));
		const sb = new Set(b.routes.map(norm));
		const missing = [...sb].filter(x => !sa.has(x));
		const extra = [...sa].filter(x => !sb.has(x));
		if (missing.length || extra.length) {
			console.error('api-inventory mismatch:\n missing: ' + JSON.stringify(missing) + '\n extra: ' + JSON.stringify(extra));
			process.exit(1);
		}
		console.log('api-inventory OK: ' + a.routes.length + ' routes');
		return;
	}
	fs.writeFileSync(OUT, json);
	console.log('wrote ' + OUT + ' (' + inventory.routes.length + ' routes)');
}

main();
