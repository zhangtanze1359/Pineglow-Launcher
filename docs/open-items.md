# 遗留开放项

本页是项目唯一的遗留事项清单，当前保留 **1 项**：**OPEN-09**（旧 Key 风险、风险接受型，无立即动作）；**OPEN-13（Mod 批量更新轮询自身失败后「全部更新」保持禁用）已于 2026-12-21 在 v1.5.3 修复并验证（见正文 OPEN-13 段）**；**OPEN-11（Carlos 门禁缺已合并改动负对照支持）已于 2026-12-10 销项**（保留销项行备查，见总览）；**OPEN-10（CDN 发布链）与 OPEN-12（CDN 对象名固定桶根导致版本互相覆盖）均已于 2026-12-10 实发验收后销项并移出**；OPEN-02、OPEN-03、OPEN-04、OPEN-05、OPEN-07、OPEN-08 此前均已销项。文档整理日期：**2026-12-21（UTC+08）**。

> **证据边界**：OPEN-05 已于 2026-11-23 完成技术复验、合入、目标分支参数行为确认与销项复核（技术 41/41），其「合入早于批准」的顺序偏差经编排方[正式决定追认](handoff/DECISION-2026-11-23-open05-approval-order.md)后销项，证据见 [OPEN-05 执行证据](evidence/2026-11-22-open05/README.md)。OPEN-02 已于 2026-11-22 经 Codex 第 4 轮独立复验通过后合入 `main@8827b71`，按规则移出，证据见 [OPEN-02 执行证据](evidence/2026-11-22-open02/README.md)。**OPEN-04 已于 2026-11-23 经编排方签定销项**：技术复跑未复现，7 轮独立复核均未推翻该结论，接受其覆盖与风险说明，证据见 [OPEN-04 销项决定](handoff/DECISION-2026-11-23-open04-closeout.md) 与 [OPEN-04 复跑证据](evidence/2026-11-23-open04/README.md)。**OPEN-03 已于 2026-11-23 销项并已实际发布**：v1.0.6 已打 tag 并创建 Release，独立复核经编排方授权豁免（非独立复核结论），见 [OPEN-03 销项签定](handoff/DECISION-2026-11-23-open03-closeout.md) 与 [发布后验证](evidence/2026-11-23-v106-release/README.md)。**OPEN-08 已于 2026-11-24 销项**：内嵌 Key 改为构建期注入，源码树零字面量；3 轮复核累计 7 条问题全部修复并实测，**三轮均未给 PASS，由编排方裁定接受**，见 [OPEN-08 销项决定](handoff/DECISION-2026-11-24-open08-closeout.md)。**OPEN-07 已于 2026-11-24 销项**：Gitee 主源从 404 修复为 200（旧 token 失效所致，非「未做」），产品经默认链成功取到清单且 `usedFallback=False`，见 [OPEN-07 修复记录](evidence/2026-11-24-open07/README.md)。**OPEN-09 已于 2026-11-24 登记**：旧 CurseForge Key 经评估**编排方决定接受其继续有效**（CurseForge 后台不提供删除入口），见 [决定记录](handoff/DECISION-2026-11-24-old-key-accepted.md)。
>
> 2026-11-24 实测：`node scripts/check-release-consistency.cjs` → `exit=0`（csproj `1.0.7` / 说明 `v1.0.7.md` / 最新 tag `v1.0.7` **三方一致**）。`FormalPhaseApproval=NOT_GRANTED`，技术通过不等于合入批准或发布批准。

## 一、优先级与执行总览

建议顺序：**OPEN-09**（风险接受型，无立即动作；四触发条件复评见正文 OPEN-09 段）。OPEN-13 已于 2026-12-21 修复（v1.5.3，见正文）；OPEN-11、OPEN-12 均已于 2026-12-10 销项。

