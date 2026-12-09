// OPEN-11 门禁侧回归：flow_falsify 的已合并改动（git 父链基线）模式。
//
// 用法：node verify-open11.mjs
// 环境：OPEN11_PLUGIN_ROOT 可指向另一份 carlos-flow 副本（用于跑旧实现的负对照）。
// 隔离：CARLOS_FLOW_HOME 指到临时目录；git 仓库也是临时的，不碰真实项目。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'

const pluginRoot =
  process.env.OPEN11_PLUGIN_ROOT ||
  'C:\\Users\\Administrator\\AppData\\Roaming\\Cindy\\owners\\3fc5bdb636a9ff5e0381\\cindy-brain\\_ns\\_root\\carlos-flow'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'open11-falsify-'))
process.env.CARLOS_FLOW_HOME = path.join(root, 'flowhome')
const repo = path.join(root, 'repo')
fs.mkdirSync(repo, { recursive: true })

const results = []
const check = (name, fn) => {
  try {
    fn()
    results.push({ name, ok: true })
  } catch (e) {
    results.push({ name, ok: false, error: e && e.message ? e.message : String(e) })
  }
}
const fail = (msg) => {
  throw new Error(msg)
}
const git = (...args) =>
  execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()

git('init', '-q')
git('config', 'user.name', 'open11-test')
git('config', 'user.email', 'open11@example.invalid')

const agents = path.join(repo, 'AGENTS.md')
const verifyCjs = path.join(repo, 'verify.cjs')
fs.writeFileSync(agents, 'beta\n')
fs.writeFileSync(
  verifyCjs,
  "const fs=require('fs');const t=fs.readFileSync('AGENTS.md','utf8');" +
    "if(!t.includes('FIXED')){console.error('missing FIXED');process.exit(1)};" +
    "console.log('verify ok');\n",
)
git('add', 'AGENTS.md', 'verify.cjs')
git('commit', '-q', '-m', 'before')
const beforeSha = git('rev-parse', 'HEAD')

fs.writeFileSync(agents, 'beta\nFIXED\n')
git('add', 'AGENTS.md')
git('commit', '-q', '-m', 'after (already merged)')
const headSha = git('rev-parse', 'HEAD')

// 造一个不在 HEAD 父链上的提交（用于非祖先拒绝）
git('checkout', '-q', '--orphan', 'other')
git('commit', '-q', '-m', 'unrelated root', '--allow-empty')
const otherSha = git('rev-parse', 'HEAD')
git('checkout', '-q', '-f', 'master')

const { runNegativeControl, snapshotFiles } = await import(
  pathToFileURL(path.join(pluginRoot, 'src', 'dispatch.js')).href
)
const { saveState } = await import(pathToFileURL(path.join(pluginRoot, 'src', 'state.js')).href)

const sid = 'open11-' + Date.now()
const cardTs = Date.now()
saveState(
  sid,
  {
    card: {
      goal: 'OPEN-11 synthetic merged-change falsify',
      quote: 'OPEN-11',
      scope: [agents],
      acceptance: ['synthetic'],
      verify: { cmd: 'node verify.cjs' },
      env: { project: repo },
    },
    card_ts: cardTs,
  },
  repo,
)
snapshotFiles(sid, [agents], repo, cardTs)

const run = (baseRef) =>
  runNegativeControl(sid, 'node verify.cjs', repo, {
    cardTs,
    timeoutMs: 60000,
    ...(baseRef ? { baseRef } : {}),
  })

// 1) 默认模式：派发快照 == 工作区（已合并），前后同态 → vacuous
{
  const r = await run()
  check('默认模式 vacuous（复现 OPEN-11）', () => {
    if (!r.ok) fail('unexpected error: ' + r.error)
    if (r.verdict !== 'vacuous') fail('expected vacuous, got ' + r.verdict + ' / ' + r.reason)
    if (!r.reason.includes('同一状态') && !r.reason.includes('逐字节一致'))
      fail('reason 未说明同态: ' + r.reason)
  })
}

// 2) baseRef=HEAD^：父链内容作为改动前 → before 失败、after 通过 → meaningful
{
  const r = await run('HEAD^')
  check('baseRef=HEAD^ 得到 meaningful', () => {
    if (!r.ok) fail('unexpected error: ' + r.error)
    if (r.verdict !== 'meaningful') fail('expected meaningful, got ' + r.verdict + ' / ' + r.reason)
    if (r.before.exitCode === 0) fail('before 不应通过')
    if (r.after.exitCode !== 0) fail('after 应通过')
    if (r.base_sha !== beforeSha) fail('base_sha 不等于父提交: ' + r.base_sha)
    if (r.head_sha !== headSha) fail('head_sha 不等于 HEAD')
    if (!r.reason.includes('git HEAD^')) fail('reason 未标注 git 基线: ' + r.reason)
  })
}

// 3) 非祖先提交必须拒绝
{
  const r = await run(otherSha)
  check('非祖先 baseRef 拒绝', () => {
    if (r.ok) fail('unexpected ok: ' + r.verdict + ' / ' + r.reason)
    if (!String(r.error || '').includes('祖先')) fail('错误未说明祖先要求: ' + (r.error || r.reason))
  })
}

// 4) scope 内工作区有未提交改动必须拒绝
{
  fs.appendFileSync(agents, 'dirty\n')
  const r = await run('HEAD^')
  fs.writeFileSync(agents, 'beta\nFIXED\n')
  check('脏工作区拒绝', () => {
    if (r.ok) fail('unexpected ok: ' + r.verdict + ' / ' + r.reason)
    if (!String(r.error || '').includes('worktree 与 HEAD 一致'))
      fail('错误未说明 worktree 脏: ' + (r.error || r.reason))
  })
}

const clean = git('status', '--porcelain')
try {
  fs.rmSync(root, { recursive: true, force: true })
} catch {}

let failed = 0
for (const r of results) {
  console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : ' :: ' + r.error))
  if (!r.ok) failed++
}
if (clean) {
  console.log('FAIL worktree not clean after runs :: ' + clean)
  failed++
}
if (failed) {
  console.log('OPEN11 FAIL ' + failed + '/' + results.length)
  process.exit(1)
}
console.log('OPEN11 ALL PASS (' + results.length + '/4)')
