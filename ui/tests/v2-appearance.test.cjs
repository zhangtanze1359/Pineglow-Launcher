const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const theme = require('../v2/v2-system-theme.js');
const core = require('../v2/v2-workspace-core.js');

const SHELL_PATH = path.resolve(__dirname, '..', 'v2', 'v2-shell.js');
const readShell = () => fs.readFileSync(SHELL_PATH, 'utf8');

/**
 * 最小 documentElement 替身：只实现 `PGSystemTheme.applyToDocument` 真正用到的那几个面
 * （dataset 三个键 + style.setProperty）。用它就能在 node 里断言「渲染结果」，
 * 不必等真实 WebView2 —— 但也仅限「写出的 token 对不对」，不冒充视觉验收。
 */
function fakeDocument() {
	const vars = Object.create(null);
	return {
		documentElement: {
			dataset: {},
			style: {
				setProperty(name, value) { vars[name] = value; },
			},
		},
		vars,
	};
}

/** 把主题覆盖态按 `getEffectiveThemeInput` 的口径喂给渲染引擎。 */
function render(override, osTheme) {
	const doc = fakeDocument();
	const os = osTheme || { variant: 'dark', accent: '#0078D4', source: 'windows-registry' };
	const input = override.mode === 'custom'
		? {
			variant: override.variant || os.variant,
			accent: override.accent || os.accent,
			source: 'user-override',
		}
		: os;
	theme.applyToDocument(doc, input);
	return doc;
}

test('v2-appearance: 保存后 data-theme 与强调色变量跟配置里的 appearance 一致', () => {
	// 外观页点「浅色」+ 选强调色 → 点保存设置：补丁由纯函数构造
	const override = { mode: 'custom', variant: 'light', accent: '#2f9e78' };
	const patch = core.settingsPatchFor('appearance', { appearance: override });
	assert.deepEqual(patch.appearance, { mode: 'light', accent: '#2F9E78' }, '保存补丁必须是 {mode:light,dark|system, accent:#RRGGBB}');

	// 写进配置的形状 → 重新从配置恢复 → 渲染
	const restored = core.appearanceOverrideFromConfig({ appearance: patch.appearance });
	assert.deepEqual(restored, { mode: 'custom', variant: 'light', accent: '#2F9E78' });

	const doc = render(restored);
	assert.equal(doc.documentElement.dataset.theme, 'light', 'data-theme 必须等于已保存的深浅模式');
	assert.equal(doc.documentElement.dataset.accentSource, 'user-override', '保存过的外观不能被标成系统来源');
	assert.equal(doc.documentElement.dataset.systemAccent, '#2F9E78', '强调色必须等于已保存的 accent');

	const derived = theme.deriveAccentTokens('#2F9E78', 'light');
	assert.equal(doc.vars['--v2-accent'], derived.tokens['--v2-accent'], '--v2-accent 必须等于该强调色的派生值');
	assert.equal(doc.vars['--v2-accent-hover'], derived.tokens['--v2-accent-hover']);
	assert.equal(doc.vars['--v2-focus-ring'], derived.tokens['--v2-focus-ring']);
	assert.ok(Object.keys(doc.vars).length >= 8, `applyToDocument 应写出整组 accent token，实际 ${Object.keys(doc.vars).length} 个`);
});

