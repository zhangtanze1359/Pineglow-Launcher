# W1-4（R10）更新清单独立验签 + 回滚故障注入 · 交付记录

> 日期：2026-12-25（Asia/Hong_Kong） · 依据：[启动器研究报告](../../research/mc-launcher-study/README.md) R10、执行计划 W1-4
> 分支：`feat/w1-r1-zero-state-golden-path-20261225`（承接 W1-3 验收头 `ef875d4`；Wave 1 最后一个包）
> 状态：实现 + 自测 + 故障注入 + **独立工作树复跑全量门禁通过（§5）**；合入/发版待用户明确授权（`FormalPhaseApproval=NOT_GRANTED`）

## 1. 问题与交付

原有更新链只校验清单里的 SHA-256，而清单本身可能在传输/镜像层被替换（SHA-256 只证明包与清单一致，不证明清单是谁发的）。R10 要求给更新清单增加独立发布者签名、失败明确错误码、保留上一可用版本并用故障注入证明旧版仍可启动、数据无损，同时更新说明固定展示 SHA-256 与来源 commit/tag。

| 交付面 | 内容 | 位置 |
|---|---|---|
| **独立签名校验（核心）** | `UpdateSignatureVerifier`：detached **ECDSA P-256 / SHA-256（ES256，IEEE P1363 64 字节 r‖s，Base64）**；`CanonicalPayload` 用长度前缀 `name=长度:值` 编码全部发布字段（version、url、fallbackUrl、size、sha256、notes、publishedAt、releaseNotesUrl、mandatory、sourceCommit、sourceTag）与 `signatureAlgorithm=ES256`、`keyId`，Notes 中的换行/冒号/等号无法伪造额外字段；`Verify(manifest[, keys, now])` 用当前信任库或显式信任库校验 | `dev/PineglowLauncher/Pineglow.Launcher.Services/UpdateSignatureVerifier.cs` |
| **信任库与轮换** | `UpdateTrustedKey(KeyId, Algorithm, PublicKeySpkiBase64, NotBefore, NotAfter, Revoked)`；内置 `BuiltInKeys` 目前一把占位生产公钥 `pg-update-2026a`（仅公钥 SPKI；对应私钥由本次一次性生成后丢弃，未入库/未写入任何文件）；支持同一信任库多把 KeyId 并存过渡、按时间有效期、吊销；`OverrideTrustedKeysForTest` 仅测试缝 | 同上 |
| **明确错误码** | `UpdateSignatureException.Code` 且消息以码开头：`UPD-SIG-001` 缺签名/空清单；`UPD-SIG-002` 非 ES256 或未声明算法；`UPD-SIG-003` 缺 KeyId 或未受信 KeyId；`UPD-SIG-004` 密钥已吊销/未生效/已过期/公钥不可用；`UPD-SIG-005` 签名非 Base64 或长度≠64；`UPD-SIG-006` 签名不符（内容被改或非对应私钥签发） | 同上 |
| **强制入口，不静默降级** | `UpdateService.FetchManifestAsync` 解析并 `ValidateManifest` 后立即 `UpdateSignatureVerifier.Verify(manifest)`；未签名或错签作为「这个源不可信」失败并进入清单链降级（只降级到另一份**已正确签名**的清单）；全候选失败则 `ManifestFetchResult.Ok=false`、`Manifest=null`。生产路径唯一反序列化入口即此方法（已核对只有它 `Deserialize<UpdateManifest>`） | `UpdateService.cs`（+4 行含注释） |
| **清单模型新增字段** | `SignatureAlgorithm`、`KeyId`、`Signature`、`SourceCommit`、`SourceTag`（后两者纳入签名载荷，供来源审计/展示） | `Pineglow.Launcher.Models/UpdateManifest.cs` |
| **更新说明 / 来源展示** | `/api/update/check` 成功响应新增 `sha256`、`sourceCommit`、`sourceTag`、`signatureVerified=true`、`signatureKeyId`（仅在通过强制验签后才可能带出；失败分支不含这些字段）；v2「全局设置 → 更新」在已有检查结果块下新增「更新说明与来源」区域：notes 正文、SHA-256、来源 tag、来源 commit、清单签名「已验证 · 密钥 ID / 未验证」；复用现有 `.v2-set-row.is-stacked` / `.v2-kv-list` / `.v2-mono`，**零新增 CSS 规则** | `LocalApiService.Update.cs`（净增 1 行后恰 600 行，满足单文件 ≤600 上限）、`ui/v2/v2-shell.js` `renderUpdateGroup` |
| **测试夹具迁移** | 既有 `UpdateManifestFallbackTests` / `UpdateManifestApiTests` 的 `ValidManifestJson` 改为用测试进程内存 P-256 私钥先签名（`UpdateTestSigning.SignedJson`）再返回；原两处“签名后字符串 Replace 改 notes”改为签名前传入 notes（否则必然破坏签名） | `UpdateTestSigning.cs`、`UpdateManifestFallbackTests.cs` |

