/*
 * check-css-tokens.cjs —— CSS token 审计门槛（scripts/gates.cjs 的 css-tokens 门）
 *
 * 契约变更记录（t34 / Phase 3 阶段一）：
 *   - 原 v1 四层样式表（ui/css/{figma,pineglow,redesign,visual-overlay}.css，401,706 B）已随默认入口切换 v2 退役。
 *   - 审计目标切换为 v2 四表：ui/v2/{v2-tokens,v2-shell,v2-components,v2-views}.css（合计 ≤ 76,800 B）。
 *   - `:root` 块识别由 `/:root\s*\{/` 升级为 `/:root\b[^{]*\{/`，覆盖 v2-tokens.css 的 `:root[data-theme="light"]`。
 *   - 原 v1 灵动岛运行态豁免 `--island-progress` 随灵动岛 CSS 退役清零（RUNTIME_ONLY_TOKENS = 空集）。
 *   - 详见 docs/design/v2-2026-12/12-v1-retirement-mapping.md。
 */
const fs = require('fs');
const path = require('path');

const CSS = ['ui/v2/v2-tokens.css', 'ui/v2/v2-shell.css', 'ui/v2/v2-components.css', 'ui/v2/v2-views.css'];
// 允许清单：由 JS 在行内 style 注入、不属于全局 :root 的运行时自定义属性（仅豁免「未定义引用」检查）。
// t34 契约变更：原 v1 灵动岛 `--island-progress` 随旧 CSS 退役移除，当前无运行态豁免。
const RUNTIME_ONLY_TOKENS = new Set();

// 解析 :root（含 :root[data-theme="..."]）块，收集 token 定义（后加载者覆盖前者）
function readTokens() {
  const defs = new Map(); // token -> {value, file, line}
  for (const f of CSS) {
    const lines = fs.readFileSync(f, 'utf8').split('\n');
    let depth = 0;
    let inRoot = false;
    lines.forEach((line, i) => {
      if (!inRoot && /:root\b[^{]*\{/.test(line)) {
        inRoot = true;
        depth = 0;
      }
      if (inRoot) {
        depth += (line.match(/\{/g) || []).length - (line.match(/\}/g) || []).length;
        const re = /(--[a-zA-Z0-9-]+)\s*:\s*([^;}]+)/g;
        let m;
        while ((m = re.exec(line))) {
          defs.set(m[1], { value: m[2].trim(), file: f, line: i + 1 });
        }
        if (depth <= 0 && /\}/.test(line)) inRoot = false;
      }
    });
  }
  return defs;
}

const tokens = readTokens();
const problems = [];

// 1) 除 :root 块外不得出现字面色值
for (const f of CSS) {
  const lines = fs.readFileSync(f, 'utf8').split('\n');
  let depth = 0;
  let inRoot = false;
  lines.forEach((line, i) => {
    if (!inRoot && /:root\b[^{]*\{/.test(line)) { inRoot = true; depth = 0; }
    if (inRoot) {
      depth += (line.match(/\{/g) || []).length - (line.match(/\}/g) || []).length;
      if (depth <= 0 && /\}/.test(line)) inRoot = false;
      return;
    }
    // 允许 var(--x, #hex) 之外的裸色值 = 违规
    const stripped = line.replace(/var\(\s*--[a-zA-Z0-9-]+\s*,\s*[^)]*\)/g, 'VAR');
    if (/#[0-9a-fA-F]{3,8}\b/.test(stripped)) {
      problems.push(`${f}:${i + 1} 选择器内出现字面色值：${line.trim().slice(0, 90)}`);
    }
  });
}

// 2) 引用但未定义的 token
const referenced = new Map();
for (const f of CSS) {
  const lines = fs.readFileSync(f, 'utf8').split('\n');
  lines.forEach((line, i) => {
    const re = /var\(\s*(--[a-zA-Z0-9-]+)/g;
    let m;
    while ((m = re.exec(line))) {
      if (!referenced.has(m[1])) referenced.set(m[1], []);
      referenced.get(m[1]).push(`${f}:${i + 1}`);
    }
  });
}
for (const [name, uses] of referenced) {
  if (!tokens.has(name) && !RUNTIME_ONLY_TOKENS.has(name)) {
    problems.push(`引用了未定义的 token ${name}，出现在：${uses.slice(0, 3).join(', ')}`);
  }
}

// 3) var(--x, #hex) 死回退：token 已定义时回退永不触发，只是误导
for (const f of CSS) {
  const lines = fs.readFileSync(f, 'utf8').split('\n');
  lines.forEach((line, i) => {
    const re = /var\(\s*(--[a-zA-Z0-9-]+)\s*,\s*#[0-9a-fA-F]{3,8}\s*\)/g;
    let m;
    while ((m = re.exec(line))) {
      if (tokens.has(m[1])) {
        problems.push(`${f}:${i + 1} ${m[1]} 已有定义，回退值永远不会生效：${line.trim().slice(0, 80)}`);
      }
    }
  });
}

if (problems.length) {
  console.error('[token-audit] 发现 ' + problems.length + ' 处问题：');
  for (const p of problems) console.error('  - ' + p);
  process.exit(1);
}

console.log(`[token-audit] OK：${tokens.size} 个 token，v2 四表 CSS 无字面色值，无未定义引用，无死回退（运行态豁免 ${RUNTIME_ONLY_TOKENS.size} 个）`);
