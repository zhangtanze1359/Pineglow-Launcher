# 历史版本对象回补 + v1.0.17 发版证据（2026-12-10）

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

- tag `v1.0.17` → `642159c`（main 的提交，含 `d09f112` 存档恢复修复、v1.0.16 的 fail-closed 发布链、回补工作流、v1.0.17 说明）。
- Release run `48379727726`：verify / release 两个作业 completed success；上传 51.1 MB / 8.1 秒 / 6898 KB/s，
  `ETag=MD5 一致 61decb2398b3836b…`，对象 `…/releases/v1.0.17/Pineglow-Launcher-win-x64-single-file.exe`。
- GitHub Release manifest：version 1.0.17、url 指版本目录、size 53,597,667、sha256 `9ae788b1…`，与资产 digest 一致；
  下载对象全文 sha256 = `9ae788b19ce91996f2a6552e57057ce5e940c8c284de2bff9ebaf7d1c963e89d`。
- Gitee `update.json` 已写入 1.0.17（`manifestUrlSource=cdn`）。
- `node scripts/check-gitee-mirror.mjs --tag v1.0.17 --cdn-base <root>/releases/v1.0.17 --full` 七项全绿 exit 0
  （原文见 [selfcheck-v1.0.17-full.txt](selfcheck-v1.0.17-full.txt)）。

## 三、桶内六处对象现状（互不覆盖）

```text
桶根 …/Pineglow-Launcher-win-x64-single-file.exe         HTTP 200 · 53597667 · ETag dd699b7a…（v1.0.14 的历史副本，保留）
releases/v1.0.13/…exe                                    HTTP 200 · 53597667 · ETag 9184c478…（回补）
releases/v1.0.14/…exe                                    HTTP 200 · 53597667 · ETag dd699b7a…（回补，与桶根字节相同）
releases/v1.0.15/…exe                                    HTTP 200 · 53597667 · ETag 74eecd8d…
releases/v1.0.16/…exe                                    HTTP 200 · 53597667 · ETag dfb87995…
releases/v1.0.17/…exe                                    HTTP 200 · 53597667 · ETag 61decb23…
```

## 边界

- 桶根对象保留不删（无 DeleteObject 权限，也不影响任何清单：v1.0.13 / v1.0.14 的清单已改指版本目录）。
- v1.0.12 及更早的 Release 清单若指桶根，仍会走 `fallbackUrl` 回 GitHub；本次只回补用户会实际用到的最近两版。
- `backfill-cdn.yml` 是手动触发工具，不参与 `push` / tag 的常规流水线。

## 四、update.json 被打回的竞态与修复（2026-12-10）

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