**新增测试 13 条**：
- `UpdateSignatureVerifierTests`（7）：签名正例/缺签名/空清单；非法算法、缺/未知 KeyId；非法签名 Base64/长度；**逐一篡改 11 个签名字段**均 `UPD-SIG-006`、把 KeyId 换另一受信密钥仍失败；错私钥同 KeyId 拒绝；**密钥轮换**（新旧并存→只留新→旧钥吊销→有效期过期/未生效）；内置信任库仅可用 P-256 公钥。
- `UpdateSignatureFetchTests`（4）：`FetchManifestAsync` 拒绝字段齐全但无签名的清单（`UPD-SIG-001`，只取一次清单无资产请求）；拒绝签名后被篡改的清单（`UPD-SIG-006`）；接受签名清单并保留全部字段；清单链未签名主源失败→降级到签名镜像成功（attempt 原因含 `UPD-SIG-001`），全未签名时整体失败、`Manifest=null`。
- `UpdateRollbackFaultInjectionTests`（2）：见下。

## 2. 回滚 / 故障注入证据

| 注入 | 行为与证据 |
|---|---|
| **错签 / 未签名 / 篡改清单** | `FetchManifestAsync` / 清单链在下载任何资产前拒绝（`UPD-SIG-001/006`）；测试断言只发出清单请求；无下载、无替换。 |
| **资产截断** | 先经真实 `FetchManifestAsync` 接受签名清单（v8.0.0），假 CDN 只返回 3000/8192 字节 → `DownloadUpdateAsync` 抛出「下载不完整…声明 8192 字节，实际 3000 字节」；`updates` 目录无任何残留文件（无 dest、无 `.part`）；旧启动器 `.cmd` 字节未变并**真实执行**写出 `OLD-LAUNCHED`；用户存档字节一致。 |
| **替换写入失败 → 回滚 → 旧版可启动** | 在 Windows 上真实执行 `UpdateService.BuildApplyScript(".bat", …)` 生成的脚本：目标旧启动器 `.cmd` 被测试进程以 `FileShare.Read` 独占写保护（模拟占用/写保护），新包合法存在。脚本实测日志（`r10-targeted-tests.txt`）：备份 `copy /Y TARGET BACKUP` 成功（errorlevel 0）→ 替换 `copy /Y NEW TARGET` 失败（errorlevel 1）→ 记录 `state=replace_failed` → `call "%TARGET%"` 执行旧启动器 → 写出 `OLD-LAUNCHED`；断言新版本标记不存在、目标与备份都仍是旧字节、`options.txt` 用户数据无损。 |

**目标测试原始输出**：`D:/Projects/_worktrees/pg-w1-r1-20261225-evidence/r10-targeted-tests.txt`（`通过数: 13`，含 `[r10-write-failure] state=replace_failed …` 的脚本逐步回显与 `[r10-truncated] 更新包下载失败：下载不完整…`）。

## 3. 全量验证结果（执行者自测）

| 验证 | 命令/对象 | 结果 | 原始证据 |
|---|---|---|---|
| 定向 13 条新测试 + 既有更新测试 | `dotnet test --filter "FullyQualifiedName~UpdateSignature\|…UpdateRollback…\|UpdateManifestFallbackTests\|UpdateManifestApiTests\|UpdateRecoveryTests"` | **67 通过 / 0 失败**（含新 13 + 既有更新链 54） | `r10-targeted-tests.txt` |
| 前端 + 闭包 + token 定向 | `node scripts/gates.cjs --only inventory,closure,css-tokens` | PASS（前端 755 通过 / 0 失败，754+1 条 R10-UPDATE 契约；closure PASS；token 71） | 终端输出；全量见下 |
| 全量五道门 | `node scripts/gates.cjs --baseline`（实现提交 `938b6f7` 后） | **exit 0**：`csharp PASS 2115 通过 / 0 失败 / 0 跳过`（2102 + 13 新测试）；`inventory PASS 755 通过 / 0 失败`（754 + 1 新 R10-UPDATE 断言）；`css-tokens 71`；`closure PASS`；`v15 6/6 PASS`；四表 CSS 76,722 B；基线写入 `docs/baseline.md` | `gates-r10-baseline.txt` |
| Release 单文件 EXE + 真实 WebView2 | `dotnet publish …` → `verify-ui-pages-live.cjs` | `UI-PAGES RESULT=PASS uiMode=v2 views=7/7 externalPending=0 exceptions=0 consoleErrors=0 uiAssetFailures=0 productLocalFailures=0` | `live-ui/report.json` |

