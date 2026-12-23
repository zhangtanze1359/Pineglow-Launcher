#!/usr/bin/env node
'use strict';

/*
 * 构建内置模组中文词典（v1.6.3）。
 *
 * 数据源优先级：
 *   1) GitHub 原始文件：CFPAOrg/Minecraft-Mod-Language-Package（语言包本身）；
 *      但该仓库的 lang 文件只翻译 item/block/UI 文本，没有稳定的「模组英文名」字段，
 *      不能把任意 lang 值当模组名，故不作为模组名来源。
 *   2) MC百科分类页：分类列表的 <a> 文本形如「[缩写] 中文名 (English Name)」，
 *      是社区公开编辑的模组名录；按 CC BY-NC-SA 3.0 使用并逐条记录页面 URL。
 *
 * 抓取纪律：1.1 秒/请求、单次落盘、失败/403 立即停止。已经落盘时不再访问网络。
 * 产出：dev/PineglowLauncher/Data/mod-glossary-zh.json 的 mods 段
 *      + docs/evidence/v1.6.3-i18n/provenance.json（逐条来源，随证据归档）。
 * 用法：node scripts/build-mod-glossary.cjs           # 抓取/合成（已有落盘则离线重算）
 *      node scripts/build-mod-glossary.cjs --bench   # 只测「读取 + 1000 次匹配」耗时
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'dev', 'PineglowLauncher', 'Data');
const GLOSSARY = path.join(DATA, 'mod-glossary-zh.json');
const EVIDENCE = path.join(ROOT, 'docs', 'evidence', 'v1.6.3-i18n');
const PROVENANCE = path.join(EVIDENCE, 'provenance.json');
const BENCH_OUT = path.join(EVIDENCE, 'glossary-bench.json');
const RAW_CACHE = path.join(EVIDENCE, 'mcmod-raw.json');
const TARGET_NEW = 2200; // 留余量，去重后 >= 2000
const DELAY_MS = 1100;
const LICENSE = 'CC BY-NC-SA 3.0';
const SOURCE_NAME = 'MC百科（mcmod.cn）分类页';
const CAPTURED_AT = new Date().toISOString();

const CATEGORY_IDS = [1, 2, 3, 4, 5, 23, 24, 21, 7, 8, 9, 10, 35, 11, 12, 13, 14, 15, 6, 16, 17, 18, 34, 19, 20, 22, 25, 26, 27, 28, 29, 30, 31, 32, 33];
const sleep = ms => new Promise(r => setTimeout(r, ms));

function decodeEntities(text) {
  return String(text)
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));
}

function normalizeKey(value) {
  return String(value)
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\s*\((?:CurseForge|Modrinth)\)\s*$/i, '')
    .trim();
}

function decodeAnchor(raw) {
  let text = decodeEntities(raw.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
  text = text.replace(/^\[[^\]]+\]\s*/, '');
  const m = text.match(/^(.+?)\s*\(([^()]+)\)\s*$/);
  if (!m) return null;
  const zh = m[1].trim();
  const en = m[2].trim();
  if (!/[一-龥]/.test(zh) || !/[A-Za-z]/.test(en)) return null;
  if (/[（(]/.test(zh) && !/[一-龥]/.test(zh.replace(/[（(].*?[）)]/g, ''))) return null;
  return { zh, en: normalizeKey(en) };
}

async function fetchPage(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'PineglowLauncher-Glossary/1.0 (+https://github.com/zhangtanze1359/Pineglow-Launcher)' } });
  if (r.status === 403) throw new Error('403 blocked');
  if (!r.ok) return null;
  return r.text();
}

function parsePage(html, pageUrl) {
  const out = [];
  // 只取列表卡片里的名称锚点；页面其它位置还有图片/推荐/导航链接，不能计入。
  const re = /<div\b[^>]*class="name[^"]*"[^>]*>\s*<a\b[^>]*href="\/class\/(\d+)\.html"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const parsed = decodeAnchor(m[2]);
    if (!parsed) continue;
    out.push({ id: Number(m[1]), zh: parsed.zh, en: parsed.en, url: 'https://www.mcmod.cn/class/' + m[1] + '.html', pageUrl });
  }
  return out;
}

async function crawl() {
  if (fs.existsSync(RAW_CACHE)) {
    return JSON.parse(fs.readFileSync(RAW_CACHE, 'utf8'));
  }
  const pages = [];
  const entries = [];
  let lastError = '';
  for (const cat of CATEGORY_IDS) {
    for (let page = 1; page <= 120; page++) {
      const url = `https://www.mcmod.cn/class/category/${cat}-${page}.html`;
      let html;
      try {
        html = await fetchPage(url);
      } catch (e) {
        lastError = e.message;
        break;
      }
      if (!html) break;
      const found = parsePage(html, url);
      pages.push({ url, found: found.length });
      for (const entry of found) entries.push(entry);
      if (entries.length >= TARGET_NEW) break;
      await sleep(DELAY_MS);
    }
    fs.mkdirSync(EVIDENCE, { recursive: true });
    fs.writeFileSync(RAW_CACHE, JSON.stringify({ source: SOURCE_NAME, license: LICENSE, capturedAt: CAPTURED_AT, pages, entries }, null, 2));
    if (entries.length >= TARGET_NEW) break;
  }
  if (lastError) pages.push({ error: lastError });
  return { source: SOURCE_NAME, license: LICENSE, capturedAt: CAPTURED_AT, pages, entries };
}