test('v2-appearance: 冷启动从 STATE.config 恢复深浅与强调色', () => {
	const config = { appearance: { mode: 'dark', accent: '#d13438' } };
	const restored = core.appearanceOverrideFromConfig(config);
	assert.deepEqual(restored, { mode: 'custom', variant: 'dark', accent: '#D13438' }, '冷启动必须把配置还原成主题覆盖态');

	const doc = render(restored);
	assert.equal(doc.documentElement.dataset.theme, 'dark');
	assert.equal(doc.documentElement.dataset.systemAccent, '#D13438');
	const derived = theme.deriveAccentTokens('#D13438', 'dark');
	assert.equal(doc.vars['--v2-accent'], derived.tokens['--v2-accent']);

	// 接线断言：loadInitialState 必须真的把配置写回 STATE.themeOverride，且发生在 systemTheme 渲染之前
	const shell = readShell();
	const configIdx = shell.indexOf('STATE.config = data.config || {};');
	const restoreIdx = shell.indexOf('STATE.themeOverride = core.appearanceOverrideFromConfig(STATE.config);');
	const themeIdx = shell.indexOf('if (data.systemTheme && data.systemTheme.accent) {');
	assert.ok(configIdx > -1, 'loadInitialState 必须先接住 data.config');
	assert.ok(restoreIdx > configIdx, '外观恢复必须紧跟 config 赋值（否则会用旧的跟随系统状态渲染）');
	assert.ok(themeIdx > restoreIdx, '外观恢复要排在 systemTheme 应用之前');
	assert.match(shell, /if \(!STATE\.themeFromUrl\) \{/, 'URL 上的 ?theme= 测试覆盖必须优先');
	assert.equal(
		(shell.split('core.appearanceOverrideFromConfig').length - 1),
		1,
		'恢复入口只应出现在 loadInitialState 这一处（多一处就会有两套真相）'
	);
});

test('v2-appearance: 旧配置没有 appearance / 脏值 → 默认跟随系统且不抛错', () => {
	const legacyCases = [
		undefined,
		null,
		{},
		{ playerName: 'Player' },                       // v1.6.4 及更早的真实 config
		{ appearance: null },
		{ appearance: {} },
		{ appearance: { mode: null, accent: null } },
		{ appearance: { mode: 'neon' } },               // 非法模式
		{ appearance: { mode: 42, accent: 'rgb(0,0,0)' } },
		{ appearance: 'light' },                        // 类型不对
		{ appearance: { mode: 'LIGHT', accent: '#2f9e78' } }, // 大小写仍按合法处理
	];
	for (const config of legacyCases) {
		if (config && config.appearance && config.appearance.mode === 'LIGHT') {
			const restored = core.appearanceOverrideFromConfig(config);
			assert.deepEqual(restored, { mode: 'custom', variant: 'light', accent: '#2F9E78' });
			continue;
		}
		assert.deepEqual(
			core.appearanceOverrideFromConfig(config),
			{ mode: 'system', variant: null, accent: null },
			`配置 ${JSON.stringify(config)} 应回落「跟随系统」而不是抛错`
		);
	}

	// 回写也不能因为缺字段就写脏值
	assert.deepEqual(core.appearancePatchFromOverride(core.appearanceOverrideFromConfig(undefined)), { mode: 'system', accent: null });
	assert.deepEqual(core.appearancePatchFromOverride({ mode: 'custom', variant: 'dark', accent: 'not-a-color' }), { mode: 'dark', accent: null });
});

test('v2-appearance: 胶囊文案区分「跟随系统 / 自定义预览 / 外观：浅色（已保存）」', () => {
	const unsavedLight = { mode: 'custom', variant: 'light', accent: '#2F9E78' };
	assert.equal(core.themePillLabel(unsavedLight, {}), '自定义预览 · 浅色', '还没保存时必须说清楚是预览');
	assert.equal(
		core.themePillLabel(unsavedLight, { appearance: { mode: 'system', accent: null } }),
		'自定义预览 · 浅色',
		'配置仍是跟随系统时，已点的浅色只是预览'
	);
	assert.equal(
		core.themePillLabel(unsavedLight, { appearance: { mode: 'light', accent: '#2f9e78' } }),
		'外观：浅色（已保存）',
		'配置与内存态一致时必须标明已保存'
	);
	assert.equal(
		core.themePillLabel({ mode: 'custom', variant: 'dark', accent: null }, { appearance: { mode: 'dark', accent: null } }),
		'外观：深色（已保存）'
	);
	assert.equal(
		core.themePillLabel({ mode: 'custom', variant: 'light', accent: '#2F9E78' }, { appearance: { mode: 'light', accent: null } }),
		'自定义预览 · 浅色',
		'强调色与配置不同时同样算未保存'
	);
	assert.equal(
		core.themePillLabel({ mode: 'system', variant: null, accent: null }, { appearance: { mode: 'light', accent: null } }),
		'跟随系统',
		'跟随系统时不带深浅后缀'
	);

	const shell = readShell();
	assert.match(shell, /pillText\.textContent = core\.themePillLabel\(STATE\.themeOverride, STATE\.config\);/, '胶囊文案必须走同一纯函数');
	assert.equal(
		shell.includes('`${modeLabel} · ${variantLabel}`'),
		false,
		'旧的「自定义预览 · 深浅」拼接必须被替换掉（否则已保存与未保存无法区分）'
	);
});

test('v2-appearance: 保存走既有 updateConfig 路径，外观分组不新增端点', () => {
	const shell = readShell();
	const draftIdx = shell.indexOf('draft.appearance = STATE.themeOverride;');
	const patchIdx = shell.indexOf('core.settingsPatchFor(key, draft, STATE.config || {})');
	assert.ok(draftIdx > -1, 'saveGlobalSettings 必须把内存主题态并入草稿');
	assert.ok(patchIdx > draftIdx, '并入草稿要发生在构造补丁之前');
	assert.match(shell, /const res = await window\.SG\.api\.updateConfig\(patch\);/, '外观必须复用既有 updateConfig');
	assert.equal(/\/api\/appearance/.test(shell), false, '不许为外观持久化新增端点');
	assert.equal(
		Object.keys(core.settingsPatchFor('appearance', {})).length,
		0,
		'空草稿（没有主题意图）仍然不写配置 —— 「只带本组真实字段」的旧契约不变'
	);
	assert.deepEqual(
		Object.keys(core.settingsPatchFor('appearance', { appearance: { mode: 'system' } })),
		['appearance'],
		'外观分组只能带 appearance 一个键，不许顺手改别的分组'
	);
	// 跟随系统落盘时不得锁死深浅（否则系统换主题就切不动了）
	assert.deepEqual(
		core.appearancePatchFromOverride({ mode: 'system', variant: 'light', accent: '#2F9E78' }),
		{ mode: 'system', accent: null },
		'跟随系统必须清掉 variant 与 accent，否则重新打开会锁在浅色'
	);
});
