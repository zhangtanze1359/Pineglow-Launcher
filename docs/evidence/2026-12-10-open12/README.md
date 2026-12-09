# OPEN-12 修正证据：CDN 对象按版本目录 + CDN 上传 fail-closed（2026-12-10）

## 改动

- `.github/workflows/release.yml`
  - CDN 对象键改为 `releases/v<version>/Pineglow-Launcher-win-x64-single-file.exe`。
  - `Upload exe to CDN` 去掉 `continue-on-error: true`。
  - 缺 CDN Secrets、`publish-cdn.mjs` 上传/校验失败两个分支都从 `exit 0` 改为 `exit 1`；失败时仍写 `dist/cdn-status.json`，由后面的 `if: always()` 步骤上传 artifact。
  - 失败后，后续默认 `if: success()` 的步骤（Standalone 冷启动、Live update-chain、Gitee 镜像、manifest 终检、Create GitHub Release）不会执行，避免「CDN 没上传但 Release 已发出」。
  - Gitee 镜像步骤自己的 `continue-on-error: true` 未动；本次只收紧 CDN 上传步骤，符合用户指令。
- `scripts/check-gitee-mirror.mjs`
  - 用法说明改为 `--cdn-base <CDN 根>/releases/<tag>`；脚本仍在其后拼 `Pineglow-Launcher-win-x64-single-file.exe`。
  - 代码逻辑未改，只改注释/示例。
- `docs/open-items.md`
  - OPEN-12 状态改为「代码已修正，待连续实发复验」；补充修正内容与本地校验；完成条件保持。
- `docs/gitee-mirror-checklist.md`
  - §6 改为版本目录 key、fail-closed 与 `--cdn-base .../releases/<tag>` 验收命令。
- `.cindy/todos.md`
  - 回写 v1.0.15 起按版本目录、测试对象已删除、OPEN-12 待实发复验。

## 本地校验

### 1. 脚本语法

```text
node --check scripts/check-gitee-mirror.mjs
exit=0
```

### 2. 版本目录 key 的 dry-run

用 `release-notes/v1.0.15.md` 作为临时输入文件，key 按目标对象名构造；不访问网络、不上传：

```text
node scripts/publish-cdn.mjs --file release-notes/v1.0.15.md \
  --key "releases/v1.0.15/Pineglow-Launcher-win-x64-single-file.exe" --dry-run
exit=0
[dry-run] PUT https://pineglow-launcher-1555369029.cos.ap-guangzhou.myqcloud.com/releases/v1.0.15/Pineglow-Launcher-win-x64-single-file.exe（virtual 寻址）
[dry-run] 公共读地址 https://pineglow-launcher-1555369029.cos.ap-guangzhou.myqcloud.com/releases/v1.0.15/Pineglow-Launcher-win-x64-single-file.exe
```

说明：`publish-cdn.mjs` 对任意嵌套 key 做分段编码，版本目录不需要改上传脚本核心逻辑。

### 3. 版本与发版说明一致性

```text
node scripts/check-release-consistency.cjs
[release-consistency] csproj=1.0.15 · 最新说明=v1.0.15.md · 最新 tag=v1.0.15
  ⚠ v1.0.0 没有 release-notes/v1.0.0.md（早于 v1.0.1，历史缺口，不追溯）
  OK：版本号与发布说明一致
exit=0
```

### 4. workflow 静态检查

```text
npx --yes prettier@3.3.3 --parser yaml .github/workflows/release.yml > $null
prettierExit=0
```

- Prettier 的 YAML 解析器通过，说明块结构/缩进可解析。
- 本机没有 `actionlint`，未做 GitHub Actions 语义 lint。
- `Select-String` 核对：CDN 步骤名称下已无 `continue-on-error`；唯一的 `continue-on-error: true` 在 `Mirror to Gitee` 步骤（保留）。两个失败分支均为 `exit 1`。
- `git diff` 人工核对：没有改 Gitee 镜像步骤、没有放宽超时、没有删测试或改断言。

## v1.0.15 实发复验（2026-12-10）

- `v1.0.15` tag `6632e91` 是并行会话从 `d180195` 拉出的独立提交，与 main 的 `7b421ce` 内容等价：只含版本目录 key，仍是 `continue-on-error: true` / `exit 0` 的 fail-open 版本。
- Release run `48372432669`：2026-12-09T18:19:36Z 启动，2026-12-09T18:25:39Z completed success；GitHub Release 于 18:25:32Z 发布。
- `cdn-status` artifact（id `16317438594`），原文见 [cdn-status-v1.0.15.json](cdn-status-v1.0.15.json)：

```json
{
  "secretsPresent": true,
  "uploaded": true,
  "url": "https://pineglow-launcher-1555369029.cos.ap-guangzhou.myqcloud.com/releases/v1.0.15/Pineglow-Launcher-win-x64-single-file.exe",
  "sha256": "816888c0205a452d7545460da35d4284776ff764727262fbc6bb5a0f3bc0f746",
  "note": ""
}
```

- `mirror-status` artifact（id `16317363741`），原文见 [mirror-status-v1.0.15.json](mirror-status-v1.0.15.json)：`tokenPresent=true`、`updateJsonUpdated=true`、`manifestUrlSource=cdn`。

- GitHub Release `manifest.json`：version `1.0.15`，url 指向 `…/releases/v1.0.15/Pineglow-Launcher-win-x64-single-file.exe`，fallbackUrl 指向 GitHub `v1.0.15` 资产，size `53,597,667`，sha256 `816888c0…`。
- Gitee `update.json`：version `1.0.15`，url / size / sha256 与上述一致。
- 复核命令（输出原文见 [selfcheck-v1.0.15-full.txt](selfcheck-v1.0.15-full.txt)）：

```text
node scripts/check-gitee-mirror.mjs --tag v1.0.15 \
  --cdn-base https://pineglow-launcher-1555369029.cos.ap-guangzhou.myqcloud.com/releases/v1.0.15 --full
✔ 版本 1.0.15 / ✔ 大小 53,597,667 / ✔ SHA256 816888c0… / ✔ 下载地址走 CDN
✔ 附件可下载 HTTP 200 / ✔ 附件大小 / ✔ 全文 SHA256
OK：更新源与 GitHub v1.0.15 一致。
exit=0
```

首次复核在 Release 刚完成时执行，命中 Gitee raw 的 CDN 缓存（`Cache-Control: public, max-age=60`、`X-Cache: HIT`），读到 1.0.14 并 exit 1；缓存刷新后重跑即 exit 0。这是 60 秒缓存延迟，不是数据不一致，但复验时应避开刚写入的窗口或重试。

## 结论与剩余边界

- v1.0.15 已满足 OPEN-12 的第一条完成条件（版本目录对象 / GitHub Release manifest / Gitee `update.json` 三方一致）和 `--full` 自检 exit 0。
- v1.0.15 的 tag 不含 fail-closed 修正，因此不能用来验证「CDN 失败会让 Release 红」；该修正从 main 的下一版 tag 起生效。
- 剩余：下一版验证 fail-closed；连续两次版本目录发版互不覆盖。OPEN-12 保持开放，不提前销项。
- 本次没有打 tag、没有发 Release、没有推送到远端；`main` 上仅新增本地提交 `f7d02e7`。