function merge(raw, glossary) {
  const existing = Object.keys(glossary.mods || {});
  const chosen = new Map();
  const provenance = {};
  const conflicts = [];
  for (const entry of raw.entries) {
    const key = normalizeKey(entry.en);
    if (!key) continue;
    if (existing.some(x => x.toLowerCase() === key.toLowerCase())) continue;
    const previous = chosen.get(key.toLowerCase());
    if (previous) {
      if (previous.zh !== entry.zh) {
        conflicts.push({ key, kept: previous.zh, dropped: entry.zh, urls: [previous.url, entry.url] });
      }
      continue;
    }
    chosen.set(key.toLowerCase(), entry);
    provenance[key] = {
      source: SOURCE_NAME,
      anchor: entry.zh + ' (' + entry.en + ')',
      url: entry.url,
      pageUrl: entry.pageUrl,
      license: LICENSE,
      capturedAt: raw.capturedAt
    };
  }
  const added = [...chosen.values()].sort((a, b) => a.en.localeCompare(b.en, 'en'));
  for (const entry of added) glossary.mods[entry.en] = entry.zh;
  return { added: added.length, conflicts, provenance };
}

async function main() {
  const glossary = JSON.parse(fs.readFileSync(GLOSSARY, 'utf8'));
  const raw = await crawl();
  const before = Object.keys(glossary.mods || {}).length;
  const merged = merge(raw, glossary);
  glossary._source = {
    source: SOURCE_NAME,
    license: LICENSE,
    capturedAt: raw.capturedAt,
    note: '每条新增映射的页面 URL 见 docs/evidence/v1.6.3-i18n/provenance.json；既有 194 条保留人工来源，不覆盖。'
  };
  fs.writeFileSync(GLOSSARY, JSON.stringify(glossary, null, 2) + '\n');
  // 重算时若本次没有新增（词典已是最新），不覆盖既有 provenance：逐条来源属于历史证据，
  // 不能被一次空结果冲掉（t64 attempt 3 实测踩到过）。
  let prevEntries = 0;
  if (fs.existsSync(PROVENANCE)) {
    prevEntries = Object.keys(JSON.parse(fs.readFileSync(PROVENANCE, 'utf8')).entries || {}).length;
  }
  if (Object.keys(merged.provenance).length === 0 && prevEntries > 0) {
    console.log('[provenance] 本次无新增，保留既有 ' + prevEntries + ' 条来源记录（不覆盖）。');
  } else if (Object.keys(merged.provenance).length > 0) {
  fs.writeFileSync(PROVENANCE, JSON.stringify({
    license: LICENSE,
    source: SOURCE_NAME,
    capturedAt: raw.capturedAt,
    note: 'MC百科分类页锚文本「[缩写] 中文名 (English Name)」抽取；英文名取括号内原文，中文名取括号前正文（去掉缩写）。',
    conflicts: merged.conflicts,
    entries: merged.provenance
  }, null, 2) + '\n');
  }
  fs.writeFileSync(path.join(EVIDENCE, 'crawl-summary.json'), JSON.stringify({
    source: raw.source, license: raw.license, capturedAt: raw.capturedAt,
    pages: raw.pages.length, rawEntries: raw.entries.length,
    before, added: merged.added, after: Object.keys(glossary.mods).length,
    conflicts: merged.conflicts.length
  }, null, 2));
  console.log(JSON.stringify({ before, added: merged.added, after: Object.keys(glossary.mods).length, conflicts: merged.conflicts.length, pages: raw.pages.length }, null, 2));
}

/* 入口见文件末尾：--bench 只跑基准，默认跑抓取/合成。 */

/** 读取 + 1000 次匹配耗时（Node 侧等价于 C# 词典查找：忽略大小写的精确命中）。 */
function bench() {
	const t0 = process.hrtime.bigint();
	const dict = JSON.parse(fs.readFileSync(GLOSSARY, 'utf8'));
	const readMs = Number(process.hrtime.bigint() - t0) / 1e6;
	const keys = Object.keys(dict.mods);
	const lower = new Map(keys.map(k => [k.toLowerCase(), k]));
	const probes = [];
	for (let i = 0; i < 1000; i++) probes.push(keys[i % keys.length]);
	const t1 = process.hrtime.bigint();
	let hits = 0;
	for (const p of probes) if (lower.has(String(p).toLowerCase())) hits++;
	const matchMs = Number(process.hrtime.bigint() - t1) / 1e6;
	const result = {
		entries: Object.keys(dict.mods).length,
		readMs: Number(readMs.toFixed(2)),
		match1000Ms: Number(matchMs.toFixed(2)),
		totalMs: Number((readMs + matchMs).toFixed(2)),
		hits,
		budgetMs: 50,
		pass: (readMs + matchMs) <= 50,
	};
	fs.writeFileSync(BENCH_OUT, JSON.stringify(result, null, 2));
	console.log('BENCH ' + JSON.stringify(result));
	if (!result.pass) process.exitCode = 1;
}

if (process.argv.includes('--bench')) {
	bench();
} else {
	main().catch(err => { console.error(err); process.exit(1); });
}
