'use strict';
/*
 * #34 聚焦回归：scripts/verify-ui-interactions-live.cjs 的参数解析与交互契约。
 * 只测纯函数与静态契约：不启动真实 EXE、不联网；真实 WebView2 交互证据在
 * docs/evidence/v15/live-interactions/（本轮新生成），由白砚独立复跑复核。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const SCRIPT_PATH = path.join(ROOT, 'scripts', 'verify-ui-interactions-live.cjs');
const SRC = fs.readFileSync(SCRIPT_PATH, 'utf8');
const mod = require(SCRIPT_PATH);

test('parseArgs: 缺省值与显式参数', () => {
  assert.deepEqual(mod.parseArgs([]), { app: null, out: null, json: null, keep: false, timeoutSec: 90 });
  const a = mod.parseArgs(['--app', 'x.exe', '--out', 'shots', '--json', 'r.json', '--keep', '--timeout', '30']);
  assert.equal(a.app, 'x.exe');
  assert.equal(a.out, 'shots');
  assert.equal(a.json, 'r.json');
  assert.equal(a.keep, true);
  assert.equal(a.timeoutSec, 30);
});

test('parseArgs: 未知参数必须抛错（防拼错参数静默跑偏）', () => {
  assert.throws(() => mod.parseArgs(['--bogus']), /未知参数/);
});

test('require 不得自动执行主流程（守卫在源码内）', () => {
  assert.match(SRC, /require\.main === module/);
  assert.equal(typeof mod.parseArgs, 'function');
});

test('交互契约：关键步骤与稳定选择器齐全', () => {
  const required = [
    '01-default-route', '03-palette-open-filter', '05-palette-tab-preview',
    '06-palette-enter', '07-palette-focus-return',
    '10-inspector-delete-esc', '11-inspector-delete-mask',
    '12-inspector-delete-cancel', '13-inspector-delete-confirm',
    '08-island-download', '09-island-notice',
    '14-settings-subs', '15-settings-search',
    '16-settings-confirm-cancel', '17-settings-confirm-ok',
    '19-theme-create-apply', '20-theme-restart-persist',
    '21-narrow-1180', '22-hidpi-dsf2', '23-runtime-clean',
    '#pgPaletteInput', '#inspectorDelete', '#dConfirmCancel', '#dConfirmOk',
    '#btnCleanCache', '#btnOpenThemeStudio', '#themeBtnSave',
    'data-theme-toggle-variant', 'setDownloadTasks', 'getThemeProfiles',
    'setDeviceMetricsOverride', 'deviceScaleFactor: 2',
    "location.hash='#home'",
  ];
  for (const s of required) assert.ok(SRC.includes(s), '脚本应包含: ' + s);
});

test('不放宽既有判定：无绕过参数、根目录内复用十视图 CDP 连接', () => {
  assert.doesNotMatch(SRC, /allow-missing-images/);
  assert.match(SRC, /require\('\.\/verify-ui-pages-live\.cjs'\)/);
  assert.match(SRC, /PINEGLOW_WEBVIEW_DEBUG/);
});
