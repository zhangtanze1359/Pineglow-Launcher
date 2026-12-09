# 松光启动器 · 待办清单

> 本文件供项目看板与人工跟踪使用，按行维护，不替代 [docs/open-items.md](../docs/open-items.md)（项目唯一遗留事项清单）与 [docs/baseline.md](../docs/baseline.md)。
> 更新方式：新增事项追加一行；完成事项把 `[ ]` 改成 `[x]`，**不要删除**，保留历史。
> 来源：`docs/open-items.md`、`docs/任务计划-2026-11-22.md`、`docs/架构改进执行计划-2026-11-25.md`、`release-notes/`、近期提交记录。
> 本文件会进 git：不写密钥、令牌、账号或个人凭据。最后核对：2026-12-10（UTC+08），HEAD 本轮 OPEN-12 修正提交（CDN 版本目录 + fail-closed）。

## 一、发布与更新链（OPEN-10 · 腾讯云 COS）

- [x] 决策：更新附件改用腾讯云 COS 中国大陆地域 + 默认域名（免备案、国内直连快）
- [x] 预研：新增 `scripts/publish-cdn.mjs`（S3 兼容 SigV4、`--dry-run`、`--verify-only`、上传后匿名下载复算 SHA-256）
- [x] 建桶：`pineglow-launcher-1555369029`（ap-guangzhou，公有读私有写），匿名列举 403 / 匿名读缺失对象 404 NoSuchKey 验证通过
- [x] 升级 `scripts/check-gitee-mirror.mjs`：新增 `--cdn-base` 与 `--full`
- [x] 止血：v1.0.10 / v1.0.11 用 `scripts/mirror-gitee.mjs` 本机补传，`update.json` 已到 1.0.11
- [ ] 在腾讯云 CAM 创建专用密钥：建桶期用临时策略，建桶完成后换成运行期最小权限（只留 `PutObject` / `GetObject`）——已知存在专用子账号 `zane` + 策略 `PineglowReleaseCOS`（`C:\Users\Administrator\.cindy\cos-credentials.json`）；动作级最小权限未在本地留证，待控制台核对
- [x] 在仓库外创建本地 `.env`（含端点、地域、桶名、公网基址与密钥），并确认它不会进仓库——实际文件为仓库外 `C:\Users\Administrator\.cindy\cos-credentials.json`（含 endpoint/region/bucket/publicBase/密钥），仓库 `.gitignore` 已拦 `.env`、`cdn.env`
- [x] 跑通凭证连通性：上传 `healthcheck/ping.txt` 并匿名复算 SHA-256——2026-12-10 已完成（签名 PUT 200 / 匿名 GET 200 / SHA-256 一致，见 `docs/gitee-mirror-checklist.md` §6 建桶结果）
- [x] 跑通真实产物上传：exe 上传到 `releases/<tag>/` 后用 `--verify-only` 单独复验大小与 SHA-256——v1.0.14 时对象 key 仍固定在桶根（非 `releases/<tag>/`，分版本目录见 OPEN-12）；v1.0.15 起 `release.yml` 已改按版本目录上传；v1.0.14 本机 `check-gitee-mirror.mjs --full` 匿名下载复算与 GitHub digest 一致
- [x] 复测匿名边界：列举 403 / 已知对象 200 / 缺失对象 404——2026-12-10 复测通过，见 `docs/evidence/2026-12-10-open10-independent/README.md`
- [x] 验证完成后删除测试对象 `healthcheck/ping.txt`——2026-12-10 已用本地签名 DELETE 删除 `healthcheck/ping.txt`、`sigv4-probe.txt`、`selftest.txt`（均 204，复测 404）
- [ ] 回收或禁用建桶期临时密钥——控制台操作，本地无证据；当前使用的是子账号 `zane` 的密钥，待人工确认旧临时密钥已禁用
- [x] 发版轮次把运行期凭证写入仓库的 Actions 加密变量（至少 5 项），并把 CDN 上传步骤加入 `release.yml`（非发版轮次不动 workflow）——2026-12-10 完成：7 项 CDN Secrets 与「Upload exe to CDN」步骤已上线，v1.0.13 / v1.0.14 实发均成功（`docs/gitee-mirror-checklist.md` §6）
- [x] 两份 `manifest.json` 的 `url` 改为 CDN、`fallbackUrl` 保持 GitHub Release——`release.yml` 已改写，v1.0.14 产物核对一致
- [x] `update.json` 仍写 Gitee 仓库根，`version` / `size` / `sha256` 与 GitHub 基准一致——v1.0.14 实读：version 1.0.14、size 53,597,667、sha256 与 GitHub digest 一致
- [x] `check-gitee-mirror.mjs` 改为按 CDN 校验；上传失败回退 GitHub 并在日志中明确降级——`afac362` 已落地：新增 `--cdn-base` / `--full` 与 CDN 前缀、附件、字节数校验
- [x] 国内网络实测完整 exe 下载速度并留存原始输出——2026-12-10 实测：53,597,667 B / 8.32 s ≈ 6.44 MB/s（`docs/evidence/2026-12-10-open10-independent/README.md`）
- [x] 更新 `docs/gitee-mirror-checklist.md` 为 CDN 版——已含建桶结果、Secrets/workflow 接入、传输层实测、版本目录验收与 fail-closed 边界（§6）
- [x] 独立复验在 `D:/Projects/_worktrees/` 的隔离工作树重跑关键命令，不引用执行者日志——2026-12-10 由非执行方复跑 `check-gitee-mirror.mjs --tag v1.0.14 --cdn-base … --full` 等七项全绿，证据 `docs/evidence/2026-12-10-open10-independent/README.md`
- [x] 一次真实发版走通并满足五条验收条件后，把 OPEN-10 销项并从 `docs/open-items.md` 移出——`afac362` 已销项，v1.0.13 / v1.0.14 两次实发均 success
- [x] OPEN-12：CDN 对象按版本目录 + CDN 上传步骤 fail-closed——v1.0.15（run `48372432669`，tag `6632e91`）与 v1.0.16（run `48375501212`，tag `e6e80ac`）连续两次按版本目录实发成功，两版对象互不覆盖（v1.0.15 对象 ETag `74eecd8d…` 未变），各版 manifest / Gitee `update.json` 三方一致、`--full` exit 0；缺 Secrets 分支本地模拟 `exit 1`。2026-12-10 销项，证据 `docs/evidence/2026-12-10-open12-v1016/README.md`
- [x] OPEN-12 历史清单回补收尾：v1.0.13/14 与 v1.0.12/3/0 的 exe 补传到 `releases/<tag>/`，五版 Release manifest 改指版本目录、全文 sha256 复核一致；v1.0.4～v1.0.11 从未挂 exe 资产（URL 404），无二进制可补——证据 `docs/evidence/2026-12-10-backfill-cdn/README.md`