**前端新增断言（`ui/tests/v2-support-error-card.test.cjs` 的 `R10-UPDATE`）**：更新 API 成功响应必须带 `sha256/sourceCommit/sourceTag/signatureVerified=true/signatureKeyId`；失败分支不得出现 `signatureVerified`；v2 更新面板必须存在 `data-update-provenance/sha256/source-tag/source-commit/signature` 锚点与「清单签名」「已验证 ·」文案。

## 4. 未验证 / 已知边界（必须保留）

1. **内置公钥 `pg-update-2026a` 是本次实现一次性生成后丢弃私钥的占位对公钥**：仓库与测试均无私钥；生产发布前必须由发布方以离线保管的私钥签名清单，或替换/增补 `DefaultTrustedKeys` 中的公钥。当前仓库/外部 `update.json` 并未重新签名——因此对真实线上更新源执行「检查更新」会按设计失败为 `UPD-SIG-001`（**不静默降级**），直到发布方为清单补齐 `signatureAlgorithm: "ES256"`、`keyId`、`signature`（并按规范载荷签名，含 `sourceCommit`/`sourceTag`）。这是有意的不兼容收紧。
2. **未提供发布签名 CLI/脚本**：签名目前只暴露 `UpdateSignatureVerifier.Sign(manifest, ECDsa)` 给工具/测试；未新增 Node/PowerShell 签名器，也未把签名步骤接入 Release 工作流（授权红线内不改 workflows）。
3. **规范化载荷只在 C# 侧实现**；若后续用其他语言写签名工具，必须逐字段复刻长度前缀格式（`pineglow-update-manifest-v1\n` 后每字段 `name=长度:值\n`，sha256 小写、size 不变文化、mandatory true/false、signatureAlgorithm 固定 ES256、keyId 去首尾空白）。
4. **轮换/吊销只在测试中通过显式信任库与 `OverrideTrustedKeysForTest` 验证**；生产默认信任库目前只有一把 KeyId。KeyId 重复时的多密钥回退仅在单次 Verify 循环内生效，未定义在线撤销列表/CRL 获取（纯本地内置）。
5. **回滚注入使用真实 `.bat` 脚本 + 可运行的 `.cmd` 假启动器（win-x64）**，不是真实 50MB 启动器 EXE 的自替换；写入失败通过 `FileShare.Read` 独占模拟，不是磁盘满/杀软拦截；Unix 分支（sh）未在本机验证。未做真实网络下载更新与真实重启进程树验收。
6. **更新说明来源行只在设置 → 更新页、且仅在本次会话点击过「检查更新」并成功返回带来源字段的结果后显示**；v1 旧界面、其它入口与 mock 场景未覆盖该新行（冒烟截图未包含更新溯源区域；`live-ui` 只验证七视图可渲染）。
7. `LocalApiService.Update.cs` 恰为 **600 行**（上限 600），后续任何新增都必须先拆分；四表 CSS 仍为 76,722 B（余量 78 B）。
8. 未改版本号、未改 `.github/workflows/*`、未推送、未合入 main、未打 tag、未发 Release；`FormalPhaseApproval=NOT_GRANTED`。

## 5. 独立复核（另起干净工作树，非执行者目录）

- 工作树：`D:\Projects\_worktrees\pg-w1-r10-qa-20261225` @ `qa/w1-r10-verify-20261225`（从 `ba08104` 切出；验证后已 `git worktree remove` 并删除临时分支）。
- `node scripts/gates.cjs` → **exit 0**：`csharp PASS 2115 通过 / 0 失败 / 0 跳过`；`inventory PASS 755 通过 / 0 失败`；`css-tokens 71`；`closure PASS`；`v15 6/6 PASS`；输出「基线来自 `938b6f7`，此后只改过文档，数字仍然成立」。原始日志：`gates-r10-qa-independent.txt`。
- 说明：独立复核覆盖全部自动化门禁（含新增验签单测、清单入口集成测试与真实 `.bat` 回滚故障注入）；发布 EXE 的七视图 live 由执行者采集，未在独立工作树重采；未在真实网络更新源/真实 50MB 启动器自替换上执行。
