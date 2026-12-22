#!/usr/bin/env node
/*
 * v15-acceptance-gates.cjs —— v1.5 自动验收门（静态部分，已接入 scripts/gates.cjs 的 `v15` 门）
 *
 * 覆盖（阈值来源：scripts/v15-gate-thresholds.json，引用 09-baseline-and-gates.md §4.2；t34 同步至 v2 静态口径，详见 v2ContractSync）：
 *   V1  入口静态脚本预算：Phase 1 ≤1,000,000 B、three 三件套不进入入口（懒加载）且文件仍存在、脚本数 ≤23
 *   V2  入口静态总资源/CSS/图片预算与缺失资源（总 ≤2,124,749 / CSS ≤76,800 [t34 v2 收紧] / image ≤46,544 / missing 0）
 *   TOK     CSS token 审计（复用 scripts/check-css-tokens.cjs，token ≥ tokensMin [t34 v2: 60]）
 *   BACKDROP backdrop-filter 声明数 ≤ backdropDeclsMax（t34 v2 收紧至 0；若 >0 则仍要求 @supports not / data-glass="off" 回退）
 *   ICON    复用既有 ui-icons-guard.test.cjs（不复制/不弱化断言）
 *   INV     复用 scripts/run-inventory-tests.cjs --check（测试清单双向一致）
 *
 * 运行时门（V1 运行时 three=0、V4、N1/N2、T1/T2、E1、A1、E2）由 scripts/v15-gate-eval.mjs
 * 读取 docs/evidence 的 runtime-raw.json + static-out.json 评估；需要 Edge 7 轮测量，不纳入快速
 * gates.cjs（用法见 scripts/V15_GATES.md）。旧 N1/N2 基线与 T1 Phase 1 目标如实失败，未经 Human
 * 批准不在此文件放宽。
 *
 * 用法：
 *   node scripts/v15-acceptance-gates.cjs --static [--root <dir>] [--out <file>]
 *   node scripts/v15-acceptance-gates.cjs --selftest [--out <file>]
 * 判别力自检（--selftest）会在临时副本里故意把脚本/CSS 超预算与删入口资源，确认 V1/V2 FAIL，
 * 恢复后 PASS；不修改工作树。
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const CONFIG = JSON.parse(fs.readFileSync(path.join(__dirname, 'v15-gate-thresholds.json'), 'utf8'));
const TH = CONFIG.thresholds;
const SG = CONFIG.staticGate;

function parseArgs(argv) {
  const out = { static: false, selftest: false, root: ROOT, out: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--static') out.static = true;
    else if (a === '--selftest') out.selftest = true;
    else if (a === '--root') out.root = path.resolve(argv[++i]);
    else if (a === '--out') out.out = path.resolve(argv[++i]);
    else if (a === '--help' || a === '-h') {
      console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(0, 24).join('\n'));
      process.exit(0);
    } else throw new Error('未知参数: ' + a);
  }
  if (!out.static && !out.selftest) out.static = true;
  return out;
}

function safeRel(raw) {
  let rel = String(raw == null ? '' : raw).trim().replace(/\\/g, '/');
  if (!rel || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(rel)) return '';
  rel = rel.replace(/^\.?\//, '').split(/[?#]/)[0];
  if (!rel || rel.split('/').some(p => p === '' || p === '.' || p === '..')) return '';
  return rel;
}

/** 入口闭包（与 T-106 static-audit.mjs 的 V1/V2 口径一致；不读 lazy meta，不算未引用文件）。 */
function collectEntryAudit(root) {
  const uiRoot = path.join(root, 'ui');
  const html = fs.readFileSync(path.join(uiRoot, 'index.html'), 'utf8');
  const refs = new Set();

  for (const tag of html.match(/<link\b[^>]*>/gi) || []) {
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag);
    if (href) { const rel = safeRel(href[1]); if (rel) refs.add(rel); }
  }
  for (const tag of html.match(/<script\b[^>]*>/gi) || []) {
    const src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(tag);
    if (src) { const rel = safeRel(src[1]); if (rel) refs.add(rel); }
  }
  for (const tag of html.match(/<img\b[^>]*>/gi) || []) {
    const src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(tag);
    if (src) { const rel = safeRel(src[1]); if (rel) refs.add(rel); }
  }

  const files = [];
  const missingEntryFiles = [];
  const byKind = { css: { files: 0, rawBytes: 0 }, js: { files: 0, rawBytes: 0 }, image: { files: 0, rawBytes: 0 }, other: { files: 0, rawBytes: 0 } };
  let rawBytes = 0, scriptBytes = 0, scriptCount = 0, cssBytes = 0, imageBytes = 0;
  for (const rel of [...refs].sort()) {
    const full = path.join(uiRoot, rel);
    let exists = false, bytes = 0;
    try { if (fs.statSync(full).isFile()) { exists = true; bytes = fs.statSync(full).size; } } catch (e) { /* missing */ }
    const ext = path.extname(rel).toLowerCase();
    const kind = ext === '.css' ? 'css' : ext === '.js' ? 'js' : ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.ico'].includes(ext) ? 'image' : 'other';
    files.push({ rel, kind, exists, rawBytes: bytes });
    if (!exists) { missingEntryFiles.push(rel); continue; }
    rawBytes += bytes; byKind[kind].files++; byKind[kind].rawBytes += bytes;
    if (kind === 'css') cssBytes += bytes;
    else if (kind === 'js') { scriptBytes += bytes; scriptCount++; }
    else if (kind === 'image') imageBytes += bytes;
  }

  const threeFiles = (SG.lazyScripts || []).map(rel => {
    const full = path.join(uiRoot, rel);
    let exists = false, bytes = 0;
    try { if (fs.statSync(full).isFile()) { exists = true; bytes = fs.statSync(full).size; } } catch (e) { /* missing */ }
    return { rel, exists, rawBytes: bytes, referencedInEntry: refs.has(rel) };
  });
  const threePieces = {
    files: threeFiles,
    totalRawBytes: threeFiles.reduce((n, f) => n + (f.exists ? f.rawBytes : 0), 0),
    allInEntry: threeFiles.length > 0 && threeFiles.every(f => f.referencedInEntry),
    allExisting: threeFiles.every(f => f.exists),
  };

  return {
    meta: { root, entryHtml: 'ui/index.html', generatedAt: new Date().toISOString() },
    totals: {
      uniqueEntryFiles: refs.size,
      missingEntryFiles,
      rawBytes,
      byKind,
      scriptCount, scriptBytes, cssBytes, imageBytes,
      imageCount: byKind.image.files,
    },
    threePieces,
    files: { entries: files },
    lazy: { rels: [...(SG.lazyScripts || [])] },
  };
}