## 二、门禁与安全

- [x] OPEN-11：`flow_falsify` 支持「已合并改动」负对照（以目标提交父链的改动前内容为基线），解决自动负对照恒为 `vacuous` 而硬拦 `verdict=PASS`（2026-12-10 已销项：回归 4/4、旧实现 3/4 红；真实已合并 `d09f112` 用 `baseRef=d09f112^` 实跑 `meaningful`，`card_ts=1796841890457`，双轴 PASS + `verdict=PASS`；root 市场版完整重启后复验同样 `meaningful` + `PASS`）
- [x] OPEN-11 备选：由编排方授权对「已合并纯文档改动」这类情形免检落裁定并留痕（不采用：路线①已解决，无需 bypass）
- [x] OPEN-11：跨会话 `claim` 返回 `SESSION_MISMATCH`（卡片按会话隔离）的问题，确认是否属于预期设计（按设计保留：裁定须在持卡会话内以 auditor 角色提交）
- [ ] 对已合并改动，不通过回改工作区文件伪造派发基线来凑 `falsify` 通过
- [ ] OPEN-09：旧 CurseForge Key 为「已知泄露、经评估接受」，仅在配额异常消耗 / Key 被封禁 / 平台新增吊销入口 / 用户规模显著增长时重新评估
- [ ] 安全边界检查：任何密钥不进仓库、不进聊天、不进构建日志；泄露即在 CAM 禁用并轮换
- [x] OPEN-08：CurseForge Key 改为构建期注入，源码树零字面量
- [x] OPEN-07：Gitee 更新主源从 404 修复为 200（旧的 GitHub 访问令牌失效所致）

