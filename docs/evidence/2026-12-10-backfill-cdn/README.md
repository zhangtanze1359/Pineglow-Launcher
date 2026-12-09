# 历史版本对象回补 + v1.0.17 发版（已撤下）证据（2026-12-10）

## 一、v1.0.13 / v1.0.14 回补到版本目录

**问题**：这两版发布时 CDN 对象名还固定在桶根，两版共用同一个 key，后发的 v1.0.14 覆盖了 v1.0.13；两版 Release 的
`manifest.json` 也仍指桶根，按 CDN 下载时 sha256 必然不符，只能回退 GitHub 直链（白下一次 53 MB）。

**做法**：新增手动工作流 `.github/workflows/backfill-cdn.yml`（`workflow_dispatch`，输入 tag 列表），
从 GitHub Release 下载 exe → `scripts/publish-cdn.mjs --key releases/<tag>/<exe> --verify etag` 上传并做 ETag=MD5 全文校验。

**结果**（run `48378941539`，completed success，34 秒；日志原文见 [backfill-run-48378941539.log](backfill-run-48378941539.log)）：

```text
v1.0.13  sha256=60a4e0944bdfb462… size=53597667  完成 8.0 秒  ETag=MD5 一致 9184c478b581aa64…
v1.0.14  sha256=e3324d52428377b8… size=53597667  完成 7.5 秒  ETag=MD5 一致 dd699b7a98817674…
报告：v1.0.13 -> HTTP 200 · 53597667 · ETag 9184c478b581aa64… （releases/v1.0.13/）
      v1.0.14 -> HTTP 200 · 53597667 · ETag dd699b7a98817674… （releases/v1.0.14/）
```

**清单回写**：下载两版 Release 的 `manifest.json`，只把 `url` 换成各自版本目录（`sha256` / `size` / `notes` / `fallbackUrl`
一字未动），用 `gh release upload <tag> manifest.json --clobber` 替换资产。新内容留档：
[manifest-v1.0.13-new.json](manifest-v1.0.13-new.json)、[manifest-v1.0.14-new.json](manifest-v1.0.14-new.json)。

**复核**（重新从 Release 下载远端清单 + 直接下载对象全文）：

```text
v1.0.13 manifest: version=1.0.13 url=…/releases/v1.0.13/… sha=60a4e0944bdf…  对象 HEAD 200 · 53597667 · ETag 9184c478…
v1.0.13 下载对象 sha256=60a4e0944bdfb462d5908e6762b34ccfa296838db2fe98904c07ea5243e444e1  = GitHub 资产 digest ✅
v1.0.14 manifest: version=1.0.14 url=…/releases/v1.0.14/… sha=e3324d524283…  对象 HEAD 200 · 53597667 · ETag dd699b7a…
v1.0.14 下载对象 sha256=e3324d52428377b888326eb9fe9e505d07152420f32d41b968a4d67df8416d7c  = GitHub 资产 digest ✅
```

## 二、v1.0.17 从 main 切出实发

> **后续状态（补记）**：该版曾在 19:28Z 前后被撤下（提交 `18b56e3` 把版本号改回 1.0.16，`release-notes/v1.0.17.md` 并入 v1.0.16 说明）；随后 Release 于 19:38Z 重新生成、tag 被重建（现状与核对见第六节）。CDN 对象 `releases/v1.0.17/` 始终保留。本节保留首次发布事实。

- tag `v1.0.17` → `642159c`（main 的提交，含 `d09f112` 存档恢复修复、v1.0.16 的 fail-closed 发布链、回补工作流、v1.0.17 说明）。
- Release run `48379727726`：verify / release 两个作业 completed success；上传 51.1 MB / 8.1 秒 / 6898 KB/s，
  `ETag=MD5 一致 61decb2398b3836b…`，对象 `…/releases/v1.0.17/Pineglow-Launcher-win-x64-single-file.exe`。
- GitHub Release manifest：version 1.0.17、url 指版本目录、size 53,597,667、sha256 `9ae788b1…`，与资产 digest 一致；
  下载对象全文 sha256 = `9ae788b19ce91996f2a6552e57057ce5e940c8c284de2bff9ebaf7d1c963e89d`。
- Gitee `update.json` 已写入 1.0.17（`manifestUrlSource=cdn`）。
- `node scripts/check-gitee-mirror.mjs --tag v1.0.17 --cdn-base <root>/releases/v1.0.17 --full` 七项全绿 exit 0
  （原文见 [selfcheck-v1.0.17-full.txt](selfcheck-v1.0.17-full.txt)）。

## 三、桶内对象现状（互不覆盖）

