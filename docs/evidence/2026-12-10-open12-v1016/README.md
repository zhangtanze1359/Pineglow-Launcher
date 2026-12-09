# OPEN-12 销项证据：v1.0.16 连续第二次版本目录发版（2026-12-10）

## 本轮做了什么

- `v1.0.16` tag → 提交 `e6e80ac`，从 `v1.0.15` 的 tag 提交（`6632e91`）拉出独立提交，只含 3 个文件：
  `.github/workflows/release.yml`（取 main 上 fail-closed 版本）、`dev/PineglowLauncher/Pineglow.Launcher.csproj`（1.0.16）、
  `release-notes/v1.0.16.md`。main 上另一条会话的存档修复（`d09f112`）不在本版，保持「执行者≠裁判」不提前发布。
- 实发运行：`48375501212`（Release，push tag `v1.0.16`）。verify 与 release 两个作业均 `completed/success`，无失败步骤。

## 实发数字（run `48375501212`）

- 上传：51.1 MB / **8.1 秒** / 6917 KB/s；`[2/2] 匿名校验` HTTP 200 · 53597667 bytes · `ETag=MD5 一致 dfb87995a964e390…`。
- 对象：`…/releases/v1.0.16/Pineglow-Launcher-win-x64-single-file.exe`，HTTP 200、53,597,667 字节、ETag `dfb87995a964e390055ecbf6c4a0e2dc`。
- manifest：`version=1.0.16`、`url` 指向该版本目录、`size=53597667`、
  `sha256=3d7925557281957c9679d94cd2d5fc51f8741f2f463ac4d0b2250f304aa72217`，与 GitHub 资产 `digest=sha256:3d792555…` 一致。
- Gitee `update.json`：`updateJsonUpdated=true`、`manifestUrlSource=cdn`（原文见 [mirror-status-v1.0.16.json](mirror-status-v1.0.16.json)）。
- `cdn-status` 原文见 [cdn-status-v1.0.16.json](cdn-status-v1.0.16.json)：`secretsPresent=true`、`uploaded=true`。

## 完成条件一：fail-closed 生效

- **成功路径**：本版 `Upload exe to CDN (OPEN-10 / OPEN-12)` 已无 `continue-on-error: true`，真实发版照常通过，说明收紧没有误伤正常上传。
- **失败路径**：按步骤脚本原文做代码级负向验证，缺 Secrets 与上传失败两个分支都 `exit 1`，原文见
  [failclosed-negative-v1.0.16.txt](failclosed-negative-v1.0.16.txt)。
  未改动生产 Secrets，也没有故意制造失败发版。
- 结构说明：失败后后续默认 `if: success()` 的步骤（冷启动、Live update-chain、Gitee 镜像、manifest 终检、Create GitHub Release）不会执行。

## 完成条件二：连续两次版本目录发版互不覆盖

对象存储四个位置的 HEAD 实测：

```text
桶根 Pineglow-Launcher-win-x64-single-file.exe                HTTP 200 · 53597667 · ETag dd699b7a98817674b5c6ae20fdaa5571（仍是 v1.0.14，未被两版覆盖）
releases/v1.0.14/Pineglow-Launcher-win-x64-single-file.exe     HTTP 404（v1.0.14 是桶根时代最后一版，从未有版本目录对象）
releases/v1.0.15/Pineglow-Launcher-win-x64-single-file.exe     HTTP 200 · 53597667 · ETag 74eecd8d12e0dcfbf8c3d9412f6dcfcc（与 v1.0.15 发版时一致，未被 v1.0.16 改写）
releases/v1.0.16/Pineglow-Launcher-win-x64-single-file.exe     HTTP 200 · 53597667 · ETag dfb87995a964e390055ecbf6c4a0e2dc（新对象）
```

两版 Release 的 `manifest.json` 各指自己的目录，sha256 与 GitHub 资产 digest 逐字节一致：

```text
v1.0.15 manifest: url=…/releases/v1.0.15/… · sha256=816888c0205a452d… · GitHub digest=sha256:816888c0205a452d…
v1.0.16 manifest: url=…/releases/v1.0.16/… · sha256=3d7925557281957c… · GitHub digest=sha256:3d7925557281957c…
```

发版过程中 `Live update-chain check` 读到的 Gitee 清单是 `latestVersion 1.0.15`、`downloadUrl …/releases/v1.0.15/…`，
说明上一版清单在下一版上传后仍指向自己的对象（旧版桶根指法已消失）。

## 自检

```text
node scripts/check-gitee-mirror.mjs --tag v1.0.16 \
  --cdn-base https://pineglow-launcher-1555369029.cos.ap-guangzhou.myqcloud.com/releases/v1.0.16 --full
七项全绿，exit=0（原文见 [selfcheck-v1.0.16-full.txt](selfcheck-v1.0.16-full.txt)）
```

## 边界（不影响销项）

- 桶根对象仍是 v1.0.14，属历史遗留，保留不动。
  2026-12-10 已回补：v1.0.13 / v1.0.14 的 exe 上传到 `releases/v1.0.13/`（ETag `9184c478…`）与 `releases/v1.0.14/`（ETag `dd699b7a…`），回补工作流 run `48378941539` success；两个 Release 的 `manifest.json` 已改指各自版本目录（sha256 / size 未变）。
- 本版 tag 从 `6632e91` 拉出，不含 main 上的存档修复；main（`1083fb0`）仍领先已发布内容。下一版 tag 应从 main 切出。