/** 运行既有约束（以子进程复用已验收脚本/测试，不重写断言）。 */
function runConstraintChecks(root) {
  const out = {};
  const run = (args, timeout = 180000) => spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', timeout, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  // TOK
  {
    const script = path.join(root, SG.constraintPaths.tokensScript);
    const r = run([script]);
    const text = (r.stdout || '') + (r.stderr || '');
    const m = /(\d+)\s*个 token/.exec(text);
    const count = m ? Number(m[1]) : null;
    out.TOK = {
      pass: r.status === 0 && count !== null && count >= TH.tokensMin,
      detail: `exit=${r.status}, tokens=${count === null ? 'unknown' : count} (≥${TH.tokensMin})`,
    };
  }
  // BACKDROP（t34 契约变更：cssDir 切至 ui/v2 四表；backdropDeclsMax=0 时要求零声明且免查 v1 玻璃回退）
  {
    const cssBase = path.join(root, SG.constraintPaths.cssDir || path.join('ui', 'css'));
    let css = '', missing = [];
    for (const rel of SG.constraintPaths.cssFiles) {
      const f = path.join(cssBase, rel);
      if (fs.existsSync(f)) css += fs.readFileSync(f, 'utf8'); else missing.push(rel);
    }
    const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const decls = (stripped.match(/backdrop-filter\s*:/g) || []).length;
    const supports = /@supports\s+not\s*\(backdrop-filter/.test(stripped);
    const dataGlassOff = /\[data-glass=["']?off["']?\]/.test(stripped);
    const requireFallback = TH.backdropDeclsMax > 0;
    const pass = missing.length === 0 && decls <= TH.backdropDeclsMax && (!requireFallback || (supports && dataGlassOff));
    out.BACKDROP = {
      pass,
      detail: `decls=${decls} (≤${TH.backdropDeclsMax})${requireFallback ? `, supportsFallback=${supports}, dataGlassOff=${dataGlassOff}` : ', v2ZeroBackdrop=true'}${missing.length ? ', missing=' + missing.join(',') : ''}`,
    };
  }
  // ICON（既有守卫测试原样执行）
  {
    const test = path.join(root, SG.constraintPaths.iconGuardTest);
    const r = run(['--test', test]);
    const text = (r.stdout || '') + (r.stderr || '');
    const pm = /ℹ pass\s*(\d+)/.exec(text);
    const fm = /ℹ fail\s*(\d+)/.exec(text);
    const parsedFail = fm ? Number(fm[1]) : 0;
    out.ICON = {
      pass: r.status === 0 && parsedFail === 0,
      detail: `ui-icons-guard.test.cjs exit=${r.status}, pass=${pm ? pm[1] : 'n/a (nested reporter)'}, fail=${fm ? fm[1] : 'n/a'}`,
    };
  }
  // INV（清单双向一致）
  {
    const script = path.join(root, SG.constraintPaths.inventoryScript);
    const r = run([script, '--check']);
    const text = (r.stdout || '') + (r.stderr || '');
    const m = /node 测试\s*(\d+)\s*个/.exec(text);
    out.INV = {
      pass: r.status === 0 && /清单校验通过/.test(text),
      detail: `run-inventory-tests --check exit=${r.status}, nodeTests=${m ? m[1] : '?'}`,
    };
  }
  return out;
}

function evaluateStatic(snapshot, config = CONFIG) {
  const t = snapshot.entry.totals;
  const tp = snapshot.entry.threePieces;
  const results = [];
  const gate = (id, item, pass, detail) => results.push({ id, item, pass: !!pass, detail });

  gate('V1', `入口静态脚本预算（Phase 1：≤${config.thresholds.tScriptBytes} B、three 不进入入口、脚本数≤${config.thresholds.staticScriptCount}）`,
    t.scriptBytes <= config.thresholds.tScriptBytes &&
    t.scriptCount <= config.thresholds.staticScriptCount &&
    tp.allInEntry === false &&
    tp.files.every(f => f.exists) &&
    tp.totalRawBytes <= config.thresholds.threeBytes,
    `scriptBytes=${t.scriptBytes} (≤${config.thresholds.tScriptBytes}), scriptCount=${t.scriptCount} (≤${config.thresholds.staticScriptCount}), threeRaw=${tp.totalRawBytes} (≤${config.thresholds.threeBytes}), threeInEntry=${tp.allInEntry}, threeFilesExist=${tp.files.every(f => f.exists)}`);

  gate('V2', `入口静态总资源分类预算（总≤${config.thresholds.staticTotalBytes} / CSS≤${config.thresholds.staticCssBytes} / image≤${config.thresholds.staticImageBytes} / missing=0）`,
    t.rawBytes <= config.thresholds.staticTotalBytes &&
    t.byKind.css.rawBytes <= config.thresholds.staticCssBytes &&
    t.byKind.image.rawBytes <= config.thresholds.staticImageBytes &&
    t.missingEntryFiles.length === 0,
    `totalRaw=${t.rawBytes} (≤${config.thresholds.staticTotalBytes}), cssRaw=${t.byKind.css.rawBytes} (≤${config.thresholds.staticCssBytes}), imageRaw=${t.byKind.image.rawBytes} (≤${config.thresholds.staticImageBytes}), missing=${t.missingEntryFiles.length}${t.missingEntryFiles.length ? ' [' + t.missingEntryFiles.join(',') + ']' : ''}`);

  const c = snapshot.constraints;
  if (c) {
    gate('TOK', `CSS token 审计（复用 check-css-tokens.cjs，token ≥${config.thresholds.tokensMin}）`, c.TOK && c.TOK.pass, c.TOK ? c.TOK.detail : 'not run');
    const bdLabel = config.thresholds.backdropDeclsMax === 0
      ? 'v2 零 backdrop-filter（声明 =0）'
      : `backdrop-filter 声明 ≤${config.thresholds.backdropDeclsMax} 且保留 @supports not / data-glass="off" 回退`;
    gate('BACKDROP', bdLabel, c.BACKDROP && c.BACKDROP.pass, c.BACKDROP ? c.BACKDROP.detail : 'not run');
    gate('ICON', '既有图标守卫 ui-icons-guard.test.cjs 通过（唯一图标源/裸 svg 上限/无外部图标库）', c.ICON && c.ICON.pass, c.ICON ? c.ICON.detail : 'not run');
    gate('INV', '测试清单双向一致（复用 run-inventory-tests.cjs --check）', c.INV && c.INV.pass, c.INV ? c.INV.detail : 'not run');
  }
  const failed = results.filter(r => !r.pass).length;
  return { results, failed, total: results.length, pass: failed === 0 };
}

function formatResult(results, header) {
  const lines = [header];
  for (const r of results) lines.push(`[v15] ${r.id.padEnd(8)} ${r.pass ? 'PASS' : 'FAIL'} ${r.item}`);
  const failed = results.filter(r => !r.pass);
  for (const r of failed) lines.push(`[v15] FAIL ${r.id} 实测: ${r.detail}`);
  const passCount = results.length - failed.length;
  lines.push(`[v15] summary ${passCount}/${results.length} PASS, ${failed.length} FAIL`);
  return lines.join('\n') + '\n';
}

function runStaticGate(root, config = CONFIG) {
  const entry = collectEntryAudit(root);
  const constraints = runConstraintChecks(root);
  const evaluated = evaluateStatic({ entry, constraints }, config);
  return { ...evaluated, entry, constraints };
}

function selftest(root = ROOT, config = CONFIG, log = console.log) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v15-gates-selftest-'));
  const checks = [];
  const check = (name, ok, detail) => { checks.push({ name, ok: !!ok, detail }); log(`[selftest] ${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ': ' + detail : ''}`); };
  const audit = () => collectEntryAudit(tmp);
  const ev = () => evaluateStatic({ entry: audit(), constraints: null }, config);
  try {
    fs.cpSync(path.join(root, 'ui'), path.join(tmp, 'ui'), { recursive: true });

    // 正例
    let r = ev();
    check('positive baseline V1+V2 PASS', r.pass && r.results.every(x => x.pass), r.results.map(x => `${x.id}=${x.pass ? 'PASS' : 'FAIL'}`).join(', '));

    // 反例 A：脚本超预算（V1 必须 FAIL，恢复后 PASS）
    const audit0 = audit();
    const firstJs = audit0.files.entries.find(f => f.kind === 'js' && f.exists);
    const jsPath = path.join(tmp, 'ui', firstJs ? firstJs.rel : path.join('v2', 'v2-shell.js'));
    const jsOrig = fs.readFileSync(jsPath);
    const need = Math.max(1, config.thresholds.tScriptBytes - audit0.totals.scriptBytes + 1024);
    fs.appendFileSync(jsPath, `\n/* gate-selftest overflow ${'x'.repeat(need)} */\n`);
    r = ev();
    check('negative script overflow → V1 FAIL', r.results.find(x => x.id === 'V1').pass === false, `scriptBytes=${audit().totals.scriptBytes} > ${config.thresholds.tScriptBytes}`);
    fs.writeFileSync(jsPath, jsOrig);
    r = ev();
    check('restore after script overflow → V1 PASS', r.results.find(x => x.id === 'V1').pass === true, `scriptBytes=${audit().totals.scriptBytes} ≤ ${config.thresholds.tScriptBytes}`);

    // 反例 B：CSS 超预算（V2 必须 FAIL，恢复后 PASS）
    const firstCss = audit0.files.entries.find(f => f.kind === 'css' && f.exists);
    const cssPath = path.join(tmp, 'ui', firstCss ? firstCss.rel : path.join('v2', 'v2-views.css'));
    const cssOrig = fs.readFileSync(cssPath);
    const needCss = Math.max(1, config.thresholds.staticCssBytes - audit0.totals.byKind.css.rawBytes + 64);
    fs.appendFileSync(cssPath, `\n/* gate-selftest overflow ${'x'.repeat(needCss)} */\n`);
    r = ev();
    check('negative CSS overflow → V2 FAIL', r.results.find(x => x.id === 'V2').pass === false, `cssRaw=${audit().totals.byKind.css.rawBytes} > ${config.thresholds.staticCssBytes}`);
    fs.writeFileSync(cssPath, cssOrig);
    r = ev();
    check('restore after CSS overflow → V2 PASS', r.results.find(x => x.id === 'V2').pass === true, `cssRaw=${audit().totals.byKind.css.rawBytes} ≤ ${config.thresholds.staticCssBytes}`);

    // 反例 C：入口资源缺失（V2 必须 FAIL，恢复后 PASS）
    const missingTarget = audit0.files.entries.find(f => f.exists);
    const assetPath = path.join(tmp, 'ui', missingTarget ? missingTarget.rel : path.join('v2', 'v2-tokens.css'));
    const assetOrig = fs.readFileSync(assetPath);
    fs.rmSync(assetPath);
    r = ev();
    check('negative missing entry asset → V2 FAIL', r.results.find(x => x.id === 'V2').pass === false, `missing=${audit().totals.missingEntryFiles.join(',')}`);
    fs.writeFileSync(assetPath, assetOrig);
    r = ev();
    check('restore after missing asset → V2 PASS', r.results.find(x => x.id === 'V2').pass === true, `missing=${audit().totals.missingEntryFiles.length}`);

    // 约束反例（合成输入，不触碰仓库）：TOK 不足 / BACKDROP 超限 / ICON 失败 / INV 失败
    const baseEntry = audit();
    const badConstraints = {
      TOK: { pass: false, detail: `tokens=${config.thresholds.tokensMin - 1} (<${config.thresholds.tokensMin})` },
      BACKDROP: { pass: false, detail: `decls=${config.thresholds.backdropDeclsMax + 1} (>${config.thresholds.backdropDeclsMax})` },
      ICON: { pass: false, detail: 'simulated icon guard fail' },
      INV: { pass: false, detail: 'simulated inventory mismatch' },
    };
    const bad = evaluateStatic({ entry: baseEntry, constraints: badConstraints }, config);
    check('negative constraint fixtures → TOK/BACKDROP/ICON/INV FAIL', bad.results.filter(x => ['TOK', 'BACKDROP', 'ICON', 'INV'].includes(x.id)).every(x => x.pass === false), bad.results.filter(x => !x.pass).map(x => x.id).join(','));
    const goodConstraints = {
      TOK: { pass: true, detail: `tokens=66 (≥${config.thresholds.tokensMin})` },
      BACKDROP: { pass: true, detail: `decls=0 (≤${config.thresholds.backdropDeclsMax})` },
      ICON: { pass: true, detail: 'exit=0' },
      INV: { pass: true, detail: 'exit=0' },
    };
    const good = evaluateStatic({ entry: baseEntry, constraints: goodConstraints }, config);
    check('restore constraint fixtures → all PASS', good.pass, good.results.map(x => `${x.id}=${x.pass ? 'PASS' : 'FAIL'}`).join(','));
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
  const failed = checks.filter(c => !c.ok).length;
  log(`[selftest] summary ${checks.length - failed}/${checks.length} PASS, ${failed} FAIL`);
  return { pass: failed === 0, checks, failed, total: checks.length };
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.selftest) {
    const lines = [];
    const log = (s) => { lines.push(s); };
    const r = selftest(opts.root, CONFIG, log);
    const text = lines.join('\n') + '\n';
    if (opts.out) fs.writeFileSync(opts.out, text, 'utf8');
    process.stdout.write(text);
    process.exit(r.pass ? 0 : 1);
  }
  const r = runStaticGate(opts.root);
  const text = formatResult(r.results, `[v15-gates] static root=${opts.root} thresholds=${path.relative(ROOT, path.join(__dirname, 'v15-gate-thresholds.json')).replace(/\\/g, '/')} source=09-baseline-and-gates.md §4`);
  if (opts.out) fs.writeFileSync(opts.out, text + '\n' + r.results.map(x => `  ${x.id}: ${x.detail}`).join('\n') + '\n', 'utf8');
  process.stdout.write(text);
  process.exit(r.pass ? 0 : 1);
}

if (require.main === module) {
  try { main(); } catch (e) { console.error('[v15-gates] ERROR ' + (e && e.stack || e)); process.exit(2); }
}

module.exports = { CONFIG, THRESHOLDS: TH, collectEntryAudit, runConstraintChecks, evaluateStatic, runStaticGate, selftest, formatResult, parseArgs };
