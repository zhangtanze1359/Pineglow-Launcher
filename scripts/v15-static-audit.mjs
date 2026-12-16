#!/usr/bin/env node
// T-106 静态基线：入口闭包、资源体积（raw / gzip / brotli）、脚本清单与首屏必需性。
// 零依赖（Node >= 22）；只读 ui/ 与 index.html，不改业务代码。
// 用法：node static-audit.mjs --root <repo-root> [--out <json>] [--summary <txt>]
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

function parseArgs(argv) {
  const out = { root: process.cwd(), out: null, summary: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root') out.root = path.resolve(argv[++i]);
    else if (a === '--out') out.out = path.resolve(argv[++i]);
    else if (a === '--summary') out.summary = path.resolve(argv[++i]);
    else if (a === '--help' || a === '-h') { console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(0, 6).join('\n')); process.exit(0); }
    else throw new Error('未知参数: ' + a);
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const root = args.root;
const uiRoot = path.join(root, 'ui');
const indexPath = path.join(uiRoot, 'index.html');
const html = fs.readFileSync(indexPath, 'utf8');

const gzip = (buf) => zlib.gzipSync(buf, { level: 9 }).length;
const brotli = (buf) => zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 } }).length;

function fileInfo(rel) {
  const full = path.join(uiRoot, rel.replace(/^\.?\//, ''));
  if (!fs.existsSync(full)) return { rel, exists: false };
  const buf = fs.readFileSync(full);
  const ext = path.extname(full).toLowerCase();
  const kind = ext === '.css' ? 'css' : ext === '.js' ? 'js' : /\.(png|jpe?g|webp|svg|gif|ico)$/i.test(ext) ? 'image' : 'other';
  return { rel, exists: true, kind, rawBytes: buf.length, gzipBytes: gzip(buf), brotliBytes: brotli(buf) };
}
const sum = (arr, key) => arr.reduce((n, x) => n + (x[key] || 0), 0);

// 入口 HTML 的静态引用：与 T-109 analyze/probe 同口径（<link href> / <script src> / assets|vendor 引用）
const cssRefs = [...html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+\.css)"[^>]*>/g)].map(m => m[1]);
const linkHrefRefs = [...html.matchAll(/<link\b[^>]*href="([^"]+)"[^>]*>/g)].map(m => m[1]);
const scripts = [...html.matchAll(/<script\b([^>]*)src="([^"]+\.js)"([^>]*)>/g)].map((m, i) => ({ order: i + 1, src: m[2], defer: /\bdefer\b/.test(m[1] + m[3]), info: fileInfo(m[2]) }));
const otherAssetRefs = [...new Set([...html.matchAll(/(?:src|href)="((?:assets|vendor)\/[^"?#]+)"/g)].map(m => m[1]))].filter(r => !scripts.some(s => s.src === r) && !cssRefs.includes(r));
const cssFiles = cssRefs.map(fileInfo);
const scriptFiles = scripts.map(s => s.info);
const assetFiles = otherAssetRefs.map(fileInfo);
const uniqueEntry = new Map();
for (const f of [...cssFiles, ...scriptFiles, ...assetFiles]) if (f.exists && !uniqueEntry.has(f.rel)) uniqueEntry.set(f.rel, f);
const entryFiles = [...uniqueEntry.values()];

const deferScripts = scripts.filter(s => s.defer).map(s => s.src);
const syncScripts = scripts.filter(s => !s.defer).map(s => s.src);
const threePieces = ['vendor/three.min.js', 'js/skin3d-core.js', 'js/skin3d.js'];
const threePiecesPresent = threePieces.map(rel => {
  const f = fileInfo(rel);
  return { rel, exists: f.exists, rawBytes: f.rawBytes || 0, referencedInEntry: scripts.some(s => s.src === rel), defer: scripts.find(s => s.src === rel)?.defer ?? null };
});

// 磁盘上全部 ui/js/*.js（顶层，与 ui-script-order 测试口径一致：ui/js/*.js 与 vendor 分开）
const jsDir = path.join(uiRoot, 'js');
const diskJs = fs.readdirSync(jsDir).filter(f => f.endsWith('.js')).sort();
const inEntry = new Set(scripts.map(s => s.src.replace(/^\.?\//, '')));
const jsNotInEntry = diskJs.filter(f => !inEntry.has('js/' + f)).map(f => fileInfo('js/' + f));
const cssDir = path.join(uiRoot, 'css');
const diskCss = fs.readdirSync(cssDir).filter(f => f.endsWith('.css')).sort();
const cssNotInEntry = diskCss.filter(f => !cssRefs.includes('css/' + f)).map(f => fileInfo('css/' + f));

const inlineScriptTags = [...html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1].trim()).filter(Boolean);

const report = {
  meta: {
    generatedAt: new Date().toISOString(),
    root,
    indexHtml: { bytes: fs.statSync(indexPath).size, lines: html.split('\n').length },
    compression: 'gzip level=9, brotli quality=6 (与 T-109 analyze.mjs 同口径)',
  },
  entryHtml: {
    cssRefs,
    linkHrefRefs,
    scripts: scripts.map(s => ({ order: s.order, src: s.src, defer: s.defer, exists: s.info.exists, rawBytes: s.info.rawBytes || 0, gzipBytes: s.info.gzipBytes || 0, brotliBytes: s.info.brotliBytes || 0 })),
    deferScripts,
    syncScripts,
    inlineScriptCount: inlineScriptTags.length,
    otherAssetRefs,
  },
  totals: {
    uniqueEntryFiles: entryFiles.length,
    missingEntryFiles: [...cssFiles, ...scriptFiles, ...assetFiles].filter(f => !f.exists).map(f => f.rel),
    rawBytes: sum(entryFiles, 'rawBytes'),
    gzipBytes: sum(entryFiles, 'gzipBytes'),
    brotliBytes: sum(entryFiles, 'brotliBytes'),
    byKind: {
      css: { files: cssFiles.filter(f => f.exists).length, rawBytes: sum(cssFiles, 'rawBytes'), gzipBytes: sum(cssFiles, 'gzipBytes'), brotliBytes: sum(cssFiles, 'brotliBytes') },
      js: { files: scriptFiles.filter(f => f.exists).length, rawBytes: sum(scriptFiles, 'rawBytes'), gzipBytes: sum(scriptFiles, 'gzipBytes'), brotliBytes: sum(scriptFiles, 'brotliBytes') },
      image: { files: assetFiles.filter(f => f.exists).length, rawBytes: sum(assetFiles, 'rawBytes'), gzipBytes: sum(assetFiles, 'gzipBytes'), brotliBytes: sum(assetFiles, 'brotliBytes') },
      other: { files: entryFiles.filter(f => f.kind === 'other').length, rawBytes: sum(entryFiles.filter(f => f.kind === 'other'), 'rawBytes') },
    },
    scriptCount: scripts.length,
    scriptBytes: sum(scriptFiles, 'rawBytes'),
    scriptGzipBytes: sum(scriptFiles, 'gzipBytes'),
    scriptBrotliBytes: sum(scriptFiles, 'brotliBytes'),
    cssCount: cssFiles.length,
    cssBytes: sum(cssFiles, 'rawBytes'),
    cssGzipBytes: sum(cssFiles, 'gzipBytes'),
    cssBrotliBytes: sum(cssFiles, 'brotliBytes'),
    imageCount: assetFiles.filter(f => f.exists).length,
    imageBytes: sum(assetFiles, 'rawBytes'),
    deferScriptCount: deferScripts.length,
    syncScriptCount: syncScripts.length,
  },
  threePieces: {
    files: threePiecesPresent,
    totalRawBytes: sum(threePiecesPresent, 'rawBytes'),
    allInEntry: threePiecesPresent.every(x => x.referencedInEntry),
    allDefer: threePiecesPresent.every(x => x.defer === true),
  },
  files: {
    entry: entryFiles.map(f => ({ rel: f.rel, kind: f.kind, rawBytes: f.rawBytes, gzipBytes: f.gzipBytes, brotliBytes: f.brotliBytes })),
    jsOnDisk: { count: diskJs.length, jsNotInEntry },
    cssOnDisk: { count: diskCss.length, cssNotInEntry },
  },
  sanity: {
    scriptOrderEqualsDiskMinusDeferredExceptions: null,
    notes: [
      '静态合计 = index.html 直接引用的 CSS（link rel=stylesheet）、JS（script src）、图片/静态资源（assets|vendor）去重之和。',
      'gzip/brotli 为理论压缩潜力；本地 mock 服务不压缩，运行时 encodedBodySize 预期等于 rawBytes。',
    ],
  },
};

const lines = [];
lines.push('=== T-106 静态基线（ui/index.html 入口闭包）===');
lines.push('root=' + root);
lines.push(`入口 HTML：${report.meta.indexHtml.bytes} B，${report.meta.indexHtml.lines} 行；CSS 引用 ${cssRefs.length} 个，脚本 ${scripts.length} 个（defer ${deferScripts.length} / sync ${syncScripts.length}），其他静态资源 ${assetFiles.length} 个`);
lines.push(`唯一入口静态资源：${report.totals.uniqueEntryFiles} 个，raw=${report.totals.rawBytes} B，gzip=${report.totals.gzipBytes} B，brotli=${report.totals.brotliBytes} B`);
lines.push(`  CSS：${report.totals.byKind.css.files} 个 raw=${report.totals.byKind.css.rawBytes} gzip=${report.totals.byKind.css.gzipBytes} br=${report.totals.byKind.css.brotliBytes}`);
lines.push(`  JS ：${report.totals.byKind.js.files} 个 raw=${report.totals.byKind.js.rawBytes} gzip=${report.totals.byKind.js.gzipBytes} br=${report.totals.byKind.js.brotliBytes}`);
lines.push(`  图片：${report.totals.byKind.image.files} 个 raw=${report.totals.byKind.image.rawBytes} gzip=${report.totals.byKind.image.gzipBytes} br=${report.totals.byKind.image.brotliBytes}`);
lines.push(`  three 三件套：${report.threePieces.files.map(f => f.rel).join(' / ')}；合计 ${report.threePieces.totalRawBytes} B；均被入口引用=${report.threePieces.allInEntry}；均 defer=${report.threePieces.allDefer}`);
lines.push(`  磁盘 ui/js/*.js 共 ${diskJs.length} 个；未被 index.html 直接引用：${jsNotInEntry.length ? jsNotInEntry.map(f => f.rel).join(', ') : '无'}`);
lines.push(`  磁盘 ui/css/*.css 共 ${diskCss.length} 个；未被 index.html 引用：${cssNotInEntry.length ? cssNotInEntry.map(f => f.rel).join(', ') : '无'}`);
lines.push('--- 逐文件（入口引用，按 raw 降序）---');
for (const f of [...report.files.entry].sort((a, b) => b.rawBytes - a.rawBytes)) lines.push(`${String(f.rawBytes).padStart(8)} raw  ${String(f.gzipBytes).padStart(7)} gz  ${String(f.brotliBytes).padStart(7)} br  ${f.kind.padEnd(5)} ${f.rel}`);

const text = lines.join('\n') + '\n';
if (args.out) fs.writeFileSync(args.out, JSON.stringify(report, null, 2) + '\n', 'utf8');
if (args.summary) fs.writeFileSync(args.summary, text, 'utf8');
process.stdout.write(text);
