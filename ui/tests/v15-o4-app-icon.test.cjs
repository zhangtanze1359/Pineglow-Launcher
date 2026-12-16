'use strict';
/*
 * v15-o4-app-icon.test.cjs —— #26 O4：app-icon 冷启请求收敛（基线 2 次 → ≤1）的静态硬断言。
 * Edge/WebView2 对 <link rel="icon" href="assets/app-icon.png"> 会发两次请求；改为 data URI 内联 favicon
 * 消除网络请求；品牌图标原字节同时通过 <link rel="apple-touch-icon" href="assets/app-icon.png"> 保留在入口
 * 闭包与 V2 图片预算中（不改变品牌像素、不删除资源）。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..', '..');
const HTML = fs.readFileSync(path.join(ROOT, 'ui/index.html'), 'utf8');
const ICON = fs.readFileSync(path.join(ROOT, 'ui/assets/app-icon.png'));

test('O4-1 favicon 使用原图标字节的 data URI，不再以网络 href 指向 app-icon.png', () => {
  const icons = [...HTML.matchAll(/<link\b[^>]*\brel="icon"[^>]*>/g)].map((m) => m[0]);
  assert.equal(icons.length, 1, 'index 只应有一个 rel=icon 声明');
  const href = /\bhref="([^"]*)"/.exec(icons[0])?.[1] || '';
  assert.ok(href.startsWith('data:image/png;base64,'), 'favicon 必须内联为 data URI，避免 Edge 对 rel=icon 的重复网络请求');
  const decoded = Buffer.from(href.slice('data:image/png;base64,'.length), 'base64');
  assert.equal(decoded.equals(ICON), true, '内联 favicon 必须与 ui/assets/app-icon.png 逐字节一致（不改品牌像素）');
  assert.equal(/<link\b[^>]*rel="icon"[^>]*href="assets\/app-icon\.png"/.test(HTML), false, '不得再保留指向 assets/app-icon.png 的 rel=icon 网络引用');
});

test('O4-2 app-icon.png 仍保留在入口资源闭包/预算中（apple-touch-icon 注册）', () => {
  assert.ok(/<link\b[^>]*rel="apple-touch-icon"[^>]*href="assets\/app-icon\.png"[^>]*>/.test(HTML), 'apple-touch-icon 必须保留 assets/app-icon.png 的闭包登记');
  const occurrences = [...HTML.matchAll(/assets\/app-icon\.png/g)].length;
  assert.equal(occurrences, 1, 'index 中对 assets/app-icon.png 的网络引用应只剩 apple-touch-icon 这 1 处（不产生桌面冷启请求）');
  assert.ok(fs.existsSync(path.join(ROOT, 'ui/assets/app-icon.png')), '图标资源文件必须保留');
  const gates = require(path.join(ROOT, 'scripts/v15-acceptance-gates.cjs'));
  const entry = gates.collectEntryAudit(ROOT);
  const hit = entry.files.entries.find((f) => f.rel === 'assets/app-icon.png');
  assert.ok(hit && hit.exists, 'assets/app-icon.png 必须仍在入口闭包中');
  assert.equal(hit.rawBytes, ICON.length, '入口预算中的图标字节数必须保持 46,544 B');
  assert.equal(entry.totals.missingEntryFiles.length, 0, '入口闭包不得出现缺失资源');
});
