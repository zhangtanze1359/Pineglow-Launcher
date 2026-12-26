'use strict';
/*
 * v2-content-covers.test.cjs —— 素材层第一轮：真实封面/封面位契约
 * ---------------------------------------------------------------------------
 * 锁定以下可判定规则（防止后续回归）：
 *   1. 封面端点只接受本机受保护端点 `/api/content/icon?…`；上游 URL、相对路径、
 *      其它本地路由、含 `<` `>` `"` 或空白的值一律判空（远端地址不进 DOM）。
 *   2. `contentDetail` 必须把端点带进详情模型（coverUrl），且丢掉上游 iconUrl。
 *   3. 行封面/详情封面/实例封面位三种槽位都在渲染代码里出现，尺寸与 slot 值固定。
 *   4. 懒加载钩子幂等（data-cover-bound）、`loading="lazy"` + `decoding="async"`、
 *      失败一律 `img.remove()` 退回首字占位（不留破图）。
 *   5. 钩子在三条渲染路径上都被调用：主画布 renderStage、侧栏实例列表、详情原地更新。
 *   6. 封面几何走内联样式（V2-12 契约下 CSS 预算只剩 229B），四表总字节仍 ≤ 76,800。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const core = require(path.join(ROOT, 'ui', 'v2', 'v2-workspace-core.js'));

const shell = read('ui/v2/v2-shell.js');
const CSS = ['ui/v2/v2-tokens.css', 'ui/v2/v2-shell.css', 'ui/v2/v2-components.css', 'ui/v2/v2-views.css'];

test('COVER-1: 封面端点只接受本机受保护端点', () => {
	const token = '&token=abc123';
	assert.equal(
		core.contentCoverUrl({ iconUrl: '/api/content/icon?source=modrinth&category=mod&projectId=abc' + token }),
		'/api/content/icon?source=modrinth&category=mod&projectId=abc' + token
	);
	// 上游 URL 一律判空（不把远端地址写进 <img src>）
	assert.equal(core.contentCoverUrl({ iconUrl: 'https://cdn.modrinth.com/data/abc/icon.png' }), '');
	assert.equal(core.contentCoverUrl({ iconUrl: '//cdn.modrinth.com/x.png' }), '');
	// 其它本地路由不是封面端点
	assert.equal(core.contentCoverUrl({ iconUrl: '/api/state' }), '');
	assert.equal(core.contentCoverUrl({ iconUrl: '/api/content/icon-proxy?x=1' }), '');
	// 注入字符/空白直接判空
	assert.equal(core.contentCoverUrl({ iconUrl: '/api/content/icon?x=<script>' }), '');
	assert.equal(core.contentCoverUrl({ iconUrl: '/api/content/icon?x=1"onerror=1' }), '');
	assert.equal(core.contentCoverUrl({ iconUrl: '/api/content/icon?x=a b' }), '');
	// 缺字段/非字符串一律空串
	assert.equal(core.contentCoverUrl(null), '');
	assert.equal(core.contentCoverUrl({}), '');
	assert.equal(core.contentCoverUrl({ iconUrl: 42 }), '');
});

test('COVER-2: 详情模型带上封面端点且丢掉上游 iconUrl', () => {
	const local = '/api/content/icon?source=curseforge&category=modpack&projectId=12345&token=t';
	const mapped = core.contentDetail({
		id: '12345',
		title: 'Terralith',
		iconUrl: local,
		source: 'curseforge',
		category: 'modpack',
	});
	assert.equal(mapped.coverUrl, local);
	assert.equal(mapped.iconUrl, undefined, '上游/端点 URL 不能以 iconUrl 名义继续流转给 DOM');
	const upstream = core.contentDetail({ id: 'x', title: 'X', iconUrl: 'https://cdn.modrinth.com/a.png' });
	assert.equal(upstream.coverUrl, '', '上游 URL 必须被降级成空串占位');
});

test('COVER-3: 首字占位取标题首字符大写，无标题用 ?', () => {
	assert.equal(core.contentCoverInitial({ title: 'sodium' }), 'S');
	assert.equal(core.contentCoverInitial({ title: '  铷 · Rubidium ' }), '铷');
	assert.equal(core.contentCoverInitial({ title: '' }), '?');
	assert.equal(core.contentCoverInitial({}), '?');
});

test('COVER-4: 三种封面槽位都进了渲染代码（行 / 详情 / 实例）', () => {
	// 内容行：30px + slot=content-row
	assert.match(
		shell,
		/contentCoverHtml\(it,\s*30,\s*'content-row'\)/,
		'发现资源行必须渲染 30px 封面槽'
	);
	// 详情：52px + slot=content-detail
	assert.match(
		shell,
		/contentCoverHtml\(item,\s*52,\s*'content-detail'\)/,
		'资源详情必须渲染 52px 封面槽'
	);
	// 实例：标题区 42px + 侧栏 26px，两个 slot 名都要出现
	assert.match(shell, /slot:\s*'instance-header'/, '实例标题区必须有封面位');
	assert.match(shell, /slot:\s*'instance-sidebar'/, '侧栏实例行必须有封面位');
	// 实例封面位继承加载器配色（data-loader 必须透传）
	assert.match(shell, /loader:\s*lk/, '封面位需要 data-loader 才能拿到加载器配色 token');
});

test('COVER-5: 懒加载 + 失败回退 + 幂等绑定', () => {
	assert.match(shell, /function bindCovers\(rootEl\)/, '缺少 bindCovers 钩子');
	assert.match(shell, /loading="lazy" decoding="async"/, '封面图必须懒加载/异步解码');
	assert.ok(shell.includes("img.getAttribute('data-cover-bound') === '1'"), '封面图需要绑定幂等标记');
	assert.ok(shell.includes("img.setAttribute('data-cover-bound', '1')"), '幂等标记必须写回');
	assert.match(shell, /img\.remove\(\)/, '加载失败必须移除破图、退回首字占位');
	assert.ok(shell.includes("slot.setAttribute('data-cover-state', 'loaded')"), '成功态要落 data-cover-state=loaded');
	assert.ok(shell.includes("slot.setAttribute('data-cover-state', 'missing')"), '失败态要落 data-cover-state=missing');
	// error 监听必须常驻（不能 once）：封面成功后 src 再失效仍要回退，不留破图
	assert.ok(shell.includes("img.addEventListener('error', onError);"), 'error 监听不能带 once，必须在整条生命周期内有效');
	assert.ok(!shell.includes("addEventListener('error', onError, { once: true }"), 'error 监听不允许 once');
	// 命中缓存时 load 已触发过：绑定后要补判 complete + naturalWidth
	assert.match(shell, /img\.complete && img\.naturalWidth > 0/, '缓存命中要补判已加载');
});

test('COVER-6: 三条渲染路径都调用钩子，且 CSS 预算未被新增规则吃掉', () => {
	const calls = shell.match(/bindCovers\(/g) || [];
	// 1 次函数声明 + 3 条渲染路径（主画布 / 侧栏 / 详情原地更新）
	assert.ok(calls.length >= 4, `bindCovers 调用点不足：${calls.length}（应为声明 + 3 条渲染路径）`);
	assert.match(shell, /if \(scrollSnap\) core\.restoreScrollMap\(stage, scrollSnap\);\n\t\tbindCovers\(stage\);/, 'renderStage 末尾必须绑定');
	assert.ok(shell.includes('bindCovers(container);'), '侧栏实例列表渲染后必须绑定');
	assert.match(shell, /bindCovers\(nextDetail\);/, '详情原地更新后必须绑定');
	// 真机脚本要用生产 binder 单独验回退（测试入口与 nav/openPalette 同性质）
	assert.match(shell, /window\.__pgV2 = \{[\s\S]{0,400}?bindCovers,/, '__pgV2 必须暴露 bindCovers 供真机回退探针使用');

	const bytes = CSS.reduce((sum, rel) => sum + fs.statSync(path.join(ROOT, rel)).size, 0);
	assert.ok(bytes <= 76800, `v2 四表 CSS 超预算：${bytes} B > 76,800 B`);
	// 封面几何走内联样式：CSS 里不允许出现 url() 外部图片或新增盒阴影
	const views = read('ui/v2/v2-views.css');
	// V2-12：只允许既有 token 化内阴影（封面本身不用阴影做层次，几何走内联样式）
	for (const m of views.matchAll(/box-shadow:\s*(.+);/g)) {
		assert.match(m[1], /^var\(--v2-shadow-(inset|popover|canvas)\)/, `发现非 token 阴影：${m[1]}`);
	}
	assert.ok(!/url\(\s*['"]?https?:/.test(views), 'V2-12 契约：禁止外部图片');
});

test('COVER-7: 首屏选实例不得把用户已选的视图拽回工作台（真机竞态回归）', () => {
	/*
	 * 真机 2026-12-27 复现：/api/state 慢时用户先进「发现资源」，loadInitialState 末尾的
	 * selectInstance(keepView:false) 把 activeView 拉回 instance，content 宿主被移除，
	 * 24 条结果躺在 STATE 里却看不见。启动只选实例，视图归 goToView。
	 */
	const m = /await selectInstance\(STATE\.selectedInstanceId, \{ keepView: (true|false) \}\);/g;
	const matches = [...shell.matchAll(m)].map(x => x[1]);
	assert.ok(matches.length >= 1, 'loadInitialState 必须显式 selectInstance（不允许隐式默认）');
	assert.ok(matches.includes('true'), 'loadInitialState 的 selectInstance 必须 keepView:true');
	// 视图切换唯一入口仍是 goToView（不许别处直接改 activeView 冒充导航）
	assert.match(shell, /function goToView\(viewId, opts\)[\s\S]{0,600}STATE\.activeView = id;/, 'goToView 是视图切换唯一入口');
});