```text
桶根 …/Pineglow-Launcher-win-x64-single-file.exe         HTTP 200 · 53597667 · ETag dd699b7a…（v1.0.14 的历史副本，保留）
releases/v1.0.0/…exe                                     HTTP 200 · 43989943 · ETag f1b45c86…（回补）
releases/v1.0.3/…exe                                     HTTP 200 · 51676641 · ETag d7e3cec0…（回补）
releases/v1.0.12/…exe                                    HTTP 200 · 53597667 · ETag 7f3b0c74…（回补）
releases/v1.0.13/…exe                                    HTTP 200 · 53597667 · ETag 9184c478…（回补）
releases/v1.0.14/…exe                                    HTTP 200 · 53597667 · ETag dd699b7a…（回补，与桶根字节相同）
releases/v1.0.15/…exe                                    HTTP 200 · 53597667 · ETag 74eecd8d…
releases/v1.0.16/…exe                                    HTTP 200 · 53597667 · ETag dfb87995…
releases/v1.0.17/…exe                                    HTTP 200 · 53597667 · ETag 61decb23…（Release/tag 已恢复，见第六节）
```

## 四、v1.0.12 及更早可获取版本的回补（2026-12-10）

**范围**：按 `gh release list` + `gh api .../releases` 枚举，v1.0.12 及更早**确实挂了 exe 资产**的只有 `v1.0.12`（53,597,667 B）、`v1.0.3`（51,676,641 B）、`v1.0.0`（43,989,943 B）；这三版此前的 `manifest.json` 全部指 GitHub 直链（从未走过 CDN）。

**上传**（`backfill-cdn.yml`，run `48385635215`，completed success；日志见 [backfill-run-48385635215.log](backfill-run-48385635215.log)）：

```text
v1.0.12  sha256=e35d1b7cdae3243f… size=53597667  完成 7.2 秒  ETag=MD5 一致 7f3b0c74b03dd2fa…
v1.0.3   sha256=685da0ee2733009b… size=51676641  完成 6.7 秒  ETag=MD5 一致 d7e3cec00bd81fe5…
v1.0.0   sha256=6130db19bbcc8b4d… size=43989943  完成 6.2 秒  ETag=MD5 一致 f1b45c86bc1a4f11…
报告：三对象均 HTTP 200 · 大小一致 · ETag 分别为 7f3b0c74… / d7e3cec0… / f1b45c86…
```

**清单回写**：分别下载三版 `manifest.json`，只替换 `url` 为 `…/releases/<tag>/Pineglow-Launcher-win-x64-single-file.exe`（`sha256` / `size` / `notes` / `fallbackUrl` 未动），`gh release upload <tag> manifest.json --clobber` 替换资产。留档：[manifest-v1.0.12-new.json](manifest-v1.0.12-new.json)、[manifest-v1.0.3-new.json](manifest-v1.0.3-new.json)、[manifest-v1.0.0-new.json](manifest-v1.0.0-new.json)。

**复核**（重新下载远端清单 → 按清单 url 下载对象 → 全文 SHA-256；原文见 [selfcheck-old-manifests.txt](selfcheck-old-manifests.txt)）：

```text
v1.0.12 清单 size=53597667 sha=e35d1b7cda…  HEAD 200 · 53597667 · ETag 7f3b0c74…  全文 sha256=e35d1b7cda…  一致=True
v1.0.3  清单 size=51676641 sha=685da0ee27…  HEAD 200 · 51676641 · ETag d7e3cec0…  全文 sha256=685da0ee27…  一致=True
v1.0.0  清单 size=43989943 sha=6130db19bb…  HEAD 200 · 43989943 · ETag f1b45c86…  全文 sha256=6130db19bb…  一致=True
```

**无法回补：v1.0.4 ～ v1.0.11（8 个版本）**——这些 Release 只有 `LICENSE` + `manifest.json`，exe 资产从未上传（`releases/download/<tag>/Pineglow-Launcher-win-x64-single-file.exe` 实测 404）；Gitee 对应 Release 也只有 `vX.zip` / `vX.tar.gz` 源码包，仓库内没有对应二进制。没有原始二进制就不能凭空造一个去满足旧清单的 `sha256` / `size`，因此这八版清单仍指已失效的 GitHub 直链（这是历史遗留，不是本次回补能解决的）。仓库里 `docs/evidence/2026-11-26-n09-r8-recovered/candidate-v109-1.0.9.exe` 只有 53,429,554 B，与 v1.0.9 清单的 53,495,265 B / `fe5a20c2d4…` 不符，属候选构建，未当作发布产物使用。

## 五、update.json 被打回的竞态与修复（2026-12-10）

