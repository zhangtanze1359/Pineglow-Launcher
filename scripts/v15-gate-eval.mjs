#!/usr/bin/env node
// v1.5 验收门评估器（T-106 gate-eval 落地版；只读、零依赖）。阈值来自 ./v15-gate-thresholds.json。
// 读取 measure.mjs 的 runtime-raw.json + static-audit.mjs 的 static-out.json（可选 existing-gates.json），
// 按 09-baseline-and-gates.md §4 的阈值逐门评估；--phase 0 = 基线回归门（当前代码必须全过）；
// --phase 1 = 目标门（T-105 PF-01..12 落地后启用；基线代码预期不全过）。
// 用法：node gate-eval.mjs --runtime runtime-raw.json --static static-out.json [--existing-gates existing-gates.json] [--phase 0|1] [--out result.txt]
import fs from 'node:fs';

function parseArgs(argv) {
  const out = { runtime: null, static: null, existingGates: null, phase: 1, out: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--runtime') out.runtime = next();
    else if (a === '--static') out.static = next();
    else if (a === '--existing-gates') out.existingGates = next();
    else if (a === '--phase') out.phase = Number(next());
    else if (a === '--out') out.out = next();
    else if (a === '--help' || a === '-h') { console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(0, 8).join('\n')); process.exit(0); }
    else throw new Error('未知参数: ' + a);
  }
  if (out.phase !== 0 && out.phase !== 1) throw new Error('--phase 只能是 0 或 1');
  if (!out.runtime || !out.static) throw new Error('需要 --runtime 与 --static');
  return out;
}
const args = parseArgs(process.argv.slice(2));
const runtime = JSON.parse(fs.readFileSync(args.runtime, 'utf8'));
const stat = JSON.parse(fs.readFileSync(args.static, 'utf8'));
const existing = args.existingGates && fs.existsSync(args.existingGates) ? JSON.parse(fs.readFileSync(args.existingGates, 'utf8')) : null;
const phase = args.phase;
const runs = runtime.runs || [];
const sum = runtime.summary || {};
const T = sum.timing || {};
const maxOf = (arr, fn) => Math.max(...arr.map(fn));
const results = [];
function gate(id, item, pass, detail) { results.push({ id, item, pass: !!pass, detail }); }

/* 阈值唯一来源：scripts/v15-gate-thresholds.json（来源 09-baseline-and-gates.md §4；阈值变更需走 T-107/Human 批准与 #22 基线刷新）。 */
const CONFIG = JSON.parse(fs.readFileSync(new URL('./v15-gate-thresholds.json', import.meta.url), 'utf8'));
const B = CONFIG.thresholds;
const R = (v) => (v === null || v === undefined ? 'null' : v);

