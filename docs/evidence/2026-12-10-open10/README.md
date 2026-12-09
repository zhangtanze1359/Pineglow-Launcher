# OPEN-10 实发验收证据（2026-12-10，v1.0.13 / v1.0.14）

本条记录 CDN 发布链第一次在真实发版里跑通的过程与证据。**结论：链路可用**；同时暴露一个
只能靠并发发版才发现的缺陷（固定桶根对象名会被后发的版本覆盖），已单独登记为 OPEN-12。

## 1. 三次运行与两次根因

| 运行 | ID | 结果 | 根因 / 结论 |
| --- | --- | --- | --- |
| v1.0.13 首次 | 48349082557 | `release` 作业失败 | 缺 `release-notes/v1.0.13.md`，`get-release-notes.ps1` 直接 `throw`（verify 作业本身通过） |
| v1.0.13 复跑 | 48354615270 | 作业成功，但 CDN 未上传 | `cdn-status.json` 记录 `uploaded=false`、`node exit 2`；`fetch failed` 出现在 `publish-cdn.mjs:194`（PUT） |
| v1.0.13 修复后 | **48358442248** | 全绿（22m45s） | 上传成功，ETag=MD5 校验通过，Gitee `update.json` 写入成功 |
| v1.0.14（并行会话发版） | **48359025027** | 全绿（21m14s） | 同一套 workflow；最终桶内对象与 Gitee 清单指向 v1.0.14 |

**根因 2（传输层）**：Node 的 `fetch`（undici）默认 `headersTimeout = 300s`，指「发出请求 → 收到响应头」。
GitHub runner（westus）→ 腾讯云 COS（广州）实测上行只有 **58–60 KB/s**，51.1 MB 需要 ~870 秒，
必然在 300 秒被 undici 主动中止，抛出 `TypeError: fetch failed`——上传其实还在正常推进，却被判失败。
这也解释了 v1.0.10 / v1.0.11 时 Gitee 的 900 秒超时：同样的带宽下 53 MB 需要 ~890 秒，正好卡在超时线上。

## 2. 修复

- `scripts/publish-cdn.mjs`：PUT 从 `fetch` 改为 `node:https` 流式上传；只在 **120 秒完全无进展**时中止
  （`--idle-timeout` 可调），每 10 MB 打印一次速率；退出码统一走 `process.exitCode`，不再用 `process.exit()`。
- 新增 `--verify etag`：COS 单段 PUT 的 ETag 就是对象 MD5（实测 `healthcheck/ping.txt` 与
  `healthcheck/selftest.txt` 均一致），CI 用 ETag 做零下载全文校验，省掉跨国回源下载的十几分钟。
- `release.yml`：CDN 步骤改用 `--verify etag`，加 `timeout-minutes: 45`，注释记录 300 秒超时的坑。
- `scripts/check-gitee-mirror.mjs`：支持 `GITHUB_TOKEN` / `GH_TOKEN`（只加在 api.github.com 请求上）。
  匿名额度 60 次/小时，连续复验容易撞 403（`X-RateLimit-Remaining: 0`）。

## 3. 实测数字（来自 job 日志）

- v1.0.13（run 48358442248）：`51.1 MB`，17:18:29 开始 → 17:33:06 传完，**875.1 秒，60 KB/s**；
  匿名校验 `✔ HTTP 200 · 53597667 bytes · ETag=MD5 一致 9184c478…`。
- v1.0.14（run 48359025027）：**870.8 秒，60 KB/s**；`ETag=MD5 一致 dd699b7a…`。
- v1.0.14 比 v1.0.13 晚约 85 秒完成，因此桶里最终留下的是 v1.0.14 的对象
  （`sha256=e3324d52…`），Gitee `update.json` 也指向 1.0.14。

## 4. 独立复验（本地，全文 SHA-256）

```text
node scripts/check-gitee-mirror.mjs --cdn-base https://pineglow-launcher-1555369029.cos.ap-guangzhou.myqcloud.com --full
✔ 版本：清单=1.0.14 · GitHub=1.0.14
✔ 大小：清单=53597667 · GitHub=53597667
✔ SHA256：清单=e3324d52… · GitHub=e3324d52…
✔ 下载地址走 CDN
✔ 附件可下载：HTTP 200
✔ 附件大小：实际=53597667 · GitHub=53597667
✔ 全文 SHA256：53597667 bytes · sha256=e3324d52…
OK：更新源与 GitHub v1.0.14 一致。（exit 0）
```

完整输出见 `selfcheck-v1.0.14-full.txt`；CI 侧状态见 `cdn-status-v1.0.14.json` /
`mirror-status-v1.0.14.json`（`uploaded=true`、`manifestUrlSource=cdn`、`updateJsonUpdated=true`）。

## 5. 已知边界（转 OPEN-12）

- 对象名固定在桶根（`Pineglow-Launcher-win-x64-single-file.exe`），**同一时刻只能指向一个版本**。
  并行发版时后完成者覆盖先完成者；历史版本的 `manifest.json` 里 URL 仍指向桶根，被新版本覆盖后
  其 sha256 会对不上（客户端只能靠 `fallbackUrl` 回 GitHub）。
- 复验时若正好卡在两个发版之间，自检会读到「清单是 A、对象是 B」的中间态并报 SHA 不一致——这次就撞上了。
- 建议下一轮改为按版本分目录（`releases/<tag>/<exe>`），自检用 `--cdn-base <root>/releases/<tag>`。