## 三、版本与功能（v1.1.0 候选工作包）

- [ ] P0 存档可恢复删除：用合成存档复验「跨卷复制校验后删源目录部分失败」的风险，覆盖同卷 / 跨卷 / 占用 / 空间不足 / 中断恢复
- [ ] P0 存档可恢复删除：失败时确认至少保留一份完整存档，且界面能定位恢复状态
- [ ] P0 退出后备份：明确备份成功 / 失败 / 超时 / 取消与自动关窗的关系，验证真实退出链、可见结果与重试
- [ ] P0 退出后备份：核实共享目录与大体积存档边界
- [ ] P1 Mod 批量更新与撤销：从已有 Modrinth 真机证据复验检查、替换、取消、撤销与文件及侧车一致性
- [ ] P1 Mod 批量更新与撤销：逐项决定 CurseForge、逐项操作、重启后批次恢复是否纳入候选
- [ ] P1 启动前检查：真宿主串起 Java 缺失、版本不符、游戏文件修复、回到同一实例重试与正常启动
- [ ] 主题工作室：恢复原补丁后安排有交互桌面的真宿主验收（自定义名称 / 颜色 / 本地图保存、新 PID 冷启恢复）
- [ ] 多宿主域状态隔离与测试集合并行排期（同一 instanceId 在不同 host 的隔离与结果等价性）
- [ ] 候选冻结后写 `release-notes/v1.1.0.md`，写明升级路径与已知限制，经独立复核进入阶段审批
- [x] v1.0.12 维护版已发布
- [x] 实例操作恢复：实例设置、复制配置、打开目录、修复文件四项操作对齐（`4c786ae`）
- [x] 下载落点修正：从实例发起的版本下载按该实例目录保存，续传任务仍用原目录（`4c786ae`）
- [x] 导入识别 Prism / MultiMC / Modrinth 实例并带入版本与加载器（`f850650`）

## 四、架构改进（`docs/架构改进执行计划-2026-11-25.md`）

- [x] 首批：让删除 / 恢复 / 清理共用副本处置规则，并覆盖历史 `failed` 记录（恢复入口可救回、清理入口拒删）——2026-12-10 核对：`IsProtectedFailedRecord` 为两侧共用判定，`d923f72` 后由 `SaveRecoveryRelocationTests` 覆盖「搬根后恢复可救回 / 清理拒删 / 常规 failed 仍可清」
- [x] 首批：源目录已有残留时恢复到独立名称并保留残留；哈希异常时拒绝恢复——2026-12-10 核对：`GetAvailableTargetPath`（`(restored N)`）与指纹校验均已有测试（`Restore_NameConflict_...`、`Restore_RelocatedProtectedBackup_WithHashMismatch_...`）
- [x] 首批：补测试覆盖旧标记、实例 / 操作归属、非空清单哈希与恢复幂等——2026-12-10 核对：`Restore_RelocatedProtectedBackup_ReanchorsToCurrentRoot`、`Restore_RejectsRecordBelongingToAnotherGameDirectory`、`Restore_IsIdempotent_SecondCallDoesNotDuplicate` 均在 `SaveRecovery*Tests` 中通过
- [x] 待验证：同卷改名后校验或回滚失败的清理分支需要单独的受控故障证据——2026-12-10 已补：旧实现会删掉唯一副本并报「原存档已保留在原处」；新增 `RecoveryCopyUnverifiedException` 专用保留分支与注入点 `AfterMoveBeforeVerifyForTest`，负对照 1 失败 / 正例 37 通过，证据见 `docs/evidence/2026-12-10-save-rollback-fix/README.md`
- [ ] 后续候选：分块导入——由会话 module 管理 append、已落盘字节与 finish 的文件交接
- [ ] 后续候选：Java 准备——由同一 module 解释手配路径、最低主版本、已安装与缺失状态
- [ ] 恢复列表按钮能力、上传等留在架构报告中的能力项