/* V1 静态入口脚本预算 */
{
  const s = stat.totals, tp = stat.threePieces;
  if (phase === 0) {
    const pass = s.scriptBytes <= B.staticScriptBytes && s.scriptCount <= B.staticScriptCount && tp.totalRawBytes <= B.threeBytes && tp.allInEntry && tp.allDefer && stat.files.jsOnDisk.jsNotInEntry.length === 0;
    gate('V1', '静态入口脚本预算（Phase 0 冻结 / Phase 1 ≤1,000,000 B 且 three 首屏 0 B）', pass, `scriptBytes=${s.scriptBytes} (≤${B.staticScriptBytes}), scripts=${s.scriptCount} (≤${B.staticScriptCount}), three=${tp.totalRawBytes} (≤${B.threeBytes}), threeInEntry=${tp.allInEntry}/defer=${tp.allDefer}, jsNotInEntry=${stat.files.jsOnDisk.jsNotInEntry.length}`);
  } else {
    const maxThree = runs.length ? maxOf(runs, r => r.cold.volume.threeResourceBytes) : null;
    const pass = s.scriptBytes <= B.tScriptBytes && s.scriptBytes <= B.staticScriptBytes && maxThree === 0;
    gate('V1', '静态入口脚本预算（Phase 1 目标：≤1,000,000 B，three 首屏不加载）', pass, `scriptBytes=${s.scriptBytes} (目标 ≤${B.tScriptBytes}), maxRuntimeThreeBytes=${R(maxThree)} (=0), threeStillInEntry=${stat.threePieces.allInEntry}`);
  }
}
/* V2 静态入口总资源/分类预算 */
{
  const s = stat.totals;
  const pass = s.rawBytes <= B.staticTotalBytes && s.byKind.css.rawBytes <= B.staticCssBytes && s.byKind.image.rawBytes <= B.staticImageBytes && s.missingEntryFiles.length === 0;
  gate('V2', '静态入口总资源分类预算（不增长）', pass, `totalRaw=${s.rawBytes} (≤${B.staticTotalBytes}), cssRaw=${s.byKind.css.rawBytes} (≤${B.staticCssBytes}), imageRaw=${s.byKind.image.rawBytes} (≤${B.staticImageBytes}), missing=${s.missingEntryFiles.length}`);
}
if (phase === 0) {
  /* V3 运行时首屏资源字节（每轮取最大） */
  const maxScript = runs.length ? maxOf(runs, r => r.cold.volume.scriptResourceBytes) : null;
  const maxCss = runs.length ? maxOf(runs, r => r.cold.volume.byInitiator.link?.encoded || 0) : null;
  const maxThree = runs.length ? maxOf(runs, r => r.cold.volume.threeResourceBytes) : null;
  const maxScriptFiles = runs.length ? maxOf(runs, r => r.cold.volume.scriptNonZeroDistinct) : null;
  const pass = maxScript !== null && maxScript <= B.staticScriptBytes && maxCss <= B.staticCssBytes && maxThree <= B.threeBytes && maxScriptFiles <= B.staticScriptCount;
  gate('V3', '运行时首屏脚本/CSS/three 字节上限（基线冻结）', pass, `maxScriptBytes=${R(maxScript)} (≤${B.staticScriptBytes}), maxCssBytes=${R(maxCss)} (≤${B.staticCssBytes}), maxThreeBytes=${R(maxThree)} (≤${B.threeBytes}), maxScriptFiles=${R(maxScriptFiles)} (≤${B.staticScriptCount})`);
}
/* V4 请求数与重复端点 */
{
  let pass = runs.length > 0;
  const details = [];
  for (const r of runs) {
    const c = r.cold.volume.serverCountsByPath || {};
    const total = r.cold.volume.serverRequestCount;
    const state = c['/api/state'] || 0, stats = c['/api/stats'] || 0, downloads = c['/api/downloads'] || 0;
    const icon = c['/assets/app-icon.png'] || 0, instances = c['/api/instances'] || 0, fetch = r.cold.volume.fetchEntries;
    if (phase === 0) {
      if (!(total <= B.maxRequests && state <= B.maxStateStatsDownloads && stats <= B.maxStateStatsDownloads && downloads <= B.maxStateStatsDownloads && icon <= B.maxAppIcon && instances <= B.maxInstances && fetch <= B.maxFetch)) pass = false;
    } else {
      if (!(total <= B.tRequests && state === B.tDuplicateApi && stats === B.tDuplicateApi && downloads === B.tDuplicateApi && instances === B.tInstances && fetch <= B.maxFetch)) pass = false;
    }
    details.push(`r${r.run}:total=${total},state=${state},stats=${stats},downloads=${downloads},icon=${icon},instances=${instances},fetch=${fetch}`);
  }
  gate('V4', '首屏请求数与重复端点（Phase 0 ≤43 / Phase 1 state·stats·downloads 各 1 且 ≤39、instances 0）', pass, details.join(' | '));
}
/* N1 冷启 DOM / 样式 / 玻璃 / 动画 */
{
  const v = (fn) => (runs.length ? maxOf(runs, fn) : null);
  const dom = v(r => r.cold.dom.elements), rules = v(r => r.cold.dom.styleRules), bd = v(r => r.cold.dom.backdropNodes), inf = v(r => r.cold.dom.animatedInfinite), sk = v(r => r.cold.dom.skeletonNodes), cv = v(r => r.cold.dom.canvasCount);
  const pass = dom !== null && dom <= B.coldDom && rules <= B.styleRules && bd <= B.backdrop && inf === 0 && sk === 0 && cv === 0;
  gate('N1', `冷启 DOM/样式/玻璃/动画预算（≤${B.coldDom} / ≤${B.styleRules} / ≤${B.backdrop} / 0 / 0 / 0）`, pass, `maxElements=${R(dom)}, maxStyleRules=${R(rules)}, maxBackdrop=${R(bd)}, maxAnimatedInfinite=${R(inf)}, maxSkeletons=${R(sk)}, maxCanvas=${R(cv)}`);
}
/* N2 六视图切换后 DOM 累积 + 视图可达 */
{
  const v = (fn) => (runs.length ? maxOf(runs, fn) : null);
  const dom = v(r => r.viewSwitch.finalDom.elements), rules = v(r => r.viewSwitch.finalDom.styleRules), bd = v(r => r.viewSwitch.finalDom.backdropNodes), inf = v(r => r.viewSwitch.finalDom.animatedInfinite);
  let viewsOk = runs.length > 0;
  const bad = [];
  for (const r of runs) {
    const vs = r.viewSwitch.views || [];
    if (vs.length !== (runtime.meta.viewOrder || []).length) viewsOk = false;
    for (const vw of vs) if (!(vw.hidden === false && vw.len > 20 && typeof vw.ms === 'number')) { viewsOk = false; bad.push(`r${r.run}:${vw.nav}`); }
  }
  const pass = dom !== null && dom <= B.finalDom && rules <= B.styleRules && bd <= B.backdrop && inf === 0 && viewsOk;
  gate('N2', `六视图切换后 DOM 累积（≤${B.finalDom}）与视图可达`, pass, `maxFinalElements=${R(dom)}, maxFinalStyleRules=${R(rules)}, maxBackdrop=${R(bd)}, maxAnimatedInfinite=${R(inf)}, viewsOk=${viewsOk}${bad.length ? ', bad=' + bad.join(',') : ''}`);
}
/* T1 冷启耗时与长任务 */
{
  const dcl = T.dclMs?.median, fcp = T.fcpMs?.median, load = T.loadMs?.median, task = T.taskDurationS?.median;
  const ltCounts = runs.map(r => r.cold.longtasks.count), ltTotals = runs.map(r => r.cold.longtasks.totalMs);
  const maxLtCount = runs.length ? Math.max(...ltCounts) : null, maxLtTotal = runs.length ? Math.max(...ltTotals) : null;
  if (phase === 0) {
    const pass = dcl !== undefined && dcl <= B.dclMedian && fcp !== undefined && fcp <= B.fcpMedian && load !== undefined && load <= B.loadMedian && task !== undefined && task <= B.taskMedian && maxLtCount <= B.longtaskMaxRuns && maxLtTotal <= B.longtaskMaxTotalMs;
    gate('T1', '冷启耗时（中位数）与长任务（Phase 0 ≤285 / ≤288 / ≤294 ms / ≤0.36 s；长任务单轮 ≤1 次且 ≤100 ms）', pass, `dclMedian=${R(dcl)}, fcpMedian=${R(fcp)}, loadMedian=${R(load)}, taskMedian=${R(task)}, maxLtCount=${R(maxLtCount)}, maxLtTotalMs=${R(maxLtTotal)}`);
  } else {
    const pass = dcl !== undefined && dcl <= B.tDclMedian && fcp !== undefined && fcp <= B.tFcpMedian && task !== undefined && task <= B.tTaskMedian && maxLtCount === 0;
    gate('T1', '冷启耗时（中位数）与长任务（Phase 1 目标：DCL ≤150 / FCP ≤180 ms / TaskDuration ≤0.15 s / 长任务全 0）', pass, `dclMedian=${R(dcl)} (≤${B.tDclMedian}), fcpMedian=${R(fcp)} (≤${B.tFcpMedian}), taskMedian=${R(task)} (≤${B.tTaskMedian}), maxLtCount=${R(maxLtCount)} (=0)`);
  }
}
/* T2 视图切换耗时 */
{
  const vw = T.viewSwitchMs || {};
  const parts = [], bad = [];
  for (const nav of Object.keys(B.views)) {
    const m = vw[nav]?.median;
    const lim = phase === 0 ? B.views[nav] : (nav === 'skins' ? B.tSkins : Math.min(B.views[nav], 100));
    parts.push(`${nav}=${R(m)}(≤${lim})`);
    if (!(typeof m === 'number' && m <= lim)) bad.push(nav);
  }
  gate('T2', '六视图切换耗时中位数（Phase 0 基线×1.5 上限 / Phase 1 skins ≤200 且其余保持更严阈值）', bad.length === 0, parts.join(', ') + (bad.length ? ' | FAIL: ' + bad.join(',') : ''));
}
/* E1 运行时错误与稳定性 */
{
  const keys = ['pageErrors', 'unhandledRejections', 'consoleErrorsPage', 'cdpExceptions', 'cdpConsoleErrors', 'cdpLogErrors', 'networkLoadingFailed', 'httpErrors4xx5xx'];
  const cold = sum.errors?.cold || {}, view = sum.errors?.viewSwitch || {};
  const bad = [];
  for (const k of keys) if ((cold[k] || 0) !== 0) bad.push('cold.' + k + '=' + cold[k]);
  for (const k of keys) if ((view[k] || 0) !== 0) bad.push('view.' + k + '=' + view[k]);
  const harnessOk = sum.harness && sum.harness.allBrowserExited === true && sum.harness.allProfilesCleaned === true && sum.runsCompleted === runtime.meta.runs && runtime.meta.runs >= 5 && runtime.fatal === null && runtime.exitCode === 0;
  if (!harnessOk) bad.push(`harness(runs=${sum.runsCompleted}/${runtime.meta.runs}, exit=${runtime.exitCode}, fatal=${runtime.fatal ? 'yes' : 'no'}, exited=${sum.harness?.allBrowserExited}, cleaned=${sum.harness?.allProfilesCleaned})`);
  gate('E1', '运行时错误全 0 且测量自检通过（console.error/异常/rejection/失败请求/HTTP≥400；N≥5、exit 0、清理完成）', bad.length === 0, bad.length ? bad.join(', ') : `N=${sum.runsCompleted}, cold=0/0, viewSwitch=0/0, harness=OK`);
}
/* A1 可访问性静态 DOM 不变量与目标 */
{
  const bad = [];
  for (const r of runs) {
    for (const [p, a] of [['cold', r.cold.a11y], ['view', r.viewSwitch.a11y]]) {
      if ((a.duplicateIds || []).length !== 0) bad.push(`${p}.r${r.run}:duplicateIds`);
      if (a.imgNoAltCount !== 0) bad.push(`${p}.r${r.run}:imgNoAlt=${a.imgNoAltCount}`);
      if (a.unlabeledFieldsCount !== 0) bad.push(`${p}.r${r.run}:unlabeledFields=${a.unlabeledFieldsCount}`);
      if (!a.htmlLang) bad.push(`${p}.r${r.run}:htmlLang`);
      const un = a.unnamedInteractive || [];
      if (phase === 0) {
        if (a.unnamedInteractiveCount > 1 || un.length !== a.unnamedInteractiveCount || un.some(x => !String(x).includes('pg-island-pill'))) bad.push(`${p}.r${r.run}:unnamed=${JSON.stringify(un)}`);
      } else if (a.unnamedInteractiveCount !== 0) bad.push(`${p}.r${r.run}:unnamed=${JSON.stringify(un)}`);
    }
    if (r.viewSwitch.a11y.navActiveAriaMismatch !== false) bad.push(`view.r${r.run}:navActiveAriaMismatch`);
    if (phase === 1 && r.cold.a11y.navActiveAriaMismatch !== false) bad.push(`cold.r${r.run}:navActiveAriaMismatch`);
  }
  gate('A1', '可访问性静态不变量（0 重复 id/无 alt 图/无标签字段；Phase 0 无名控件 ≤1 且仅 pg-island-pill、视图后 aria-current 同步；Phase 1 无名控件 0 且冷启也同步）', bad.length === 0, bad.length ? bad.slice(0, 8).join(', ') : 'all runs OK');
}
/* E2 现有门槛（可选输入） */
if (existing) {
  const results0 = existing.results || [];
  const byId = Object.fromEntries(results0.map(r => [r.id, r]));
  const inv = byId.inventory, css = byId['css-tokens'], clo = byId.closure;
  const pass = results0.length >= 3 && results0.every(r => r.status === 'PASS' && r.exitCode === 0) && inv && inv.count >= B.e2InventoryMin && css && css.count >= B.e2TokensMin && clo && clo.status === 'PASS' && (existing.failed || []).length === 0 && (existing.missingRequired || []).length === 0;
  gate('E2', `现有门槛不回归（inventory ≥${B.e2InventoryMin} 通过且 0 失败、CSS token ≥${B.e2TokensMin}、closure PASS、exit 0）`, pass, `inventory=${inv?.status}/${inv?.count}, css-tokens=${css?.status}/${css?.count}, closure=${clo?.status}, failed=${JSON.stringify(existing.failed || [])}, missingRequired=${JSON.stringify(existing.missingRequired || [])}`);
}

const lines = [];
lines.push(`v1.5 验收门评估（scripts/v15-gate-eval.mjs，阈值=scripts/v15-gate-thresholds.json）  phase=${phase}  runtime=${args.runtime}  static=${args.static}  existing=${args.existingGates || '(未提供，E2 跳过)'}`);
lines.push(`runtime: commit=${runtime.meta.git?.head} root=${runtime.meta.root} runs=${sum.runsCompleted}/${runtime.meta.runs} generatedAt=${runtime.meta.generatedAt}`); lines.push(`阈值来源: ${CONFIG.source}；待批/过期项: ${CONFIG.approval.runtimeBaseline}`);
let failed = 0;
for (const r of results) {
  if (!r.pass) failed++;
  lines.push(`${r.pass ? 'PASS' : 'FAIL'}  ${r.id.padEnd(3)} ${r.item}`);
  lines.push(`      实测: ${r.detail}`);
}
lines.push(`合计: ${results.filter(r => r.pass).length}/${results.length} PASS, ${failed} FAIL`);
const text = lines.join('\n') + '\n';
if (args.out) fs.writeFileSync(args.out, text, 'utf8');
process.stdout.write(text);
process.exit(failed === 0 ? 0 : 1);
