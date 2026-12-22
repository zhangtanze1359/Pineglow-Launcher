'use strict';
/*
 * v15-acceptance-gates.test.cjs —— #21 自动验收门自身的正例/反例行为测试。
 * - 静态门接线（scripts/gates.cjs 的 v15 门）与阈值来源（scripts/v15-gate-thresholds.json）
 * - V1/V2/TOK/BACKDROP/ICON/INV 的判别力：合规通过；脚本/CSS 超预算、入口缺失、约束违规必须 FAIL；恢复后 PASS
 * - 运行时评估器（scripts/v15-gate-eval.mjs）合成 Phase 1 正例/反例：合规全 PASS；越界必须 FAIL
 * 真实测量与当前基线结果由 docs/evidence/v15/gate-automation/ 保存；本测试不修改仓库文件。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const GATES = require('../../scripts/gates.cjs');
const V15 = require('../../scripts/v15-acceptance-gates.cjs');
const TH = require('../../scripts/v15-gate-thresholds.json');
const ROOT = path.resolve(__dirname, '..', '..');
const clone = (v) => JSON.parse(JSON.stringify(v));

const goodConstraints = {
  TOK: { pass: true, detail: 'tokens=66 (≥60)' },
  BACKDROP: { pass: true, detail: 'decls=0 (≤0)' },
  ICON: { pass: true, detail: 'exit=0' },
  INV: { pass: true, detail: 'exit=0' },
};

test('G21-1 静态门已接入 gates.cjs（v15 必跑）且阈值来自单一配置、当前工作树全 PASS', () => {
  const gate = GATES.GATES.find((g) => g.id === 'v15');
  assert.ok(gate, 'gates.cjs 必须包含 v15 门项');
  assert.equal(gate.required, true, 'v15 门必须是 required');
  assert.ok(gate.args.some((a) => a.endsWith('v15-acceptance-gates.cjs')), 'v15 门调用 v15-acceptance-gates.cjs');
  assert.ok(gate.args.includes('--static'), 'v15 门运行静态验收门');
  assert.ok(gate.summary instanceof RegExp && gate.summary.test('[v15] summary'));

  // 阈值与实际 v2 契约同步（t34：staticCssBytes 407159→76800、backdropDeclsMax 6→0、tokensMin 167→60），且 gate-eval 读取同一文件
  assert.equal(TH.thresholds.tScriptBytes, 1000000);
  assert.equal(TH.thresholds.staticTotalBytes, 2124749);
  assert.equal(TH.thresholds.staticCssBytes, 76800);
  assert.equal(TH.thresholds.staticImageBytes, 46544);
  assert.equal(TH.thresholds.threeBytes, 682834);
  assert.equal(TH.thresholds.backdropDeclsMax, 0);
  assert.equal(TH.thresholds.tokensMin, 60);
  assert.deepEqual(TH.staticGate.constraintPaths.cssFiles, ['v2-tokens.css', 'v2-shell.css', 'v2-components.css', 'v2-views.css']);
  assert.ok(TH.v2ContractSync && Array.isArray(TH.v2ContractSync.changes) && TH.v2ContractSync.changes.length >= 4, 'v2 契约变更必须显式记录');
  const evalSrc = fs.readFileSync(path.join(ROOT, 'scripts', 'v15-gate-eval.mjs'), 'utf8');
  assert.match(evalSrc, /v15-gate-thresholds\.json/, 'gate-eval 必须从阈值配置读取');
  assert.doesNotMatch(evalSrc, /const B = \{\s*\n\s*staticScriptBytes:\s*1671046/, '阈值不得继续硬编码在 gate-eval');
  assert.match(TH.approval.runtimeBaseline, /Human|#22|过期/, '旧 N1/N2 基线必须标明待 Human 批准/基线刷新');

  const r = V15.runStaticGate(ROOT);
  assert.deepEqual(r.results.map((x) => x.id), ['V1', 'V2', 'TOK', 'BACKDROP', 'ICON', 'INV']);
  assert.equal(r.failed, 0, '当前工作树静态验收门必须全 PASS：' + JSON.stringify(r.results.filter((x) => !x.pass)));
  assert.equal(r.total, 6);
});

test('G21-2 静态门判别力：V1/V2/约束违规必须 FAIL，恢复后 PASS', () => {
  const baseEntry = V15.collectEntryAudit(ROOT);
  const positive = V15.evaluateStatic({ entry: baseEntry, constraints: goodConstraints });
  assert.equal(positive.pass, true, '合规快照必须全 PASS');
  assert.equal(positive.total, 6);

  // 反例 1：脚本超预算 → V1 FAIL，其余 V1 外仍可独立判定
  const overScript = clone(baseEntry);
  overScript.totals.scriptBytes = TH.thresholds.tScriptBytes + 1;
  const r1 = V15.evaluateStatic({ entry: overScript, constraints: goodConstraints });
  assert.equal(r1.pass, false);
  assert.equal(r1.results.find((x) => x.id === 'V1').pass, false, '脚本超 1 B 必须让 V1 FAIL');
  assert.equal(V15.evaluateStatic({ entry: baseEntry, constraints: goodConstraints }).pass, true, '恢复后必须 PASS');

  // 反例 2：CSS 超预算 → V2 FAIL
  const overCss = clone(baseEntry);
  overCss.totals.byKind.css.rawBytes = TH.thresholds.staticCssBytes + 1;
  const r2 = V15.evaluateStatic({ entry: overCss, constraints: goodConstraints });
  assert.equal(r2.results.find((x) => x.id === 'V2').pass, false, 'CSS 超 1 B 必须让 V2 FAIL');

  // 反例 3：入口资源缺失 → V2 FAIL
  const missing = clone(baseEntry);
  missing.totals.missingEntryFiles = ['assets/app-icon.png'];
  const r3 = V15.evaluateStatic({ entry: missing, constraints: goodConstraints });
  assert.equal(r3.results.find((x) => x.id === 'V2').pass, false, '入口资源缺失必须让 V2 FAIL');

  // 反例 4：约束违反（TOK 不足 / BACKDROP 超限 / ICON 失败 / INV 不一致）→ 各自 FAIL
  const badConstraints = {
    TOK: { pass: false, detail: 'tokens=59 (<60)' },
    BACKDROP: { pass: false, detail: 'decls=1 (>0)' },
    ICON: { pass: false, detail: 'simulated fail' },
    INV: { pass: false, detail: 'simulated mismatch' },
  };
  const r4 = V15.evaluateStatic({ entry: baseEntry, constraints: badConstraints });
  for (const id of ['TOK', 'BACKDROP', 'ICON', 'INV']) assert.equal(r4.results.find((x) => x.id === id).pass, false, `${id} 反例必须 FAIL`);
  assert.equal(V15.evaluateStatic({ entry: baseEntry, constraints: goodConstraints }).pass, true, '约束恢复后必须 PASS');

  // CLI 自检（临时副本里真实改文件再恢复）必须 9/9 通过
  const st = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'v15-acceptance-gates.cjs'), '--selftest'], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  assert.equal(st.status, 0, st.stdout + st.stderr);
  assert.match(st.stdout, /negative script overflow → V1 FAIL/);
  assert.match(st.stdout, /negative CSS overflow → V2 FAIL/);
  assert.match(st.stdout, /\[selftest\] summary 9\/9 PASS, 0 FAIL/);
});

function runtimeFixture() {
  const viewOrder = ['skins', 'downloads', 'content', 'playtime', 'settings', 'installations'];
  const zeroErrors = { pageErrors: 0, unhandledRejections: 0, consoleErrorsPage: 0, cdpExceptions: 0, cdpConsoleErrors: 0, cdpLogErrors: 0, networkLoadingFailed: 0, httpErrors4xx5xx: 0 };
  const a11y = { duplicateIds: [], imgNoAltCount: 0, unlabeledFieldsCount: 0, htmlLang: 'zh-CN', unnamedInteractive: [], unnamedInteractiveCount: 0, navActiveAriaMismatch: false };
  const runs = Array.from({ length: 5 }, (_, i) => ({
    run: i + 1,
    cold: {
      volume: {
        threeResourceBytes: 0, scriptResourceBytes: 900000, byInitiator: { link: { encoded: 400000 } }, scriptNonZeroDistinct: 19,
        serverCountsByPath: { '/api/state': 1, '/api/stats': 1, '/api/downloads': 1, '/api/instances': 0, '/assets/app-icon.png': 1 },
        serverRequestCount: 30, fetchEntries: 5,
      },
      dom: { elements: 200, styleRules: 2000, backdropNodes: 4, animatedInfinite: 0, skeletonNodes: 0, canvasCount: 0 },
      longtasks: { count: 0, totalMs: 0 },
      a11y: clone(a11y),
    },
    viewSwitch: {
      finalDom: { elements: 500, styleRules: 2000, backdropNodes: 4, animatedInfinite: 0 },
      views: viewOrder.map((nav) => ({ nav, hidden: false, len: 100, ms: 20 })),
      a11y: clone(a11y),
    },
  }));
  const runtime = {
    meta: { runs: 5, viewOrder, generatedAt: '2026-12-16T00:00:00.000Z', git: { head: 'fixture' }, root: 'fixture' },
    exitCode: 0, fatal: null,
    summary: {
      runsCompleted: 5,
      timing: {
        dclMs: { median: 120 }, fcpMs: { median: 150 }, loadMs: { median: 160 }, taskDurationS: { median: 0.1 },
        viewSwitchMs: { skins: { median: 40 }, downloads: { median: 20 }, content: { median: 20 }, playtime: { median: 20 }, settings: { median: 30 }, installations: { median: 30 } },
      },
      errors: { cold: zeroErrors, viewSwitch: zeroErrors },
      harness: { allBrowserExited: true, allProfilesCleaned: true },
    },
    runs,
  };
  const stat = {
    totals: { scriptBytes: 900000, rawBytes: 1000000, byKind: { css: { rawBytes: 72692 }, image: { rawBytes: 0 } }, missingEntryFiles: [] },
    threePieces: { allInEntry: false, totalRawBytes: 682834 },
  };
  const existing = {
    failed: [], missingRequired: [],
    results: [
      { id: 'inventory', status: 'PASS', exitCode: 0, count: 800 },
      { id: 'css-tokens', status: 'PASS', exitCode: 0, count: 200 },
      { id: 'closure', status: 'PASS', exitCode: 0 },
    ],
  };
  return { runtime, stat, existing };
}

test('G21-3 运行时评估器判别力：Phase 1 合成正例全 PASS，脚本/节点/耗时违规 FAIL，恢复后 PASS', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v15-gate-eval-test-'));
  const { runtime, stat, existing } = runtimeFixture();
  try {
    const rFile = path.join(dir, 'runtime.json');
    const sFile = path.join(dir, 'static.json');
    const eFile = path.join(dir, 'existing.json');
    fs.writeFileSync(eFile, JSON.stringify(existing), 'utf8');
    const runEval = (rt, st) => {
      fs.writeFileSync(rFile, JSON.stringify(rt), 'utf8');
      fs.writeFileSync(sFile, JSON.stringify(st), 'utf8');
      return spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'v15-gate-eval.mjs'), '--runtime', rFile, '--static', sFile, '--existing-gates', eFile, '--phase', '1'], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
    };

    // 正例：没有 E2 以外的硬门失败
    let r = runEval(runtime, stat);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /合计: 10\/10 PASS, 0 FAIL/);

    // 反例 A：静态脚本超 1,000,000 → V1 FAIL，恢复后 PASS
    const stOver = clone(stat);
    stOver.totals.scriptBytes = TH.thresholds.tScriptBytes + 1;
    r = runEval(runtime, stOver);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /FAIL\s+V1\s/);
    assert.match(r.stdout, /合计: 9\/10 PASS, 1 FAIL/);
    r = runEval(runtime, stat);
    assert.equal(r.status, 0, '恢复静态脚本预算后必须 PASS');

    // 反例 B：冷启 DOM/样式规则/最终 DOM/TaskDuration 违规 → N1、N2、T1 同时 FAIL
    const rtOver = clone(runtime);
    for (const one of rtOver.runs) {
      one.cold.dom.elements = TH.thresholds.coldDom + 1;
      one.cold.dom.styleRules = TH.thresholds.styleRules + 1;
      one.viewSwitch.finalDom.elements = TH.thresholds.finalDom + 1;
    }
    rtOver.summary.timing.taskDurationS.median = TH.thresholds.tTaskMedian + 0.01;
    r = runEval(rtOver, stat);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /FAIL\s+N1\s/);
    assert.match(r.stdout, /FAIL\s+N2\s/);
    assert.match(r.stdout, /FAIL\s+T1\s/);
    assert.match(r.stdout, /合计: 7\/10 PASS, 3 FAIL/);
    r = runEval(runtime, stat);
    assert.equal(r.status, 0, '恢复运行时快照后必须 PASS');

    // 反例 C：请求重复/three 运行时预算 → V1/V4 FAIL
    const rtReq = clone(runtime);
    for (const one of rtReq.runs) {
      one.cold.volume.threeResourceBytes = 1;
      one.cold.volume.serverCountsByPath['/api/state'] = 2;
    }
    r = runEval(rtReq, stat);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /FAIL\s+V1\s/);
    assert.match(r.stdout, /FAIL\s+V4\s/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('G21-4 基线修订后 N1/N2 阈值与来源一致，运行时门证据 10/10 通过（T1 硬目标未放宽）', () => {
  // 基线修订（Human 2026-12-16 指示）：N1/N2 新阈值来自 088c140 干净工作树 N=7 新测并留 2% 余量；
  // T1 硬目标与 V/E/A 系列阈值未放宽；当前运行时门必须 10/10 通过。
  const evidence = path.join(ROOT, 'docs', 'evidence', 'v15', 'runtime-gate-final', 'gate-eval-phase1.txt');
  if (fs.existsSync(evidence)) {
    const text = fs.readFileSync(evidence, 'utf8');
    assert.match(text, /合计: 10\/10 PASS, 0 FAIL/, '刷新后的运行时门必须 10/10 通过');
    assert.doesNotMatch(text, /FAIL\s+(N1|N2|T1)\s/, 'N1/N2 新基线与 T1 硬目标下不得再有未通过项');
  }
  const rev = TH.runtimeBaselineRevision;
  assert.ok(rev && /Human/.test(rev.approvedBy || '') && rev.runs === 7, '基线修订必须记录 Human 批准与 N=7 依据');
  assert.deepEqual(rev.measuredMax, { coldDom: 312, coldStyleRules: 2843, finalDom: 1039, finalStyleRules: 2843, coldBackdrop: 4, finalBackdrop: 4 });
  assert.deepEqual(rev.newThresholds, { coldDom: 320, styleRules: 2900, finalDom: 1060 });
  assert.equal(TH.thresholds.coldDom, 320);
  assert.equal(TH.thresholds.styleRules, 2900);
  assert.equal(TH.thresholds.finalDom, 1060);
  assert.equal(TH.thresholds.backdrop, 6);
  assert.equal(TH.thresholds.tTaskMedian, 0.15);
  // 纯 CLI 跑一次当前仓库，退出码由真实状态决定，但输出必须明确标明阈值来源
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'v15-acceptance-gates.cjs'), '--static'], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /\[v15-gates\] static .*thresholds=scripts\/v15-gate-thresholds\.json source=09-baseline-and-gates\.md §4/);
});