## 五、文档、基线与门槛维护

- [x] `docs/baseline.md` 曾记 `release/v1.0.12-20261209 @ 9062611`；2026-12-10 已刷新为 `main @ 6610316`，并在 `_worktrees/pg-baseline-6610316-verify` 独立重跑证实四门全绿（C# 1572 / 前端 545 / CSS 133 / 闭包通过，原始日志 `gates-wt-baseline.out`），随后删除临时工作树
- [x] 等当前发版提交波次稳定后，把 `docs/baseline.md` 从 `6610316` 刷新到最新 HEAD（候选 `d180195`，v1.0.14 发版提交，动了 `release-notes/` 与版本号，属门槛敏感路径，故基线会被判过期）：必须在 `D:/Projects/_worktrees/` 临时工作树里跑 `node scripts/gates.cjs --baseline`（主工作区 testhost 仍被目录规则拦截），跑完删除工作树——2026-12-10 已在 `_worktrees/pg-baseline-d09f112` 完成刷新，四门全绿（C# 1573 / 前端 545 / CSS 133 / 闭包），基线记 `d09f112`
- [x] 路线清单保持与代码一致：`node scripts/gen-api-inventory.cjs --check`（2026-12-10 实跑：`api-inventory OK: 101 routes`，exit 0）
- [x] 给 `.gitignore` 补 `.env` 忽略规则（已补：`.env` / `.env.*` 一律忽略，仅 `.env.example` / `.env.sample` / `.env.template` 模板例外；仓库根 `cdn.env` 同拦）
- [x] 发版前跑版本一致性检查：`node scripts/check-release-consistency.cjs`（2026-12-10 实跑：csproj=1.0.14 · 说明=v1.0.14.md · tag=v1.0.14，exit 0；v1.0.0 历史缺说明为已知不追溯项）
- [ ] `docs/open-items.md` 销项时同步移出条目，历史交接与证据保留不删
- [x] S1-04 路由清单与文档对齐（补 `POST /api/instances/{id}/stop`，101 条）
- [x] S1-02 他家启动器实例识别与导入（`LauncherInstanceScanner.cs` + 7 条单测）
- [x] S1-01 OPEN-10 CDN 发布预研
- [x] S1-03 Mod 事务化更新与删除保护核查（现有实现已满足，无代码改动）
- [x] 清理 `pineglow-*` 增量临时残留并记入 `docs/cleanup-log.md`

## 六、平台与已知限制

- [x] 两处 POSIX 缺口：`PathSafetyGuard.PathsEqual` / `FileRecoveryService.IsPathInside` 已由 `e4f583c` 统一为平台感知比较；非 Windows 重解析链为 `ResolveLinkTarget` 的 best-effort，交付平台 win-x64 不受影响（2026-12-10 L6 复核，29 条路径用例通过，证据 `docs/evidence/2026-12-10-l6/README.md`）
- [ ] macOS 下 testhost 加载 `Pineglow.Launcher.dll` 报 `FileNotFoundException`，非交付平台不修
- [x] 主工作区 `dotnet test` 假失败已定位到 Windows 低完整性标签（`Low Mandatory Level:(OI)(CI)(NW)`）+ Codex Windows Sandbox 的用户/ACL，不是杀毒产品；验收一律在项目根之外的 `_worktrees/` 工作树跑（证据同上）
- [ ] 交付平台口径保持「只支持 win-x64」，README 与发布说明不得写成三平台可用
- [x] 历史销项：OPEN-02、03、04、05、07、08 均已关闭并移出 `docs/open-items.md`
