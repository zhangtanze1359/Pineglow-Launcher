'use strict';
/* gen-api-reference.cjs —— 以后端路由表为唯一来源，重写 docs/api-reference.md §二端点表。
 *
 * 为什么：§二原来是手写的（59 条起家，后面补丁式追加），与
 * LocalApiService.Routing.cs 的实际登记早就对不上（88 条）。
 * AGENTS 已明确 api-reference 的 CORS 描述不可信——整节重核的唯一可靠办法
 * 是让机器从代码派生表格，人工只保留"用途"知识。
 *
 * 用法：
 *   node scripts/gen-api-reference.cjs          # 重写 §二表格（保留可匹配行的用途列）
 *   node scripts/gen-api-reference.cjs --check # 只校验文档表格与路由一致，不写文件
 *
 * 匹配规则：按（方法 + 归一化路径）匹配旧行并继承"用途"列；
 * 归一化 = 把 {xxx} 统一成 {}。新端点用代码里的 Description（"业务意图"）
 * 填充用途列；方法列多方法同路径时拆成多行。
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const ROUTING = path.join(ROOT, 'dev', 'PineglowLauncher', 'Pineglow.Launcher.Services', 'LocalApiService.Routing.cs');
const DOC = path.join(ROOT, 'docs', 'api-reference.md');
const BEGIN = '<!-- API-TABLE-BEGIN -->';
const END = '<!-- API-TABLE-END -->';

/* 按顶层逗号切分（跳过括号与字符串内的逗号）。 */
function splitTopLevel(text) {
  const parts = [];
  let depth = 0;
  let str = null;
  let cur = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (str) {
      cur += ch;
      if (ch === str && text[i - 1] !== '\\') str = null;
    } else if (ch === '"' || ch === "'") {
      str = ch;
      cur += ch;
    } else if (ch === '(') {
      depth++;
      cur += ch;
    } else if (ch === ')') {
      depth--;
      cur += ch;
    } else if (ch === ',' && depth === 0) {
      parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  parts.push(cur.trim());
  return parts;
}

function parseCall(src, from) {
  let d = 0;
  let i = from;
  for (; i < src.length; i++) {
    if (src[i] === '(') d++;
    else if (src[i] === ')') { d--; if (d === 0) break; }
  }
  return src.slice(from, i + 1);
}

function unquote(s) {
  const m = s.match(/^"(.*)"$/s);
  return m ? m[1] : s;
}

function parseRoutes() {
  const src = fs.readFileSync(ROUTING, 'utf8');
  const re = /r\.Add\(ApiRoute\.(Exact|Range)\(/g;
  const routes = [];
  let m;
  while ((m = re.exec(src)) !== null) {
    const call = parseCall(src, m.index + 'r.Add('.length);
    const inner = call.slice(call.indexOf('(') + 1, -1);
    const args = splitTopLevel(inner);
    const kind = m[1];
    const method = unquote(args[0]);
    // Exact: (method, segments, description, handler, ...literals)
    // Range: (method, minSeg, maxSeg, description, handler, ...literals)
    const isRange = kind === 'Range';
    const segSpec = isRange ? args[1] + '-' + args[2] : args[1];
    const label = unquote(args[isRange ? 3 : 2]);
    const literals = {};
    for (let k = isRange ? 5 : 4; k < args.length; k++) {
      const lm = args[k].match(/^\(\s*(\d+)\s*,\s*"([^"]+)"\s*\)$/);
      if (lm) literals[Number(lm[1])] = lm[2];
    }
    routes.push({ kind, method, segSpec, label, literals });
  }
  return routes;
}

function buildPath(r) {
  if (r.kind === 'Exact') {
    const n = Number(r.segSpec);
    const segs = [];
    for (let i = 0; i < n; i++) {
      if (i === 0) segs.push('api');
      else segs.push(r.literals[i] !== undefined ? r.literals[i] : '{p' + i + '}');
    }
    return '/' + segs.join('/');
  }
  // Range：字面段 + /{…}（任意后缀），与兜底语义一致。
  const idx = Object.keys(r.literals).map(Number).sort((a, b) => a - b);
  const last = idx.length ? idx[idx.length - 1] : 0;
  const segs = ['api'];
  for (let i = 1; i <= last; i++) segs.push(r.literals[i] !== undefined ? r.literals[i] : '{p' + i + '}');
  segs.push('…');
  return '/' + segs.join('/');
}

const norm = p => p.replace(/\{[^}]*\}/g, '{}');

const GROUPS = [
  ['health|state|config|java|stats|logs|game-status', '系统'],
  ['instances', '实例（`/api/instances`）'],
  ['accounts', '账号（`/api/accounts`）'],
  ['versions', '版本（`/api/versions`）'],
  ['downloads', '下载任务'],
  ['content', '内容（Mod/整合包/资源）'],
  ['update', '更新（`/api/update`）'],
  ['sources', '下载源（`/api/sources`）'],
  ['servers', '服务器（`/api/servers`）'],
  ['worlds|saves|news|feedback', '世界 / 存档 / 资讯 / 反馈'],
];

function groupOf(pathStr) {
  const seg1 = pathStr.split('/')[2] || '';
  for (const [re, name] of GROUPS) {
    if (new RegExp('^(' + re + ')$').test(seg1)) return name;
  }
  return '其他（`' + seg1 + '`）';
}

/* 读旧表：| 端点 | 方法 | 用途 |（方法格可能是 "GET / POST"）。 */
function readOldTable(doc) {
  const b = doc.indexOf(BEGIN);
  const e = doc.indexOf(END);
  if (b < 0 || e < 0) throw new Error('markers missing in api-reference.md');
  const body = doc.slice(b + BEGIN.length, e);
  const map = new Map();
  for (const line of body.split(/\r?\n/)) {
    const m = line.match(/^\|\s*(`[^`]+`)\s*\|\s*([^|]+?)\s*\|\s*(.*?)\s*\|$/);
    if (!m || /^[-| ]+$/.test(m[1])) continue;
    const p = m[1].slice(1, -1);
    const methods = m[2].split('/').map(x => x.trim()).filter(Boolean);
    const usage = m[3];
    for (const method of methods) map.set(method + ' ' + norm(p), usage);
  }
  return { body, map };
}

function buildTable(routes, oldMap) {
  const rows = routes.map(r => ({ method: r.method, path: buildPath(r), label: r.label }));
  const groups = new Map();
  for (const row of rows) {
    const g = groupOf(row.path);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(row);
  }
  // 组顺序按 GROUPS，组内按路径排序。
  const ordered = [];
  for (const [, name] of GROUPS) if (groups.has(name)) ordered.push([name, groups.get(name)]);
  for (const [name, list] of groups) if (!ordered.some(([n]) => n === name)) ordered.push([name, list]);
  let out = '';
  let carried = 0;
  let fresh = 0;
  for (const [name, list] of ordered) {
    out += '### ' + name + '\n| 端点 | 方法 | 用途 |\n|---|---|---|\n';
    const sorted = [...list].sort((a, b) => (a.path < b.path ? -1 : 1));
    for (const r of sorted) {
      const key = r.method + ' ' + norm(r.path);
      let usage = oldMap.get(key);
      if (usage) carried++;
      else { usage = r.label; fresh++; }
      out += '| `' + r.path + '` | ' + r.method + ' | ' + usage + ' |\n';
    }
    out += '\n';
  }
  return { table: out, carried, fresh, total: rows.length };
}

function main() {
  const routes = parseRoutes();
  if (!routes.length) throw new Error('no routes parsed');
  const rawDoc = fs.readFileSync(DOC, 'utf8');
  // 保持文件原有换行风格（仓库此文件为 CRLF），避免整节换行符漂移。
  const EOL = rawDoc.includes('\r\n') ? '\r\n' : '\n';
  const doc = rawDoc.replace(/\r\n/g, '\n');
  const { map } = readOldTable(doc);
  const { table, carried, fresh, total } = buildTable(routes, map);
  const date = new Date().toISOString().slice(0, 10);
  const intro = '> 口径说明：下表由 `scripts/gen-api-reference.cjs` 从\n'
    + '> `LocalApiService.Routing.cs` 的 `ApiRoute` 登记逐条派生（' + date + ' 实测 '
    + total + ' 条），"用途"列沿用旧文档可匹配行的描述、新端点暂用代码里的业务意图。\n'
    + '> 参数段按位置标注（`{p2}` = 第 2 段，handlers 里即 `s[2]`）；以 `/…` 结尾的是区间兜底路由。\n>\n';
  const replacement = (BEGIN + '\n' + intro + table + END).replace(/\n/g, EOL);
  const head = doc.slice(0, doc.indexOf(BEGIN)).replace(/\n/g, EOL);
  const tail = doc.slice(doc.indexOf(END) + END.length).replace(/\n/g, EOL);
  const next = head + replacement + tail;
  if (process.argv.includes('--check')) {
    const cur = doc.slice(doc.indexOf(BEGIN), doc.indexOf(END) + END.length);
    const strip = s => s.replace(/<!-- API-TABLE-BEGIN -->\n(>.*(\r?\n|$))+/m, '<!-- API-TABLE-BEGIN -->\nINTRO\n');
    if (strip(cur) !== strip(BEGIN + '\n' + intro + table + END)) {
      console.error('api-reference §二与路由表不一致：请跑 node scripts/gen-api-reference.cjs');
      process.exit(1);
    }
    console.log('api-reference OK: ' + total + ' routes, carried ' + carried + ', fresh ' + fresh);
    return;
  }
  fs.writeFileSync(DOC, next);
  console.log('rewrote api-reference §二：' + total + ' 条（沿用 ' + carried + '，新增 ' + fresh + '）');
}

main();