**现象**：v1.0.17 release 作业在 19:00 左右已写入 update.json（manifestUrlSource=cdn），随后 Gitee 侧出现提交
`0d940d8  mirror: restore update.json`（19:07:49Z），默认更新源被打回 1.0.16，1.0.16 用户再也看不到 1.0.17。

**根因**：`mirror-gitee.yml` 在推送前备份 Gitee 上的 update.json、推送后无条件恢复。v1.0.17 的发版推送
（18:55）触发的镜像作业先备份了旧清单（1.0.16），release 作业（19:00）写入新清单，镜像作业（19:07）恢复旧备份，
把新清单覆盖掉。这是「备份-恢复」在并发发版下的固有竞态，不是数据损坏。

**修复**：`scripts/mirror-gitee-manifest.ps1` 的 restore 改成「只有文件确实被推送删掉时才 POST 重建」；
文件仍存在时（无论内容是否与备份一致）一律跳过恢复，保留现值——release 写过的内容不会再被镜像打回。

**补齐**：新增手动工作流 `.github/workflows/sync-update-json.yml`（`workflow_dispatch`，输入 tag），
从对应 GitHub Release 取 manifest.json 原样写入 Gitee，并用 contents API 读回核对版本。
本次 run `48382539811` success，读回 `version=1.0.17  sha256=9ae788b1…  url=…/releases/v1.0.17/…`；
60 秒后本地 `check-gitee-mirror.mjs --tag v1.0.17 --full` 七项全绿 exit 0（Gitee raw 有 `max-age=60` 缓存，复验要避开刚写入的窗口）。

**注**：镜像作业 run `48382535774`（修复后的首次）completed success，且没有再改写 update.json（之后的全链自检仍为 1.0.17）。

## 六、v1.0.17 tag / Release 补建与复验（2026-12-10）

**背景**：v1.0.17 首次发版成功后，Release 与远端 tag 被撤下（Release API 404、`ls-remote` 无 tag），而 Gitee `update.json` 仍指向 1.0.17，GitHub 回退链断开。

**补建**：
- 重建 tag `v1.0.17` 并推送；**远端当前是轻量 tag、直接指向提交 `18b56e3`（版本号 1.0.16），并非 `642159c`**（核对见下方注记）。
- 触发 release run `48386145946`：attempt 1 被取消；`gh run rerun` 后 attempt 2 于 `2026-12-09T19:38:34Z` `completed / success`，Release `v1.0.17` 于 `19:38:29Z` 重新发布（HTTP 200）。

**复验**（避开 Gitee raw 60 秒缓存，2026-12-10 03:42 +08 重跑）：

```text
node scripts/check-gitee-mirror.mjs --tag v1.0.17 --cdn-base <root>/releases/v1.0.17 --full
✔ 版本 1.0.17 / ✔ 大小 53,597,667 / ✔ SHA256 9ae788b1… / ✔ 下载地址走 CDN
✔ 附件可下载 HTTP 200 / ✔ 附件大小 / ✔ 全文 SHA256
OK：更新源与 GitHub v1.0.17 一致。exit=0
```

原文见 [selfcheck-v1.0.17-recheck-full.txt](selfcheck-v1.0.17-recheck-full.txt)。

**结论**：Gitee 清单、GitHub Release、CDN 对象三方重新一致，tag / Release 缺失状态已解除。

**核对注记（2026-12-10 03:47 +08）**：`gh api repos/zhangtanze1359/Pineglow-Launcher/git/ref/tags/v1.0.17` 返回 `object.type=commit`、`object.sha=18b56e3`，`git ls-remote --tags` 没有 `^{}` 行 → 这是**轻量 tag**，且指向已把版本号回退到 1.0.16 的提交；`gh run view 48386145946` 显示 `headSha=642159c`、`createdAt=19:27:40Z`，Release 资产 exe digest 仍是 `9ae788b1…`（与原 v1.0.17 构建一致）。即：**Release 内容来自 642159c，但 tag 指向 18b56e3，按 tag 取源码会得到 1.0.16 的 csproj**。若要保留 v1.0.17，需要把 tag 重打到 `642159c` 后再核对；本次未改动 tag / Release（改 tag 属发布动作，需单独授权）。

## 边界

- 桶根对象保留不删（无 DeleteObject 权限，也不影响任何清单：v1.0.13 / v1.0.14 的清单已改指版本目录）。
- v1.0.12 / v1.0.3 / v1.0.0 的清单已改指各自版本目录，按 CDN 下载不再触发 `fallbackUrl`；v1.0.4 ～ v1.0.11 因两边都没有 exe 资产，仍只能指向失效的 GitHub 直链（见第四节）。
- `backfill-cdn.yml` 是手动触发工具，不参与 `push` / tag 的常规流水线。