| ID | 类型 | 状态 | 当前阶段 | 下一步与启动条件 |
| --- | --- | --- | --- | --- |
| [OPEN-13](#open-13--mod-批量更新轮询自身失败后全部更新保持禁用已知低危遗留) | 已知低危遗留 / 交互状态残留 | **已修（2026-12-21，v1.5.3）** | `ui/js/mods-packs.js` poll catch 与 `upd.check.onclick` 显示候选前复位 `upd.all.disabled=false`；新增 `ui/tests/v153-open13-poll-recovery.test.cjs`（2 条回归） | 见正文 OPEN-13 段修复记录与 `docs/handoff/v1.5.3-fixes-2026-12-21.md` |
| [OPEN-09](#open-09--旧-curseforge-key-继续有效编排方已接受风险) | 安全 / 风险接受 | **已接受风险** | 旧 Key 仍在公开历史与已发布二进制中，且 CurseForge 侧仍有效（平台无删除入口）。**编排方 2026-11-24 决定接受**，不再尝试吊销 | 仅在以下情况重新评估：配额异常消耗 / Key 被平台封禁 / 平台新增删除入口 / 用户规模显著增长 |
| [OPEN-10](#open-10--gitee-发布镜像附件上传超时issue-3) | 发布基础设施 / 更新链 | **已销项（2026-12-10）** | CDN 发布链已在真实发版跑通：v1.0.13（run `48358442248`）与 v1.0.14（run `48359025027`）均上传成功、ETag=MD5 校验通过、Gitee `update.json` 写入成功；本地 `check-gitee-mirror.mjs --cdn-base … --full` 七项全绿（exit 0） | 见下方销项记录；遗留的对象名覆盖问题转入 [OPEN-12](#open-12--cdn-对象名固定桶根导致版本互相覆盖2026-12-10) |
| [OPEN-11](#open-11--carlos-门禁缺已合并改动负对照支持2026-12-09) | 门禁工具 / Carlos | **已销项（2026-12-10）** | 真实已合并改动 live PASS：`baseRef` 路线①落地、回归 4/4、local 与 root 市场版复跑均 `verdict=PASS`；证据链见正文 OPEN-11 段 | 见下方销项记录 |
| [OPEN-12](#open-12--cdn-对象名固定桶根导致版本互相覆盖2026-12-10) | 发布基础设施 / 更新链 | **已销项（2026-12-10）** | `release.yml` 的 CDN key 改为 `releases/v<version>/<exe>` 且 CDN 上传改为 fail-closed；v1.0.15（run `48372432669`）与 v1.0.16（run `48375501212`）连续两次按版本目录实发成功，两版对象互不覆盖，清单/Gitee `update.json` 三方一致，`--full` exit 0；缺 Secrets 时步骤 `exit 1` 已本地模拟验证 | 见下方销项记录与 [v1.0.16 销项证据](evidence/2026-12-10-open12-v1016/README.md) |

## 二、逐项执行与验收

## OPEN-09 · 旧 CurseForge Key 继续有效（编排方已接受风险）

### 决定与依据

**编排方 2026-11-24 决定：接受现状，不再尝试吊销旧 Key。**

完整决定记录：[DECISION-2026-11-24-old-key-accepted.md](handoff/DECISION-2026-11-24-old-key-accepted.md)

### 事实

| 项 | 状态 |
| --- | --- |
| 旧 Key（已脱敏，值已移除） | **仍在 CurseForge 侧有效**（三轮间隔测试均 200） |
| 在 GitHub 历史 17 个提交中 | 🔴 无法清除 |
| 在 v1.0.4 / v1.0.5 / v1.0.6 二进制中 | 🔴 无法撤回 |
| 是否曾被滥用 | ⚪ 未核实，无法核实 |
| v1.0.7 及更新版本 | ✅ 使用新 Key，与旧 Key 无关 |

### 为什么无法吊销

**CurseForge 后台不提供删除 API Key 的功能**——只有 `Regenerate`。
实测 `Regenerate` 之后旧 Key **仍然有效**（3 轮间隔测试，新旧同时 200）。

### 复查触发条件

1. CurseForge 配额出现异常消耗
2. 旧 Key 被平台封禁
3. 平台新增删除/吊销入口
4. 项目用户规模显著增长

### 2026-12-10 四条件复评（L1）

**结论：四个触发条件均未触发，维持「风险已接受」，状态不变。** 本次复评只做公开信息与仓库数据核对，未登录 CurseForge console、未调用旧 Key。

1. **配额异常消耗 — 未触发。** 没有 console 凭据，无法直接读取用量统计；仓库 issue 中没有 CurseForge 403 / 配额相关反馈。既没有「异常消耗」的证据，也没有「已核实正常」的证据，只能记为「无异常信号」。
2. **旧 Key 被平台封禁 — 未触发。** 用户侧没有「CurseForge 全部失败 / 缺 Key」类反馈；未主动用旧 Key 探测，避免额外消耗配额。若旧版本用户开始集中报告 401 / 403，立即重评。
3. **平台新增删除/吊销入口 — 未触发。** 2026-12-10 核对官方 3rd Party API 文档与支持文章：仍只有申请 Key、Regenerate 与账号删除，没有单独的 API Key 删除/吊销入口。
   - <https://support.curseforge.com/en/support/solutions/articles/9000208346-about-the-curseforge-api-and-how-to-apply-for-a-key>
   - <https://support.curseforge.com/en/support/solutions/articles/9000207405-curseforge-3rd-party-api-terms-and-conditions>
   旁证：平台于 2026-06-10 公告「CurseForge CDN 文件下载需 API Key，2026-07-16 起强制」，说明 Key 在收紧使用而不是提供删除入口；该变更影响下载链，不改变本条判断。
   - <https://blog.curseforge.com/introducing-api-key-authentication-for-curseforge-file-downloads/>
4. **用户规模显著增长 — 未触发。** 2026-12-10 读取 GitHub：1 star、0 fork；16 个 Release 的资产累计下载 379 次。仍属小规模，不构成「显著增长」。

**下次复评**：任一触发条件出现时，由 L1 重评并交 L0 / L4；不设固定周期，不做无触发条件的反复检查。

### 记录边界

**这是「风险已接受」，不是「风险已消除」。** 引用时说「已知泄露、经评估接受」，不要写成「已修复」。

## OPEN-13 · Mod 批量更新轮询自身失败后「全部更新」保持禁用（已知低危遗留）

- **状态**：**已修（2026-12-21，v1.5.3）**。2026-12-17 登记为低危遗留，2026-12-21 在 `fix/v1.5.3-20261221` 修复并合入 main（commit `d77aa03`，见 `docs/handoff/v1.5.3-fixes-2026-12-21.md`）。
- **修复记录（2026-12-21）**：`ui/js/mods-packs.js` `poll()` 的 catch 中复位 `upd.all.disabled=false`；`upd.check.onclick` 显示候选前也复位 `upd.all.disabled=false`（历史残留 disabled 也能恢复）。回归 `ui/tests/v153-open13-poll-recovery.test.cjs`：`getBatchUpdate` reject → 状态栏 network down → 按钮可点 → 重新检查 → 再次打开决策层 → 第二次批量更新成功；残留 disabled 重新检查后复位。全量 gates C#1951/前端822/CSS235/v15 6/6。
- **类型 / 严重度**：已知低危遗留（交互状态残留）；verifier 评为 low 观察项，不属本轮确认缺陷分级（P0–P3），未计入已修计数。
- **现象**：Mod 批量更新进行中（进入 `startBatch` 时 `#modUpdateAll.disabled = true`）时，若轮询 `SG.api.getBatchUpdate(inst.id, jobId)` **自身 reject**（如网络抖动 `Error('network down')`），状态栏显示「检查更新失败：network down」，但 `#modUpdateAll` 仍可见且保持 `disabled=true`；随后点 `#modCheckUpdates` 仍能查出候选（文案「全部更新（1）」、按钮可见），但按钮点不动、无法再次发起批量更新，只能关闭 Mod 抽屉重开。正常终态（`ok`/`cancelled`/`partial`）与 `startBatchUpdate` 抛错分支均能复位；缺陷仅在**轮询阶段的 catch**（`getBatchUpdate` resolve 为 running/cancelling 时保持 disabled 是防重复的预期行为）。
- **根因定位**：`ui/js/mods-packs.js:243`（v1.5.1 集成树行号）——`poll()` 的 `catch (err) { setStatus(t('mod.updateCheckFailed') + (err.message || '')); }` 只写状态栏，未复位 `upd.all.disabled`（在 `:211` 置 true）；`:206` 的检查更新 catch 也不复位该按钮，因此重新检查出候选后按钮仍为 disabled。该路径在 v1.5.0 `main@5f987ca` 已存在（修前既有），不属 BUG-05 验收 1–5 的覆盖范围。
- **证据**：`docs/handoff/v1.5.1-verification-2026-12-17.md` §6.1 OBS-01；复核者探针 `D:/Projects/_worktrees/pg-verify-v151-20261217-evidence/reviewer-probes.cjs` → 同目录 `reviewer-probes.log` 的 `OBS_poll_error_disabled`：`afterPollError={startCount:1,pollCount:1,hidden:false,disabled:true,status:"检查更新失败：network down"}`；`afterRecheck={hidden:false,disabled:true,text:"全部更新（1）",startCount:1}`。证据目录位于仓库外、按约定不入库。
- **本轮不修原因**：独立复核判 low、非阻断（BUG-05 验收 1–5 已 PASS、5/5 确认缺陷通过）；本轮 DoD 与 D-2 范围仅 5 条确认缺陷（BUG-01/04/05/02/03），不夹带范围外修复；该路径为修前既有，不由本轮改动引入；captain 2026-12-17 裁决不纳入本轮，登记为下一补丁候选。
- **建议处置（下一补丁）**：在 `poll()` 的 catch 中按终态/存活守卫复位 `upd.all.disabled = false`（或至少在 `upd.check.onclick` 显示候选前复位），并补可判别回归（`getBatchUpdate` reject → 再检查候选 → `#modUpdateAll.disabled === false` 且点击可重新打开决策层/再次 `startBatchUpdate`），同时保持 `running`/`cancelling` 期间 disabled 防重复。是否升为确认缺陷与排期由后续补丁任务决定。

## OPEN-10 · Gitee 发布镜像附件上传超时（issue #3）

### 状态与影响

- 状态：**已销项（2026-12-10，实发验收通过）**。根因已定位，止血已完成；provider 选型与预研脚本完成；2026-12-09 控制台建桶并匿名验证；2026-12-10 子账号 `zane` 的 CAM 策略 `PineglowReleaseCOS` resource 修正为 `uid/<APPID>` 后 `healthcheck/ping.txt` 真实 PUT / GET 均 200；同日 GitHub Secrets 配齐 7 项、`release.yml` 接入 CDN 上传（exe 走 COS，Gitee 仅写轻量 update.json）。**真实发版跑通：v1.0.13（run `48358442248`）与 v1.0.14（run `48359025027`）均 `uploaded=true`、ETag=MD5 一致、Gitee `update.json` 写入成功；本地 `check-gitee-mirror.mjs --cdn-base … --full` 七项全绿 exit 0。** 证据见 [OPEN-10 实发验收证据](evidence/2026-12-10-open10/README.md)。

#### 销项记录（2026-12-10）

| 环节 | 证据 |
| --- | --- |
| 第一次运行 | run `48349082557` `release` 失败：缺 `release-notes/v1.0.13.md`，`get-release-notes.ps1` 抛错（verify 通过） |
| 第二次运行 | run `48354615270` 作业成功但 CDN 未上传：`cdn-status.json` = `uploaded:false`、`node exit 2`、`fetch failed` at `publish-cdn.mjs:194` |
| 修复 | `publish-cdn.mjs` PUT 改 `node:https` 流式（120 秒无进展才中止，每 10 MB 打速率）；CI 改 `--verify etag`（COS ETag=MD5，零下载全文校验）；`release.yml` 加 `timeout-minutes: 45` |
| 第三次运行（v1.0.13） | run `48358442248`：`verify` 3m58s/成功，`release` 全绿；上传 **875.1 秒、60 KB/s**，`ETag=MD5 一致 9184c478…`；Gitee `update.json` 写入成功 |
| 并行发版（v1.0.14） | run `48359025027` 全绿；上传 **870.8 秒、60 KB/s**，`ETag=MD5 一致 dd699b7a…`；桶内最终对象与清单均为 1.0.14 |
| 独立复验 | `check-gitee-mirror.mjs --cdn-base https://pineglow-launcher-1555369029.cos.ap-guangzhou.myqcloud.com --full` → 版本/大小/SHA256/CDN 归属/可达/全文 SHA256 七项全绿，exit 0 |
| 根因（传输层） | undici `fetch` 默认 `headersTimeout=300s`；实测 runner→COS 上行 58–60 KB/s，51.1 MB 需 ~870 秒，300 秒必被中止。同一带宽下 53 MB 需 ~890 秒，也正是 v1.0.10/v1.0.11 撞 Gitee 900 秒超时的原因 |

- 桶信息（2026-12-09 创建）：`pineglow-launcher-1555369029`，`ap-guangzhou`，默认域名 `https://pineglow-launcher-1555369029.cos.ap-guangzhou.myqcloud.com`；访问权限公有读私有写、单 AZ、版本控制关闭。匿名 `GET /` → `403 AccessDenied`；匿名 `GET /__cindy_probe_does_not_exist__.txt` → `404 NoSuchKey`（桶不存在会返回 `NoSuchBucket`，故同时证明桶存在且匿名可读对象）。
- 现象：`release.yml` 的 `Mirror to Gitee (optional)` 步骤在 GitHub runner 上传 53 MB exe 时两次各 900 秒超时（0 字节）；该步为 optional，整条 run 仍记 `success`，只有一行 `::error::`。
- 影响：附件未上传 → manifest 未改写 → Gitee 仓库根 `update.json` 未更新。客户端更新链「配置源 → Gitee `update.json` → GitHub `manifest.json`」**首个成功即停**，所以 1.0.9 及更早的用户曾静默收不到 1.0.10 / 1.0.11，界面显示「已是最新」而不是报错。
- 止血：2026-12-09 已用 `scripts/mirror-gitee.mjs` 本机补传 v1.0.10 / v1.0.11，`update.json` = 1.0.11，下载 exe 复算 SHA256 与清单一致。

### 根因

- 鉴别实验（2026-12-09）：用与 CI 完全相同的请求形态（`curl.exe` + `Authorization: token` 头 + `-F`，不带 `access_token` 字段），本机 `HTTP 201`、**52.85 秒**传完；同一命令在 GitHub runner 两次各 900 秒、0 字节。排除鉴权 / 接口拒收，根因是 **runner（Azure）到 Gitee 的传输链路**。
- 历史叠加因素：v1.0.3～1.0.6 token 过期（CI 当时未创建 release）；v1.0.7 `$token.Replace('', '\')` 空字符串崩溃；v1.0.8 curl 6（DNS）。
- 完整证据见 GitHub issue #3 及其 4 条评论。

### 排期

- 绑定**下一个发版轮次**落地：首选 v1.1.0（26.4）；若 26.4 未进入 piston-meta 且期间有必须发版的修复，则开 v1.0.12 维护版一并落地。
- 不为该修复单独发一个没有用户可见内容的版本。
- 预研与实现可以在隔离工作树的分支上提前做，不推 `main`；非发版轮次不动 `.github/workflows/*`（用户 2026-12-09 约束）。

### 落地步骤

1. **决策（已完成，2026-12-09）**：选腾讯云 COS 中国大陆地域（广州 / 上海优先）+ 默认域名。理由：2024 年后新桶只支持 virtual-hosted；默认域名对 exe 直接下载且不要求备案域名；国内直连速度优于 R2 / AWS；55 MB × 100 次下行约 2.75–3.3 元。密钥、账单与落地轮次（v1.1.0 或 v1.0.12 维护版）待建桶时确认。
2. **预研**（非发版轮次，仅分支）：~~建 bucket（公共读、禁止列举）~~（2026-12-09 已完成：`pineglow-launcher-1555369029`，匿名列举 403、匿名读对象通过）；`scripts/publish-cdn.mjs` 原型已完成；本地真实上传验证 URL、`sha256`、国内速度待凭证；分支内改 `release.yml` 并本地校验。
3. **发版轮次**（需授权）：配置 GitHub Secrets（AccessKey / SecretKey / bucket / 基础 URL）；新增 CDN 上传步骤；manifest 两处 `url` 改为 CDN、`fallbackUrl` 保持 GitHub；`update.json` 仍写 Gitee；`check-gitee-mirror.mjs` 改为按 CDN 校验；上传失败回退 GitHub 并明确降级。
4. **收尾**：更新 `docs/gitee-mirror-checklist.md` 为 CDN 版；一次真实发版走通后销项。

### 凭证配置步骤（可勾选清单）

> 完成一项勾一项；勾选状态只用于人工跟踪，不要把 SecretId / SecretKey 的真实值写进本文件。

- [x] **1. 创建最小权限密钥**：已建子账号 `zane`（`100056266601`）及自定义策略 `PineglowReleaseCOS`（策略 ID `297324409`），关联给 zane；已换成运行期片段，当前含 `PutObject` / `GetObject` 等对象级操作。密钥放仓库外（本机为 `%USERPROFILE%/.cindy/cos-credentials.json`）。2026-12-10 修正 resource 后实测生效（见下方第 1 步说明）。
- [x] **2. 记录 APPID**：APPID `1555369029`，桶名 `pineglow-launcher-1555369029`，地域 `ap-guangzhou`（2026-12-09 控制台确认）。**不要使用文档示例 `1250000000`；必须从控制台「存储桶列表」复制完整桶名。**
- [ ] **3. 配置本地环境变量**：按下方「第 3 步 .env 示例模板」创建本地 `.env`（放在仓库外），或直接设进程 / 用户级变量；**不要把 `.env` 放进仓库或提交**。
- [ ] **4. 验证凭证与发布链路**：2026-12-10 已跑通 `healthcheck/ping.txt` 签名 PUT（200）与带签名 GET 读回（200，内容 `ping`），证明凭证与最小权限策略生效。剩余：真实 exe 上传 + `--verify-only` + `check-gitee-mirror --cdn-base … --full` 待发版轮次验收；`--dry-run` 不能代替鉴权验证。
- [x] **5. 建桶与策略**：建桶完成（2026-12-09）：公有读私有写、单 AZ、版本控制关闭；匿名 `GET /` 返回 `403 AccessDenied`（列举已禁止），匿名 `GET /__cindy_probe_does_not_exist__.txt` 返回 `404 NoSuchKey`（匿名可读对象）。未单独加 Deny 策略——控制台预设已实测禁止匿名列举；若后续调整权限需复查。`healthcheck/ping.txt` 上传（PUT 200）与读回（GET 200）已于 2026-12-10 补做通过。失败回滚见下方「第 5 步 失败回滚方案」。
- [x] **6. CI 接入（2026-12-10 完成，同日实发验收）**：7 项 Secrets（`CDN_S3_ENDPOINT` / `CDN_S3_REGION` / `CDN_S3_BUCKET` / `CDN_S3_ADDRESSING` / `CDN_S3_ACCESS_KEY` / `CDN_S3_SECRET_KEY` / `CDN_PUBLIC_BASE`）已写入 GitHub 仓库（值不进仓库/日志）；`release.yml` 新增「Upload exe to CDN」步骤（失败用 `::error::` 标红但不阻断 Release），Gitee 镜像改为只写轻量 update.json（不再传 53MB exe）。**真实发版按「第 6 步 验收勾选清单」复验通过**：v1.0.13 / v1.0.14 两次运行 `uploaded=true`、ETag=MD5 一致；本地 `--full` 七项全绿。
- [ ] **7. 安全边界**：SecretId / SecretKey 不进仓库、不进聊天、不进构建日志；如泄露立即在 CAM 禁用并轮换；建桶用的临时密钥在完成后回收。

> 7 项全部勾选后，按下方「验收条件」做发版验证；通过后再改 OPEN-10 状态并销项。

#### 第 1 步 CAM 策略片段

> `APPID` 与桶名按实际值替换。**CAM 用户策略与桶策略的资源都用 `uid/<APPID>` 写法**（`qcs::cos:<region>:uid/<APPID>:<bucket>/*`）。关键坑（2026-12-10 实测）：`uid/` 后面必须是 **APPID（`1555369029`）**，不是主账号 UIN（`100056256168`）——写成 UIN 时策略语法看着对、也关联到了子账号，但签名 PUT 一直 `403 AccessDenied`；改为 APPID 后立刻 `200`。标准 COS 创建桶的 CAM Action 是 `cos:PutBucket`，不要写成 `cos:CreateBucket`。

**建桶期（临时密钥，建桶完成后回收）**

```json
{
  "version": "2.0",
  "statement": [
    {
      "effect": "allow",
      "action": [
        "cos:PutBucket",
        "cos:PutBucketACL",
        "cos:PutBucketPolicy",
        "cos:HeadBucket",
        "cos:PutObject",
        "cos:GetObject",
        "cos:DeleteObject"
      ],
      "resource": [
        "qcs::cos:ap-guangzhou:uid/<APPID>:pineglow-launcher-<APPID>/*"
      ]
    }
  ]
}
```

**运行期（建桶完成后替换，最小权限）**

```json
{
  "version": "2.0",
  "statement": [
    {
      "effect": "allow",
      "action": [
        "cos:PutObject",
        "cos:GetObject"
      ],
      "resource": [
        "qcs::cos:ap-guangzhou:uid/<APPID>:pineglow-launcher-<APPID>/*"
      ]
    }
  ]
}
```

> 第 4 步若用 `GetBucket` 而非 `HeadBucket` 验证，建桶期策略需临时加 `cos:GetBucket`；只做 `HeadBucket` 时无需列桶权限。

#### 第 3 步 .env 示例模板

> 模板只含公开的桶名 / 地域 / 域名；`SecretId` / `SecretKey` 用占位符，填好后不要提交。仓库 `.gitignore` 已补 `.env` 忽略（`.env` / `.env.*` 一律忽略，仅 `.env.example` / `.env.sample` / `.env.template` 模板例外；仓库根 `cdn.env` 同拦），真实凭证仍放仓库外（例如 `%USERPROFILE%\.pineglow\cdn.env`）。

```dotenv
# OPEN-10 · 腾讯云 COS（广州）
# 桶已建：pineglow-launcher-1555369029；密钥只填本地，不要提交
CDN_S3_ENDPOINT=https://pineglow-launcher-1555369029.cos.ap-guangzhou.myqcloud.com
CDN_S3_REGION=ap-guangzhou
CDN_S3_BUCKET=pineglow-launcher-1555369029
CDN_S3_ADDRESSING=virtual
CDN_S3_ACCESS_KEY=<SecretId>
CDN_S3_SECRET_KEY=<SecretKey>
# 可选：仅临时凭证需要
# CDN_S3_SESSION_TOKEN=
CDN_PUBLIC_BASE=https://pineglow-launcher-1555369029.cos.ap-guangzhou.myqcloud.com
```

> `publish-cdn.mjs` 只读 `process.env`，不会自动加载 `.env`。本机 Node 20.20.2 可用 `node --env-file=<本地 .env 路径> scripts/publish-cdn.mjs --file <exe> --key <key>`，或在 PowerShell 中逐行设置 `$env:...` 后再运行。

#### 第 4 步 验证命令清单

> 在仓库根目录运行；`$EnvFile` 指向本地 `.env`（建议放在仓库外）。命令 2 会写一个 `healthcheck/ping.txt` 测试对象，命令 4 才会写真实 exe；其余为只读校验。

```powershell
# 在仓库根目录运行；先指向本地 .env（建议仓库外）
$EnvFile = "$env:USERPROFILE\.pineglow\cdn.env"
$Base = "https://pineglow-launcher-1555369029.cos.ap-guangzhou.myqcloud.com"

# 1) 环境变量齐全（只打印键名和 OK/MISSING，不打印密钥值）
Test-Path $EnvFile
node --env-file="$EnvFile" -e "for (const k of ['CDN_S3_ENDPOINT','CDN_S3_REGION','CDN_S3_BUCKET','CDN_S3_ADDRESSING','CDN_S3_ACCESS_KEY','CDN_S3_SECRET_KEY','CDN_PUBLIC_BASE']) console.log(k, process.env[k] ? 'OK' : 'MISSING')"

# 2) 凭证连通性：上传 healthcheck/ping.txt，脚本自动匿名下载并复算 SHA-256
"open10 $(Get-Date -Format o)" | Set-Content -LiteralPath "$env:TEMP\open10-ping.txt" -Encoding utf8
node --env-file="$EnvFile" scripts/publish-cdn.mjs --file "$env:TEMP\open10-ping.txt" --key healthcheck/ping.txt

# 3) 匿名访问边界：列举 403、对象 200、缺失对象 404
curl.exe -s -o NUL -w "%{http_code}\n" "$Base/?list-type=2"
curl.exe -s -o NUL -w "%{http_code}\n" "$Base/healthcheck/ping.txt"
curl.exe -s -o NUL -w "%{http_code}\n" "$Base/__open10_missing__.txt"

# 4) 发布产物：上传 exe 并匿名复算（替换 <exe 路径> 与 <tag>）
$Exe = "<exe 路径>"
$Tag = "<tag，如 v1.1.0>"
$Key = "releases/$Tag/Pineglow-Launcher-win-x64-single-file.exe"
node --env-file="$EnvFile" scripts/publish-cdn.mjs --file "$Exe" --key "$Key"

# 5) 已有 URL 单独复验（替换 <sha256> 与 <bytes>）
node scripts/publish-cdn.mjs --verify-only --url "$Base/$Key" --expect-sha256 "<sha256>" --expect-size "<bytes>"

# 6) 更新链四项 + 全文 SHA256
node scripts/check-gitee-mirror.mjs --tag "$Tag" --cdn-base "$Base/releases/$Tag" --full

# 7) 国内下载速度（可选，会下载完整 exe）
curl.exe -L -o NUL -w "time=%{time_total}s speed=%{speed_download}B/s\n" "$Base/$Key"
```

预期结果：

- 第 1 条：7 个键全部 `OK`，`Test-Path` 为 `True`
- 第 2 条：出现 `✔ HTTP 200 … sha256=…`，最后一行是 `完成：把 manifest...`；上传失败会返回非 0
- 第 3 条：依次输出 `403` / `200` / `404`
- 第 4 条：出现 `✔` 和公共读 URL，最后一行同上
- 第 5 条：`✔`，大小与 SHA-256 均与上传时一致
- 第 6 条：末行 `OK：更新源与 GitHub <tag> 一致。`
- 第 7 条（可选）：输出 `time=… speed=…`，速度可接受即通过

> `publish-cdn.mjs --dry-run` 只做本地签名预检，不联网、不验证凭证；不要用它代替第 2 条。验证完成后到控制台删除 `healthcheck/ping.txt`（脚本目前只上传 / 校验，不含删除）。

#### 第 5 步 失败回滚方案

> 适用：建桶、ACL / 桶策略、匿名读写验证失败，或发布时 CDN 上传 / 自检失败。原则：先停发版，保留 Gitee + GitHub 旧链；**不直接删桶、不删 Release 对象**，除非确认无引用且用户明确同意。

**1. 先定位失败类型（只读探测）**

```powershell
$Base = "https://pineglow-launcher-1555369029.cos.ap-guangzhou.myqcloud.com"

# 期望 403；若 200，匿名列举未被禁止
curl.exe -s -o NUL -w "list=%{http_code}\n" "$Base/?list-type=2"

# 期望 200；若 403，公有读未生效或对象不存在
curl.exe -s -o NUL -w "ping=%{http_code}\n" "$Base/healthcheck/ping.txt"

# 期望 404；若 403，ACL / 策略异常
curl.exe -s -o NUL -w "missing=%{http_code}\n" "$Base/__open10_missing__.txt"
```

> 需要看错误码时，把对应命令的 `-o NUL` 去掉再跑一次；响应体 XML 的 `Code`：`NoSuchBucket` = 桶不存在，`NoSuchKey` = 桶存在但对象不存在，`AccessDenied` = 权限拒绝。

**2. 按失败类型处置**

1. **建桶失败 / 桶不存在**：检查 CAM 是否授予 `cos:PutBucket`，核对 APPID、桶名、地域；没有桶就不存在“回滚”，修正后重试。不要连续创建多个近似桶名。
2. **匿名列举未被禁止（返回 200）**：按 `docs/gitee-mirror-checklist.md` 第 6 节加显式 `Deny` 桶策略（匿名 `GetBucket` / `GetBucketObjectVersions`），再测 `?list-type=2` 应为 403。若仍无法禁止，把 ACL 改为私有、**放弃本轮 CDN**，不要带病上线。
3. **匿名读对象失败（ping 返回 403）**：把桶 ACL 调整为公有读私有写，或加只允许匿名 `GetObject` 的桶策略；用已知对象重测 200。仍失败则放弃本轮 CDN。
4. **桶名 / 地域建错**：新建正确桶，更新 `.env` 的 `CDN_S3_BUCKET` / `CDN_S3_ENDPOINT` / `CDN_PUBLIC_BASE` 和文档中的 `$Base`；新桶验证通过前保留旧桶。旧桶只有在**空桶、无任何清单引用、且用户明确同意**后才删除。
5. **凭证失效 / 泄露**：立即在 CAM 禁用并轮换 SecretId / SecretKey，更新本地 `.env`（或 GitHub Secrets），重跑第 4 步命令清单；不要复用已泄露的密钥。
6. **签名 PUT 一直 `403 AccessDenied`（密钥、策略关联都看着对）**：优先核对 CAM 策略 `resource` 中 `uid/` 后面是不是 **APPID `1555369029`**，而不是主账号 UIN `100056256168`。2026-12-10 的坑就在这里：策略语法合法、也已关联子账号 zane，但写成 UIN 时对象级签名请求一律 403；改成 APPID 后 PUT / GET 立刻 200。确认后再复核子账号的策略关联与 action 是否含 `cos:PutObject`。
7. **已写入 CDN URL 后自检失败**：把 `manifest.json` 的 CDN `url` 回退到 GitHub Release 地址（`fallbackUrl` 保持 GitHub）；把 `update.json` 的 `url` 与 `version` 回退到上一个已验证版本（仍留 Gitee）；跑 `node scripts/check-gitee-mirror.mjs`（不带 `--cdn-base`）确认旧链可用。**不要删 tag、不要重打 tag**。
8. **发版 workflow 的 CDN 步骤失败（未来接入后）**：保持该步骤 optional / 不阻断主链，回退到 Gitee + GitHub 旧链；不要用 `continue-on-error` 或放宽超时掩盖失败。

**3. 清理与记录**

- 只删除 `healthcheck/ping.txt` 和本次产生的、未被任何清单引用的测试对象；已被清单引用的发布对象不要删，GitHub Release 资产另行处理。
- 在 `docs/open-items.md` 的 OPEN-10 段落记录：失败类型、实际命令、HTTP 状态 / 响应 Code、涉及桶与对象、处置动作、是否回退旧链、时间。
- 回退旧链后必须重跑 `check-gitee-mirror.mjs` 四项全绿，才能认为恢复到可用状态。

#### 第 6 步 验收勾选清单

> 适用：下一个发版轮次完成真实发布时逐项验收（首选 v1.1.0；若 26.4 未上线且有必须发版的修复，则 v1.0.12 维护版）。本清单只记录是否达标，不代表本轮已执行；全部勾选并经独立复验后，才可把 OPEN-10 状态改为销项并移出本清单。任一项失败先按「第 5 步 失败回滚方案」处置，不得带病上线。

**1. 前置与安全**

- [ ] 发版轮次与目标版本已授权确认；本项不单独为 CDN 发一个没有用户可见内容的版本。
- [ ] GitHub Secrets 已配置运行期值（至少 `CDN_S3_ACCESS_KEY` / `CDN_S3_SECRET_KEY` / `CDN_S3_BUCKET` / `CDN_S3_ENDPOINT` / `CDN_PUBLIC_BASE`）；若经环境变量传入，`CDN_S3_REGION=ap-guangzhou`、`CDN_S3_ADDRESSING=virtual` 亦已就绪且与桶 `pineglow-launcher-1555369029` 一致。密钥值不进仓库、不进聊天、不进构建日志，本地 `.env` 仍放在仓库外。
- [ ] CAM 已换成运行期最小权限（只保留 `cos:PutObject` / `cos:GetObject`）；建桶期临时密钥已回收或禁用，无多余的列桶 / 删桶权限残留。
- [ ] 发布前旧链基线已记录：当前 GitHub Release 资产、两个 `manifest.json` 的 `url` / `fallbackUrl`、Gitee `update.json` 的 `version`，确保失败时可回退且有据可查。
- [ ] workflow 只在发版轮次改动，且不降低既有通过条件：不加 `continue-on-error`、不放宽超时、不删步骤来掩盖 CDN 失败；CDN 步骤失败必须在日志中明确可见并触发下方回滚 / 降级，不得静默记为成功。

**2. 上传与内容一致性（对应第 4 步命令 1–5）**

- [ ] 7 个环境键全部为 `OK`（`CDN_S3_ENDPOINT` / `CDN_S3_REGION` / `CDN_S3_BUCKET` / `CDN_S3_ADDRESSING` / `CDN_S3_ACCESS_KEY` / `CDN_S3_SECRET_KEY` / `CDN_PUBLIC_BASE`），输出不含密钥值。
- [ ] `healthcheck/ping.txt` 上传后脚本匿名复算通过（`✔ HTTP 200 … sha256=…`），且验证后已在控制台删除该测试对象。
- [ ] 真实 exe 已上传至 `releases/<tag>/Pineglow-Launcher-win-x64-single-file.exe`，脚本输出 `✔` 与公共读 URL，退出码为 0。
- [ ] `--verify-only` 按同一 URL 单独复验通过，大小与 SHA-256 与上传时一致。
- [ ] 匿名边界复测仍为列举 `403` / 已知对象 `200` / 缺失对象 `404`，公有读私有写与禁止匿名列举未被本轮改动破坏。

**3. 更新链与清单（对应第 4 步命令 6）**

- [ ] GitHub Release 的 `<tag>` 资产可读，exe 的 `size` 与 `digest`（或 `manifest.json` 的 `sha256` / `size`）已记录为基准值。
- [ ] 两个 `manifest.json` 的 `url` 指向 CDN、`fallbackUrl` 保持 GitHub Release；Gitee `update.json`（仍写在 Gitee 仓库根）的 `version` 等于最新 tag（去 `v`），`size` / `sha256` 与 GitHub 基准一致，`url` 以 CDN 为前缀。
- [ ] `node scripts/check-gitee-mirror.mjs --tag "<tag>" --cdn-base "<CDN_BASE>/releases/<tag>" --full` 退出码为 0，末行 `OK：更新源与 GitHub <tag> 一致。`（版本 / 大小 / SHA256 / 附件可达 / 全文 SHA-256 全绿）。
- [ ] Gitee `update.json` 匿名可读（HTTP 200），且客户端默认链（Gitee 清单 → GitHub `manifest.json` → CDN 附件）能实际取到新版本清单、不再误报「已是最新」。

**4. 速度与发布体验（对应第 4 步命令 7 与下方验收条件）**

- [ ] 国内网络实测完整 exe 下载速度可接受，已记录 `time` / `speed` 原始输出（命令见第 4 步第 7 条）。
- [ ] 本次发布全程不再出现 15 分钟级卡顿：CDN 上传在 workflow 步骤超时内完成，无 900 秒级超时重试；若 CI 仍失败并走本机 `scripts/mirror-gitee.mjs` 补传，已在发版记录中注明失败原因（见 `docs/gitee-mirror-checklist.md` 第 5 节），且不以放宽 workflow 绕过。

**5. 清理、证据与销项**

- [ ] `healthcheck/ping.txt` 与其他未被任何清单引用的测试对象已清理；被清单引用的发布对象与 GitHub Release 资产完整保留，未误删桶、未删 tag、未重打 tag。
- [ ] 验收证据齐全：目标提交、工作目录、UTC+08 时间、前置条件、实际命令、预期与实际结果、退出码、通过 / 失败 / 跳过数、原始日志路径，并已回写本节与 `docs/gitee-mirror-checklist.md`（CDN 版）。
- [ ] 独立复验已在隔离工作树（`D:/Projects/_worktrees/` 下）由非执行者重跑关键命令，数字不引用执行者日志；合并 / 发版批准状态已按 §三单独记录，技术通过不冒充发布批准。
- [ ] 若任一项失败，已按第 5 步回滚到 Gitee + GitHub 旧链并重跑 `check-gitee-mirror.mjs`（不带 `--cdn-base`）四项全绿后，才关闭本轮；全部通过后才更新 OPEN-10 状态并销项。

### 预研进度（2026-12-09，分支 `feat/v1.0.12-stage1`）

- 已写 `scripts/publish-cdn.mjs`：S3 兼容 SigV4 上传（AWS S3 / R2 / MinIO，腾讯云 COS virtual-hosted），支持 `--dry-run`、`--verify-only`，上传后匿名下载全文复算 SHA-256。
- 已升级 `scripts/check-gitee-mirror.mjs`：新增 `--cdn-base`（校验清单 `url` 前缀 + CDN 附件可达 + 字节数）与 `--full`（全文 SHA-256）。
- 已更新 `docs/gitee-mirror-checklist.md` 第 6 节：CDN 上传/自检命令与边界。
- **provider 选型已定（2026-12-09）**：腾讯云 COS 中国大陆 + 默认域名；`publish-cdn.mjs` 新增 `CDN_S3_ADDRESSING=virtual`，按 virtual-hosted 签名。
- **CI 接入（2026-12-10 完成）**：7 项 Secrets 配齐；`release.yml` 新增 CDN 上传步骤 + Gitee 仅写轻量 update.json；`publish-cdn.mjs` 修掉 Node 24 `process.exit()` 与 keep-alive 竞争导致的退出码 127 误判；**同日再修传输层**：`fetch`（undici）默认 300 秒响应头超时，runner→COS 实测只有 58–60 KB/s，51.1 MB 需 ~870 秒，改为 `node:https` 流式上传 + 120 秒无进展才中止，CI 校验改用 `--verify etag`（COS ETag=MD5）。桶参数与匿名验证见 `docs/gitee-mirror-checklist.md` 第 6 节。
- **建桶核验（2026-12-09）**：早期对口头提供的 `pineglow-launcher-1250000000`、`pineglow-launcher-1318456789`、`pineglow-launcher-1318000001` 三个桶名做匿名探测，广州 / 上海 / 北京 / 成都 / 南京 / 重庆均返回 `NoSuchBucket`；随后控制台确认实际桶 `pineglow-launcher-1555369029`，匿名列举 403 / 匿名读对象通过，详见「状态与影响」。
- **状态**：**已销项（2026-12-10 实发验收通过）**；结构预研 + provider 选型 + CI 接入 + 真实发版全部完成。遗留的对象名覆盖问题转入 [OPEN-12](#open-12--cdn-对象名固定桶根导致版本互相覆盖2026-12-10)。

### 验收条件

> 逐项勾选见上方「第 6 步 验收勾选清单」；以下为销项前必须同时满足的五条总纲。

- [ ] `node scripts/check-gitee-mirror.mjs --tag "<tag>" --cdn-base "<CDN_BASE>/releases/<tag>" --full` 退出码为 0：版本 / 大小 / SHA256 / 附件可达 / 全文 SHA-256 全绿（下载 URL 为 CDN）。
- [ ] 发布过程不再出现 15 分钟级卡顿。
- [ ] Gitee `update.json` 匿名可读（HTTP 200），`version` 等于最新 tag。
- [ ] 国内实测下载速度可接受（原始输出已留存）。
- [ ] 独立复验在隔离工作树重跑，数字不引用执行者日志。

### 证据与记录

- GitHub issue #3：根因、鉴别实验、止血记录、执行清单与核对注意事项。
- 已入库：`scripts/check-gitee-mirror.mjs`（`66eebec`）、`release.yml` 上传超时 900s → 120s（`c637253`）、`docs/gitee-mirror-checklist.md`（`3cb55b0`）。
- 相关 run：`48112489599`（v1.0.11）、`47120562623`（v1.0.10）。

### 本轮收尾（2026-12-09）

- **交付**
  - GitHub issue #3：登记、三条更正/止血/实验评论、方案 2 执行清单；正文改为当前结论并补「核对注意事项」
  - `scripts/check-gitee-mirror.mjs` 只读自检（提交 `66eebec`）
  - `release.yml` 上传超时 900s → 120s（提交 `c637253`）
  - `docs/gitee-mirror-checklist.md` 发版核对清单（提交 `3cb55b0`）
  - 本项 OPEN-10 登记（提交 `17f0ec0`）
  - 基线刷新至 `e145171`，本页基线引用同步（提交 `699407f`）
- **验证**
  - `node scripts/check-gitee-mirror.mjs` → exit 0（v1.0.11 四项全绿）
  - 工作树四道门全绿：C# 1553 / 前端 545 / CSS 133 / 资源闭包通过
  - `node scripts/check-release-consistency.cjs` → exit 0
- **异常记录**
  - 工作树首次全量跑时 C# 出现一次偶发失败（66 秒结束）；紧接的 C# 单跑与完整四道门均 1553 通过 / 0 失败，未复现。基线按全绿那次写入。
- **结论**
  - `release-notes` 不补记基线刷新：非用户可见、数字未变，记录已在提交、`docs/baseline.md` 与本页。
- **未做 / 边界**
  - CDN 结构性修复未开始；`update.json` 目前依赖本机补传维护；非发版轮次不改 workflow。
- **下一步**
  - 随下一个发版轮次按上文「落地步骤」执行；发版后照 `docs/gitee-mirror-checklist.md` 核对。

## 阶段一（v1.0.12 维护版）任务收尾（2026-12-09）

S1-04、S1-02、S1-01 三条任务卡已完成并合入 `main`；本条只记录完成状态，不改变 `OPEN-10` 的开放状态。

- **S1-04 路由清单与文档对齐 — 已完成**（`80226e1`）：`docs/api-inventory.json` 由 100 条补至 101 条（补 `POST /api/instances/{id}/stop`，修正「自动选源」标签漂移）；`docs/api-reference.md`、`docs/README.md`、`docs/功能全景清单-2026-12-02.md` 口径同步。`node scripts/gen-api-inventory.cjs --check` → `api-inventory OK: 101 routes`。
- **S1-02 他家启动器实例识别与导入 — 已完成**（`cf16ea3`）：新增 `LauncherInstanceScanner.cs`，识别 Prism/MultiMC 的 `instances/<名>/.minecraft` 与 Modrinth 的 `profiles/<名>`，解析 MC 版本与 Fabric/Quilt/Forge/NeoForge；API 与前端展示/导入参数接通，新增 7 条单测。
- **S1-01 OPEN-10 CDN 发布预研 — 预研已完成**（`95b2554`）：新增 `scripts/publish-cdn.mjs`（S3 兼容 SigV4、`--dry-run`、`--verify-only`、上传后匿名下载复算 SHA-256）；`check-gitee-mirror.mjs` 新增 `--cdn-base` / `--full`；`docs/gitee-mirror-checklist.md` 第 6 节补 CDN 方案。provider 选型、bucket/凭证、真实上传与 CI 接入仍随下一个发版轮次；**`OPEN-10` 当时为「已复现待修」，未销项**。
- **S1-03 Mod 事务化更新与删除保护 — 已核查**：现有实现满足事务化替换、逐项暂存与失败回滚，本轮无代码改动。
- **验证基线**：四道门 C# 1560 / 前端 545 / CSS 133 / 资源闭包通过；具体绑定见 [docs/baseline.md](baseline.md)。

## 三、统一更新、验证与销项规则

### 状态与证据时效

- 状态沿用 `未处置`、`进行中`、`已复现待修`；因外部凭证 / 权限未就绪而暂停时标 `凭证未就绪，待配置`（属阻塞态，不改变技术结论）。启动条件和阻塞另列，不为整理文档擅自提升状态。
- `已复现待修` 必须有真实失败证据；代码推断、历史失败和未进入脚本均不能替代。
- 每次更新区分：历史已验证、目标基线已验证、尚待验证。历史证据注明日期、提交和范围，不把旧测试数字当成当前通过。
- 新增事项顺延 ID，附影响、证据、下一步与完成条件；已关闭项不重新混入开放清单，不另建第二份遗留事项清单。

### 验证环境与记录字段

本地产品门槛遵循 `AGENTS.md`，在 `D:/Projects/_worktrees/` 的隔离工作树执行；主工作区不用于得出产品测试通过 / 失败数字。创建工作树或写入证据目录前，应确认路径处于实际授权范围，项目约定不替代写入授权。

每份运行证据至少记录：**目标提交、工作目录、UTC+08 时间、环境和前置条件、实际命令、预期与实际结果、退出码、通过 / 失败 / 跳过数、原始日志路径**。脚本检查同时记录输入路径和参数来源；重复运行记录次数和并发度。

现存 [docs/baseline.md](baseline.md) 绑定 `3abc010`（v1.5.1 集成点：两次合并修复与文档订正后的提交；此后 `e754712` 仅改 `docs/baseline.md`，本次回写仅改 docs 与看板，均不动门槛敏感路径）。2026-12-17 在干净工作树 `D:/Projects/_worktrees/pg-integrate-v151-20261217` 跑 `node scripts/gates.cjs --baseline` exit 0：C# **1951** 条通过、0 失败、跳过 0 条，前端 **805** 条通过、0 失败、0 跳过，CSS 222 个 token，closure PASS，v15 6/6 PASS 0 FAIL（较旧基线 `5c5a228`：C# +11 为 BUG-04 新增 `SelectedInstanceConfigTests`，前端 +14 为 v1.5.1 新回归）；原始日志在仓库外 `D:/Projects/_worktrees/pg-integrate-v151-20261217-evidence/gates-baseline.log`。该基线结果不能证明其他提交通过。需要复跑全量时使用仓库既有命令：

```text
node scripts/gates.cjs
node scripts/gates.cjs --baseline
node scripts/check-release-consistency.cjs
```

上述命令按具体任务选择，不表示本次已执行；基线只由门槛脚本生成，不手改数字。产品全量验证不应为纯文档整理无条件触发。

### 销项与审批边界

1. 执行者不为自己签署独立验收；独立复验使用目标基线和可复核的原始输出。
2. 区分技术验证、独立复验、合入批准、目标分支落地及阶段 / 发布批准，不以其中一项替代其他项。
3. 满足对应事项的销项条件后，确认变更已在目标分支，再从本页移除。提交信息记录销项依据；历史交接和原始证据保留，不删除日志。
4. 清单整理后已获授权按 OPEN-02 → OPEN-05 → OPEN-04 → OPEN-03 推进实际工作；后续又处理了 OPEN-08（CurseForge Key 构建期注入）与 OPEN-07（Gitee 更新主源修复）。**上述六项均已完成并移出；2026-12-09 新增 OPEN-10（Gitee 发布镜像）与 OPEN-12（CDN 对象名覆盖）均已于 2026-12-10 实发验收后销项；当前发版基础设施无未关闭项**。目录外写入及命令执行仍按具体操作确认，拒绝后不自动重试。推送、打 tag 和发布不因这一推进授权自动获准。
5. **合入顺序**：需写入目标分支的改动，应先在隔离工作树完成并取得独立复验与批准，批准后方可落地目标分支（OPEN-05 曾发生「合入早于批准」的顺序偏差，经编排方[正式决定追认](handoff/DECISION-2026-11-23-open05-approval-order.md)；该追认是针对已发生偏差的处理，不构成流程放宽）。

## OPEN-11 · Carlos 门禁缺「已合并改动」负对照支持（2026-12-09）

- **状态**：**已销项（2026-12-10，真实已合并改动 live PASS；root 市场版已复验）**。门禁侧代码已落盘，回归 4/4、旧实现负对照 3/4 红；local 开发副本先完成双轴 PASS，完整退出并重开 Cindy 后 root 市场版复跑同一 `falsify baseRef=d09f112^` 也返回 `meaningful` 并落 `verdict=PASS`（`card_ts=1796841890457`）。本条不改变 OPEN-09 / OPEN-10 的状态。
- **影响**：改动已合入 `main` 后再做独立审计时，Carlos 自动负对照（`flow_falsify`）以派发快照为「改动前」状态，快照与工作区逐字节一致，必然返回 `vacuous`，门禁随即硬拦 `verdict=PASS`；手工负对照证明 `verify.cmd` 有判别力，门禁却不认手工证据形态。结果是已合并改动无法按正常流程落裁定，只能在「伪造派发基线」（不可取）与「bypass」（需授权）之间二选一；文档卡路径亦被拒（`AGENTS.md` 属提示指令 / 构建依赖文件，不能按文档处理）。
- **证据**（会话 `5ae116ba-…`、本会话审计卡 `card_ts=1796805230424`，工作目录 `D:/Projects/松光启动器`）：`carlos_verify run` exitCode=0、输出 `44aecadc…` + `VERIFY_OK`；手工负对照删 `AGENTS.md:115` 整行 → exit 1 `Error: AGENTS.md missing entry`，`cp` 还原 → exit 0，md5 `32eafca69babeca013dc281a3ba5337e` 与基线一致且 `git diff -- AGENTS.md` 无输出；自动 `falsify` 返回 `verdict=vacuous`（before/after 均 exit 0、hash 同为 `6879d29f…`，`restore checked=4 mismatched=[]`）；`verdict PASS` 被拒原文「负对照未通过（vacuous）…不能记录 PASS 裁定」。双轴 standards/spec 已 PASS 并绑定该 `card_ts`，但 `verdict=null`。另：跨会话 `claim` 双向实测均为 `SESSION_MISMATCH`（卡片 per-session），外部 auditor 会话无法直接给 owner 卡落裁定。
- **门禁侧修复（2026-12-10，已选路线①）**：`flow_falsify` 新增可选 `baseRef`，以目标提交父链内容为「改动前」基线。实现要点：`baseRef` 必须是 `HEAD` 祖先；`scope` 内工作区必须与 `HEAD` 一致（用 `git status --porcelain -- <path>` 判定，尊重 `core.autocrlf` / clean filter，避免 CRLF 工作区被原始 sha256 误判为脏）；逐文件 `git show <baseSha>:<path>` 取字节并核验 sha256，基线中不存在的路径记 `ABSENT`（回放删除）；未传 `baseRef` 时行为不变。改动位于已安装 Carlos Flow 3.7.27 的 `src/dispatch.js`、`src/handlers/verify.js`、`src/handlers/facade.js`（该目录不是 git 仓库，交付物为 [补丁](evidence/2026-12-10-open11-git-baseline/carlos-flow-open11.patch)）。回归 4/4 绿（默认 `vacuous`、`baseRef=HEAD^` 得 `meaningful`、非祖先拒绝、脏工作区拒绝）；旧 `dispatch.js` 负对照 3/4 红；`carlos_verify action=run` exit 0。补丁在原版文件副本上 `git apply --check` 通过。详见 [证据](evidence/2026-12-10-open11-git-baseline/README.md)。
- **live 销项证据（2026-12-10）**：在隔离工作树 `D:/Projects/_worktrees/pg-open11-audit`（HEAD `712c316`）对已合入的 `d09f112` 修复跑真实验证：`carlos_verify falsify baseRef=d09f112^` 返回 `verdict=meaningful`，`base_sha=0fab349e9f3c`、`head_sha=712c3161f1a8`，`before.exitCode=1`（`missing RecoveryCopyUnverifiedException`）、`after.exitCode=0`（`verify ok`）、`restore.ok=true`（checked 1 / mismatched []）；`check_scope` `violations=[]`；local 双轴 `batch-1796842431545-qff9em` standards/spec 均 PASS；`carlos_review verdict=PASS` 返回 `completed_ok=true`、`verdict_role=auditor`。原始回执见 [falsify](evidence/2026-12-10-open11-git-baseline/open11-live-falsify.json) 与 [verdict](evidence/2026-12-10-open11-git-baseline/open11-live-verdict.json)。
- **root 复验（2026-12-10 03:17，完整重启后）**：主进程 PID `24496`（启动 03:17:35）运行时，root `carlos_verify falsify baseRef=d09f112^` 返回同样的 `meaningful`（`base_sha=0fab349e9f3c`、`head_sha=712c3161f1a8`、before exit 1、after exit 0、restore.ok=true）；root 双轴 `batch-1796843944612-9pnki9` standards/spec 均 PASS，`carlos_review verdict=PASS` 后 `carlos_manage status` 为 `stage=complete`、`completed_ok=true`。回执见 [root falsify](evidence/2026-12-10-open11-git-baseline/open11-live-falsify-root.json) 与 [root verdict](evidence/2026-12-10-open11-git-baseline/open11-live-verdict-root.json)。
- **完成条件**：对已合并 main 的改动，在不伪造派发基线的前提下，负对照能得出「改动前失败（exit 1）、改动后通过（exit 0）」的可审计回执并据此记录 `verdict`。**已满足**：见上条 live 证据；标本会话 `e66525e9-…`、`card_ts=1796841890457`。

## OPEN-12 · CDN 对象名固定桶根导致版本互相覆盖（2026-12-10）

- **状态**：**已销项（2026-12-10 实发验收通过）**。连续两次版本目录发版互不覆盖、CDN 上传 fail-closed 均已验证；证据见 [v1.0.16 销项证据](evidence/2026-12-10-open12-v1016/README.md) 与 [修正证据](evidence/2026-12-10-open12/README.md)。本条不改变 OPEN-09 / OPEN-11 的状态。
- **修正（2026-12-10）**：`release.yml` 的 CDN key 改为 `releases/v<version>/Pineglow-Launcher-win-x64-single-file.exe`；`Upload exe to CDN` 去掉 `continue-on-error`，缺 Secrets、上传失败、匿名校验失败三处都改为 `exit 1`，不再出现「步骤绿但没上传」；`check-gitee-mirror.mjs` 的用法说明改为 `--cdn-base <root>/releases/<tag>`。本地校验：带版本目录 key 的 `publish-cdn.mjs --dry-run` exit 0，`node --check scripts/check-gitee-mirror.mjs` exit 0，`check-release-consistency.cjs` exit 0，Prettier YAML 解析 exit 0。证据见 [OPEN-12 修正证据](evidence/2026-12-10-open12/README.md)。
- **实发复验（v1.0.15，2026-12-10）**：Release run `48372432669` completed success，tag `6632e91`（版本目录 key，仍为 fail-open 提交）。`cdn-status` `uploaded=true`、URL `…/releases/v1.0.15/Pineglow-Launcher-win-x64-single-file.exe`、sha256 `816888c0…`；manifest 与 Gitee `update.json` 同版本同 sha；`--full` exit 0（首次复核命中 Gitee raw 60 秒缓存，刷新后重跑通过）。
- **实发复验（v1.0.16，2026-12-10）**：tag `e6e80ac`（从 v1.0.15 提交拉出的独立提交，仅 3 个文件：fail-closed 版 `release.yml`、csproj 1.0.16、`release-notes/v1.0.16.md`）。Release run `48375501212` completed success，上传 51.1 MB / 8.1 秒 / 6917 KB/s，`ETag=MD5 一致 dfb87995…`；对象落 `…/releases/v1.0.16/`，`cdn-status` `uploaded=true`，Gitee `update.json` `manifestUrlSource=cdn`；`check-gitee-mirror.mjs --tag v1.0.16 --cdn-base <root>/releases/v1.0.16 --full` 七项全绿 exit 0（sha256 `3d792555…`，与 GitHub 资产 digest 一致）。
- **互不覆盖实测**：桶根仍是 v1.0.14（ETag `dd699b7a…`），`releases/v1.0.15/` 的 ETag `74eecd8d…` 在 v1.0.16 上传后未变，`releases/v1.0.16/` 为新对象；v1.0.15 / v1.0.16 的 Release `manifest.json` 各指自己的版本目录，sha256 与 GitHub digest 一致。
- **fail-closed 实测**：真实 run 中 CDN 步骤已无 `continue-on-error`，成功路径照常通过；两个失败分支按步骤脚本原文在隔离目录做代码级负向验证——缺 Secrets（全部 `CDN_*` 置空）与上传失败（`CDN_S3_ENDPOINT=https://127.0.0.1:9` + dummy 凭据）均为 `exit=1`，且写出 `cdn-status.json`（原文见 [failclosed-negative-v1.0.16.txt](evidence/2026-12-10-open12-v1016/failclosed-negative-v1.0.16.txt)）。未改生产 Secrets，未故意制造失败发版。
- **现象**：`release.yml` 曾把 exe 固定传到桶根 `Pineglow-Launcher-win-x64-single-file.exe`，同一时刻只可能对应一个版本。2026-12-10 两条会话分别在 17:11（v1.0.13）与 17:13（v1.0.14）推 tag，两次运行并行上传同一 key，v1.0.14 晚 85 秒完成，桶内最终对象是 v1.0.14（`sha256=e3324d52…`），v1.0.13 的对象被覆盖。
- **影响**：① 历史 Release 的 `manifest.json` 里 `url` 仍指向桶根，被新版本覆盖后其 sha256 会对不上（客户端只能靠 `fallbackUrl` 回 GitHub）；② 复验若正好卡在两个发版之间，`check-gitee-mirror.mjs` 会读到「清单是 A、对象是 B」的中间态并报 SHA 不一致（2026-12-10 已实际撞上一次，随后按最新版重跑 exit 0）。
- **修法（已落地并实发复验）**：对象键按版本分目录 `releases/<tag>/<exe>`；`release.yml` 传 `--key releases/<tag>/…` 并 fail-closed；自检与自检文档使用 `--cdn-base <root>/releases/<tag>`；历史 Release 的 manifest 保持指回各自版本目录。
- **历史清单回补（2026-12-10，OPEN-12 收尾）**：新增手动工作流 `.github/workflows/backfill-cdn.yml`，把 v1.0.13 / v1.0.14 的 exe 补传到 `releases/v1.0.13/`（ETag `9184c478…`）与 `releases/v1.0.14/`（`dd699b7a…`，run `48378941539` success），并把两个 Release 的 `manifest.json` 改指各自版本目录（sha256 / size 未动，全文下载复算与 GitHub digest 一致）。桶根旧对象保留不删，仅供历史对照。
- **更早版本回补（2026-12-10，同日收尾）**：`backfill-cdn.yml` run `48385635215` success，把 v1.0.12（53,597,667 / `e35d1b7c…` / ETag `7f3b0c74…`）、v1.0.3（51,676,641 / `685da0ee…` / `d7e3cec0…`）、v1.0.0（43,989,943 / `6130db19…` / `f1b45c86…`）补传到各自版本目录，并把三版 Release 的 `manifest.json` 改指版本目录；重新下载对象全文 SHA-256 与清单一致。`v1.0.4` ～ `v1.0.11` 的 Release 从未挂 exe 资产（`releases/download/<tag>/…exe` 实测 404，Gitee 只有 `vX.zip` / `vX.tar.gz`），无原始二进制可补，清单仍指失效的 GitHub 直链（历史遗留，不是回补漏项）。证据见 [docs/evidence/2026-12-10-backfill-cdn/README.md](evidence/2026-12-10-backfill-cdn/README.md)。
- **完成条件与结果**：新版本发布后 `releases/<tag>/` 下对象与 manifest、Gitee `update.json` 三方一致（v1.0.15、v1.0.16 均满足，`--full` exit 0）；连续两次版本目录发版互不覆盖（v1.0.16 上传后 v1.0.15 对象 ETag 未变）；下一版 fail-closed（v1.0.16 的 workflow 已无 `continue-on-error`，失败分支本地模拟 exit 1）。**2026-12-10 全部满足，销项。**

## OPEN-14 · 交付形态切到 WinUI 目录包（A 方案），自更新链改「换目录」（2026-12-28）

- **状态**：**进行中（契约/下载/解压/换目录脚本已完成并通过门禁；「接进 /api/update 编排」与「真机换目录」未做）**。交付形态由编排方拍板选 A：目录包（解压即用 zip）。
- **背景**：P4 单文件在本机起不来（`COMException 0x80040111`）。根因是 WindowsAppSDK 自包含 + WinRT 无注册激活要求原生 DLL 与 exe **同目录**，而 `IncludeNativeLibrariesForSelfExtract` 把原生库解到临时目录后激活失败 —— 框架限制，非参数问题。同一份代码的目录产物四套真机脚本全绿（pages 7/7、api-smoke 33/33、interactions 12/12、size 7/7）。

### 已完成（2026-12-28，分支 `feat/update-dir-package-20261228`）

1. **清单契约（条件纳入载荷）**：`UpdateManifest` 加 `PackageUrl` / `PackageSha256` / `PackageSize`；`UpdateSignatureVerifier.CanonicalPayload` 与 `scripts/sign-update-manifest.mjs`、`scripts/verify-update-manifest-signature.mjs` 三处**按同一条件**（`packageUrl` 非空）把这些行追加在 `sourceTag` 之后、`signatureAlgorithm` 之前。旧清单（无 `packageUrl`）载荷逐字节不变 —— 线上 `v1.6.7` 的 `manifest.json` 用新逻辑验签 **PASS**（`keyId=pg-update-2027a`）。篡改两个方向（补上/抹掉 `packageUrl`）都会与签名不符，条件纳入不引入可利用歧义。签名阶段另拦：非 https、`packageSha256` 非 64 位十六进制、`packageSize <= 0`。
   - 证据：C# `UpdateManifestCanonicalPayloadGoldenTests` **6/6**（含 `PackageGoldenPayload` 字面量）；Node `scripts/tests/update-signing-tool.test.cjs` **8/8**（SIGN-6 双侧同字面量、SIGN-7 只填哈希不改载荷、SIGN-8 用真私钥断言三条拒绝理由）。
2. **下载**：`UpdateService.DownloadPackageAsync`（与单文件同一套校验口径），下载核心抽成 `DownloadToFileAsync` 共享，消息文本与单文件时代逐字一致（既有「下载不完整」「校验失败」用例未改）。zip 落名 `Pineglow-Launcher-<ver>-win-x64-package.zip`。
3. **解压（不可信输入）**：`UpdatePackageService.Extract` 拒绝 `..` 段、绝对路径、盘符、冒号（含 NTFS 备用流/盘符相对路径）、符号链接（Unix 模式高位 0xA000）、超 4000 条目、超 2 GiB；写盘前再用全路径二次校验；**失败一律不留 staging**（用例抓到的真实缺陷：主 exe 解析在清理块之外，失败会留下半成品目录，被换目录脚本当成合法新版本搬进安装目录 —— 已修）。主 exe 解析不猜：优先 `PineglowLauncher.WinUI.exe`，否则根目录须恰好一个 exe，多个则拒。
4. **换目录脚本**：`UpdatePackageService.BuildSwapScript` 生成 `.bat`：等进程退出（`tasklist /FO CSV /NH` + 绝对路径 + `ping` 回环，沿用单文件版三条实测教训）→ 清陈旧 backup → 旧目录 `move` 成 backup（有限重试）→ staging `move` 成安装目录 → 校验主 exe 存在 → 重启；失败写 `state.json`（`replace_failed` / `verify_failed`，后者把 backup 改回原位）。
   - 证据：`UpdatePackageServiceTests` **24/24**（含 9 条不安全条目负向、超限包、无 exe、多 exe、脚本每条失败路径断言）。
5. **打包与分发（WinUI 分支）**：`winui-p1-build.yml` 产出**版本化**目录包并做「解压即用」硬断言（12 个运行必需件、禁 PDB），tag 推送时 `attach-package` 等 Release 就绪后上传并回读大小。实测 run `52142430036`：`pineglow-winui-dev-3803250-win-x64.zip`，495 文件 / 展开 199,192,207 B / zip 80,326,576 B / 主程序 295,936 B / 无 PDB。

### 未完成

- **接进 `/api/update` 编排**：`DownloadUpdateWorkerAsync` 目前恒走 `DownloadUpdateInvokerForTest`（单文件）；需要按 `manifest.PackageUrl` 分支到 `DownloadPackageAsync` → `Extract` → 记下 staging 与 swap 脚本，并让 `HandleApplyUpdateAsync` 用换目录脚本而不是单文件脚本。要维持既有的代次（epoch）并发守卫语义。
- **真机换目录验证**：用真实目录包解压 → 生成脚本 → 在真机跑一遍「旧目录 → backup、新目录就位、主 exe 存在、state 写 applied」，以及「新目录缺 exe 时回滚」两条路径。此前的证据只到脚本内容断言，不等于跑过。
- **发布侧接线**：`manifest.json` / `update.json` 生成时带上 package 三字段；`release.yml` 目前仍只发单文件，需要把目录包接入同一套清单（并重新验签）。
- **旧客户端迁移说明**：路线①下旧单文件客户端仍走 `url`，不受影响；但它们的更新会把 `url` 指向的文件换成本版本发布的单文件，若未来停止发单文件，需要一次手动迁移公告。


### 编排接线（2026-12-28，已完成）

- `UpdateService.DownloadArtifactAsync` 成为唯一下载入口：`ManifestPrefersPackage`（`packageUrl` 非空，含纯空格不算）决定走目录包还是单文件；`DownloadUpdateInvokerForTest` 的默认实现改为它，行数不变（该 partial 卡在拆分守卫 600 行上限，改动只做同长替换）。
- `UpdateService.ApplyUpdate` 增加 `.zip` 分派（`IsPackageArtifact`），目录包走 `ApplyPackageUpdate`：安全解压到 **安装目录同级** 的 `<安装目录>.update/staging-<ver>`（不能放安装目录内，否则换目录脚本会把自己搬走）→ `BuildSwapScript` → 启动脚本；单文件路径的 `copy/fc` 语义与脚本落点均未改动。
- 启动脚本与安装目录都加了测试缝（`ScriptLauncherForTest` / `InstallDirectoryOverrideForTest`），用例不碰真实安装目录。
- 证据：`UpdatePackageApplyWiringTests` **5/5**（zip 走换目录、exe 走换文件、包内无 exe 时必须拒绝且安装目录原样、`ManifestPrefersPackage` 三种输入）；全量 C# **2321 通过 / 0 失败**、前端 **806/0**、v15 **6/6**。

### 真机换目录验证（2026-12-28，已完成）

- 新增 `scripts/verify-swap-live.ps1`：用**生产生成器**（`UpdatePackageService.BuildSwapScript`，临时工程按 `<Compile Include>` 直接编译该源文件）产出脚本，在 `%TEMP%` 的真实目录树上跑两条路径。
- 结果 **10/10 PASS**：A（applied）—— 安装位换成新主 exe、`zh-CN` 语言资源子目录一并到位、backup 保留旧树、staging 被搬走、重启命令执行；B（verify_failed）—— 旧安装原位恢复、backup 搬回、坏 staging 清掉。证据 `docs/evidence/update-package-swap-20261228/swap-live.json`（该目录 gitignore）。
- **真机跑出并修掉一个产品缺陷**：清陈旧 backup 与两条回滚路径原本写成 `"%SystemRoot%\System32\rmdir.exe" /s /q ...`，而 `rmdir` 是 cmd **内建命令**，磁盘上没有 `rmdir.exe` —— 实测报 `is not recognized`，回滚会被打断。改为 `"%SystemRoot%\System32\cmd.exe" /c rmdir /s /q ...`，并在代码注释里写明原因；对应用例断言同步改。
- 全量 C# **2321 通过 / 0 失败**、前端 **806/0**、v15 **6/6**。


### 端到端闭环（2026-12-28，OPEN-14 最后一项已闭合）

- 合流：把 `feat/update-dir-package-20261228` 合入 `feat/winui-p0-20261227`（4 处冲突：信任库断言取轮换后两把、open-items 取更新分支进度、HANDOFF 保留 WinUI 状态行），并把 `Pineglow.Launcher.Core` 版本对齐 1.6.7（否则 `HostAndCore_ShareTheSameVersion` 红）。
- CI：`workflow_dispatch` 新增输入 `update_test_key`（构建期 `UpdateTestKeyEnabled=true`，产物标注「仅闭环用、不可发布」）；正式构建路径不含该开关。
- 脚本：`scripts/verify-update-package-live.cjs`（`--app-dir`），临时 EC 密钥 + `sign-update-manifest.mjs` 签名 + 回环源 + `PINEGLOW_UPDATE_TEST_MODE=1` 双闸，跑 检查→下载→apply→换目录→重启。
- **结果 17/17 PASS**（产物 `pineglow-winui-dev-8c8c73a-win-x64.zip`）：`latest=9.9.9` 验签通过、落盘为 `Pineglow-Launcher-9.9.9-win-x64-package.zip`（证明走 packageUrl 分支）、apply 返回 applying、旧进程退出、新进程被拉起、`apply-state.json = applied_copy / version=9.9.9`。证据 `docs/evidence/update-package-live-20261228/report.json`（gitignore）。
- 全量 C# **2330 通过 / 0 失败**、前端 806/0、v15 **6/6**。

### 端到端过程中修掉的两个产品缺陷（都不是测试问题）

1. **目录安装会接受单文件产物**：清单只给单文件时，替换脚本把 54MB Avalonia 产物覆盖到 `PineglowLauncher.WinUI.exe`，应用「更新成功」但被换成另一个产品。新增 `IsDirectoryPackageInstall` 闸，在 `DownloadUpdateAsync` 与 `ApplyUpdate` 两处 fail-closed。
2. **解压拒绝 `./` 根目录条目**：CI 用 `tar -a` 打的真实包含 `./` 条目，旧规则把 `.` 段一律当威胁 → 真实包解压即失败。改为先规范化丢 `.` 段再判空：`./` 认作根标记并跳过，`..`/绝对路径/盘符/冒号/符号链接仍拒绝。
3. **目录被占用时整体改名失败**：应用退出后仍有 ~12 个 `msedgewebview2` 子进程持有安装目录句柄。策略改为「改名优先、有界重试 120 次；仍失败则转 xcopy 逐文件覆盖并写 `applied_copy`」——覆盖模式不删用户文件、保留 `data/`，代价是没有 backup 可回滚。本地三场景 **14/14**（applied / verify_failed 回滚 / applied_copy 兜底）。

