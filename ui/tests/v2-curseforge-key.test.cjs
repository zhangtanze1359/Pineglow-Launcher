'use strict';
/*
 * v2-curseforge-key.test.cjs —— 「打通 CurseForge 模组搜索」的界面契约（2026-12-27）
 * ---------------------------------------------------------------------------
 * 背景：构建机不再内置 Key（`PINEGLOW_CURSEFORGE_BUILD_KEY` 未提供），而旧界面：
 *   * 只报「config 里有没有 Key」→ 内置/环境变量生效时仍显示「未配置」，引导自相矛盾；
 *   * 缺 Key 时搜索失败只给一段上游原话，没有「去设置填写」的入口；
 *   * 设置页其实**没有**填 Key 的地方，文案却让用户「去设置页填写」。
 *
 * 本文件锁定修好之后的规则：
 *   1. 来源口径 config/environment/build/none，只有 config 可在界面里清除；
 *   2. 下载分组有 password 输入 + 清除按钮，且清除按钮按来源启用/禁用；
 *   3. 保存只在真填了 Key 时写入；写回后内存态只剩「已配置 + 来源」，不留 Key 明文；
 *   4. 缺 Key / 空关键词两类失败都渲染**可执行**卡片，按钮直达设置或切回 Modrinth；
 *   5. `/api/state` 映射只下发来源，不下发 Key 本身。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const core = require(path.join(ROOT, 'ui', 'v2', 'v2-workspace-core.js'));

const shell = read('ui/v2/v2-shell.js');
const api = read('ui/js/api.js');

test('CFK-1: 四种来源口径与「能否清除」', () => {
	const none = core.curseForgeKeyState('none', false);
	assert.equal(none.source, 'none');
	assert.equal(none.usable, false);
	assert.equal(none.canClear, false);
	assert.match(none.label, /未配置/);

	const cfg = core.curseForgeKeyState('config', true);
	assert.equal(cfg.usable, true);
	assert.equal(cfg.canClear, true, '只有用户自己填的 Key 才能在本界面清除');

	const env = core.curseForgeKeyState('environment', true);
	assert.equal(env.usable, true);
	assert.equal(env.canClear, false, '环境变量的 Key 不该被界面清除');

	const build = core.curseForgeKeyState('build', true);
	assert.equal(build.usable, true);
	assert.equal(build.canClear, false, '内置 Key 不该被界面清除');
	assert.match(build.label, /已内置/);

	// 未知来源按 configured 降级：有就是 config，没有就是 none（不接受空标签）
	assert.equal(core.curseForgeKeyState('garbage', true).source, 'config');
	assert.equal(core.curseForgeKeyState('garbage', false).source, 'none');
	assert.equal(core.curseForgeKeyState(undefined, undefined).source, 'none');
});

test('CFK-2: 下载组的保存补丁只在真填 Key 时带密钥', () => {
	const base = { useMirror: true, curseForgeApiKey: '' };
	const empty = core.settingsPatchFor('download', base, { useMirror: true });
	assert.deepEqual(Object.keys(empty), ['useMirror'], '留空等于保持不变，不能用空串覆盖已有 Key');

	const filled = core.settingsPatchFor('download', Object.assign({}, base, { curseForgeApiKey: '  abc-123  ' }), {});
	assert.equal(filled.curseForgeApiKey, 'abc-123', '首尾空白要去掉');
	assert.equal(filled.useMirror, true);

	// 非字符串（比如 DOM 值缺失）不写入
	const weird = core.settingsPatchFor('download', { useMirror: false, curseForgeApiKey: undefined }, {});
	assert.equal(weird.curseForgeApiKey, undefined);
});

test('CFK-3: 设置页下载组有 Key 输入与按来源启停的清除按钮', () => {
	assert.match(shell, /data-settings-section="curseforge-key"[\s\S]{0,2000}data-global-field="curseForgeApiKey"/,
		'下载组必须有 CurseForge Key 输入');
	assert.match(shell, /id="v2SetCurseForgeKey"[^>]*type="password"[^>]*autocomplete="off"/,
		'Key 输入必须是 password 且关闭自动填充');
	assert.match(shell, /id="v2BtnClearCurseForgeKey"[^>]*data-curseforge-clear="true"/, '必须有清除按钮');
	assert.match(shell, /\$\{cfKey\.canClear \? '' : 'disabled'\}/, '清除按钮要按 canClear 启停');
	assert.match(shell, /data-curseforge-key-source="\$\{esc\(cfKey\.source\)\}"/, '来源要落到 DOM 供验收脚本读取');
});

test('CFK-4: 保存/清除两条写入路径都不把 Key 留在内存态', () => {
	// 保存后：只留 configured + source，删掉明文
	assert.match(shell, /if \(patch\.curseForgeApiKey\) \{[\s\S]{0,220}delete STATE\.config\.curseForgeApiKey;/,
		'保存后必须把 Key 明文从 STATE.config 删除');
	assert.match(shell, /STATE\.config\.curseForgeApiKeySource = 'config';/, '保存后来源应为 config');

	// 清除：走显式空串写入（不是「留空保持不变」那条路径）
	assert.match(shell, /async function clearCurseForgeKey\(\)[\s\S]{0,260}updateConfig\(\{ curseForgeApiKey: '' \}\)/,
		'清除必须显式写空串');
	assert.match(shell, /if \(e\.target\.closest\('#v2BtnClearCurseForgeKey'\)\)[\s\S]{0,160}clearCurseForgeKey\(\)/,
		'清除按钮必须接线');
});

test('CFK-5: 缺 Key / 空关键词两类失败都渲染可执行卡片', () => {
	assert.match(shell, /function contentErrorGuide\(c\)/, '缺少失败引导函数');
	assert.match(shell, /c\.errorCode === 'curseforge_key_required'[\s\S]{0,600}data-content-cf-key-guide="true"/,
		'缺 Key 必须渲染专门的引导卡');
	assert.match(shell, /data-content-open-cf-settings="true"/, '引导卡必须有「去设置填写 Key」按钮');
	assert.match(shell, /c\.errorCode === 'content\.query-required'[\s\S]{0,400}data-content-query-guide="true"/,
		'CurseForge 空关键词要有自己的说明卡');
	assert.match(shell, /\$\{contentErrorGuide\(c\)\}/, '引导卡要真的进渲染');
	// 引导卡出现时不再叠一层三态骨架（同一句话不说两遍、也不把「重新搜索」当唯一出路）
	assert.ok(shell.includes('const listBody = c.errorCode'), '有错误码时应由引导卡接管列表区');
	// 错误码从 payload 里取（_req 对 400 抛 err.payload）
	assert.match(shell, /err\.payload\.code/, 'loadContent 必须从结构化错误体取 code');
	// 点「去设置填写 Key」直达下载组并聚焦（用切片定位，避免跨行正则的转义噪音）
	const guideIdx = shell.indexOf("closest('[data-content-open-cf-settings]')");
	assert.ok(guideIdx > 0, '缺少「去设置填写 Key」的点击分支');
	const guideRegion = shell.slice(guideIdx, guideIdx + 600);
	assert.ok(guideRegion.includes("STATE.settingsGroup = 'download';"), '必须切到下载组');
	assert.ok(guideRegion.includes('#v2SetCurseForgeKey'), '必须聚焦 Key 输入');
});

test('CFK-6: /api/state 只下发来源，不下发 Key 本身', () => {
	assert.match(api, /curseForgeApiKeySource: \['config', 'environment', 'build'\]\.includes\(data\.config\.curseForgeApiKeySource\)/,
		'state 映射必须带来源白名单');
	assert.ok(!/curseForgeApiKey:/.test(api.replace(/curseForgeApiKeySource/g, '')),
		'映射里不允许出现 Key 本体的字段');
});
