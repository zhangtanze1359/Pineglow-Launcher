# v1.0.9 发布物核对记录（测试与审查工程师独立实测）

- 执行：测试与审查工程师（独立于构建与发布工程师）
- 窗口：2026-11-27 12:35–12:50（UTC+08）
- 方法：全部从平台公开直链/API 独立下载、独立哈希，不复用发版方的任何下载件

## 1. 两源发布物

| 来源 | 文件 | 字节 | SHA-256 |
|---|---|---|---|
| GitHub Release v1.0.9 直链 | Pineglow-Launcher-win-x64-single-file.exe | 53,495,265 | `fe5a20c2d46ff76aaaa140273d0fcefbca6a801c4e01d1c18db59641ff7ddce6` |
| Gitee Release v1.0.9 直链 | 同名附件 | 53,495,265 | 同上 |

- `cmp` 逐字节比对：两份下载件**完全一致**（BYTE_IDENTICAL）。
- 与发版回执声明一致（53,495,265 字节 / FE5A20C2…7DDCE6）。
- GitHub Release（id 460142056，2026-11-27T03:46:11Z 发布）附件三件：exe、manifest.json（4,296 B）、LICENSE（35,823 B），平台摘要 size 与实测一致。
- Gitee Release（tag v1.0.9）附件含 exe 与源码 zip/tar.gz（平台惯例自动生成）。

哈希明细见同目录 `sha256-all-artifacts.txt`。

## 2. 清单四项核对

| 项 | GitHub `manifest.json`（releases/latest） | Gitee `update.json`（raw/master） | 结论 |
|---|---|---|---|
| version | 1.0.9 | 1.0.9 | 一致 |
| size | 53495265 | 53495265 | 一致 |
| sha256 | fe5a20c2…7ddce6 | fe5a20c2…7ddce6 | 一致 |
| url | github.com …/v1.0.9/….exe | gitee.com …/v1.0.9/….exe | **各指本源直链（设计如此），非字面相同**；update.json 的 fallbackUrl 恰为 manifest.json 的 url；两 url 均实测下载到与 sha256 声明一致的同一字节流 |

- 「四项一致」如实口径：**version/size/sha256 三项数值一致，url 两源各自直链且互为镜像、指向同一附件**。发版回执「四项一致」在 url 项上是设计口径而非字面相同，特此注明。
- 两份清单快照存档：`live-manifest.json`、`live-gitee-update.json`（12:45–12:47 实拉）。

## 3. 发布说明完整性

| 载体 | 内容 | 含已知降级 | 结论 |
|---|---|---|---|
| GitHub Release 正文 | = 仓库 `release-notes/v1.0.9.md`（归一化逐字比对 EQUAL） | ✓（「已知降级：启动响应丢失时该次退出不提示」） | 完整 |
| GitHub manifest.json `notes` | 完整发布说明（1665 字符） | ✓ | 完整 |
| Gitee Release 正文 | 仅标题「Pineglow Launcher 1.0.9」（23 字符） | ✗ | **不完整**（v1.0.8 的 Gitee 正文亦为同格式，属历史惯例而非本版回归） |
| Gitee update.json `notes` | 仅标题一行（23 字符） | ✗ | 依赖 GitHub Release 介绍接口补全（UpdateService.EnrichReleaseNotesAsync） |
| 升级弹窗（v1.0.8→1.0.9 实测） | 只显示一行摘要 | ✗（当次 GitHub 介绍接口拉取失败，未补全） | **用户可见的更新说明可能缺失已知降级**（见 upgrade-run.md 存疑点 1） |

**缺口（P2，建议 v1.0.10 修，不阻断本版）**：
1. mirror-gitee 创建的 Gitee Release 不带正文，建议同步完整发布说明；
2. 更新弹窗对 notes 的补全依赖 api.github.com，失败时静默降级为一行摘要——建议把完整说明直接写进 update.json 的 notes。

## 4. v1.0.8 实包核验（升级测试输入）

- GitHub Release v1.0.8 直链下载：53,482,977 字节，SHA-256 `5cb81f53eb0fed46d4cf94b4687b83bd7515349bdcebc48390b3b4908c5712fd`，与 v1.0.8 自带 manifest.json 声明一致 → 实包为真，可作升级起点。
