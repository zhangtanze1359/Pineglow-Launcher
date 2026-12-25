# W3-2（R9 身份分层 + 令牌生命周期自助恢复）第一阶段交付记录

> 工作树 `pg-w3-r9-20261225`，分支 `feat/w3-identity-lifecycle-20261225`（从 Wave 1 验收线 `b239148` 新开）。状态：**仅账号会话状态分类与 API 摘要**；账号卡 UI、一键刷新/重新登录/移除保留存档、导出脱敏抽检未开始。

## 已交付

- `AccountSessionClassifier.cs`（纯函数，不读取/不输出令牌、邮箱）：
  - `AccountSessionStatus(State, Label, Summary, CanLaunchOnline, CanLaunchOffline, CanRefresh, CanRelogin, ExpiresAt, NextAction)`；`ExpiringWindow=10 分钟`。
  - 离线 → `offline_ready`（可离线启动，不可在线，不冒充微软登录）。
  - 第三方 authlib：信息不全（用户名/UUID/AccessToken/AuthServerUrl 任一空）→ `third_party_incomplete`（可重登、不可启动）；完整 → `third_party_ready`（可在线启动；令牌生命周期由认证服务器管理）。
  - 微软账号：无刷新/无可用访问令牌 → `needs_relogin`；仅无刷新且访问令牌未过期 → `access_only`（或 10 分钟内 `access_expiring_relogin`）；有刷新无过期时间 → `refreshable`；有过期时间已过 → `expired_refreshable`（可刷新/重登/受限离线）；10 分钟内将过期 → `expiring`；否则 `active`。
  - Summary 明确说明合法离线范围，不伪造在线身份；不包含令牌值。
- `LocalApiService.Accounts.cs`：`BuildAccountSummary` 新增 `session`（每账号按当前 UTC 分类）。`/api/accounts` 与 `/api/state` 的 accounts 自动带会话状态对象。
- 测试 `AccountSessionClassifierTests`（3 条）：
  1. 离线 ready（可离线不可在线、Summary 含「不代表已登录」）；第三方 ready（可在线，Summary/ToString 不含 AccessToken 值）与 incomplete（可重登不可启动）；
  2. 微软生命周期矩阵：无凭据 needs_relogin、仅刷新凭据 refreshable（可刷新、NextAction 刷新会话、不泄露 refresh 值）、过期 expired_refreshable、即将过期 expiring、有效 active、仅访问令牌 access_only（可在线不可刷新但可重登）；
  3. 真实 LocalApiTestHarness GET /api/accounts：离线账号返回 `session.state=offline_ready`、label「离线可用」、canLaunchOffline=true、canLaunchOnline=false；响应不含 accessToken/refreshToken 属性名（仅有 accessTokenExpiresAt 时间字段）且无 TOPSECRET。
- 定向 3 通过；全量门禁见 `gates-w3-r9-stage1-baseline.txt`。

## 未完成 / 限制

- 无 v2 账号卡状态/上次验证/可用范围 UI；状态每次计算不持久「上次验证时间」；无 `refreshing` 瞬态/并发刷新锁。
- 无一键刷新会话按钮后端动作、无一键重新登录流程接线、无移除账号并保留存档（现状未动）、无导出包脱敏抽检（导出功能未改）。
- Authlib AccessToken 在 ConfigStore 加载时从 SecretStore 读取；测试中用内存 LauncherAccount 调用纯分类；API 测试只覆盖离线账号（Authlib/Microsoft 的真实 SecretStore 凭据布局未在 API 回环测）。
- 未改前端/CSS/版本号/工作流；未推送、未合入 main、未打 tag、未发 Release；`FormalPhaseApproval=NOT_GRANTED`。## 独立复核（第一阶段 @ 16a29f6 / 基线 a702187）
- 另起干净工作树 `pg-w3-r9-qa1-20261225`（临时分支 `qa/w3-r9-verify-20261225`，从 a702187 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2118 通过 / 0 失败 / 0 跳过；前端 755 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 16a29f6）。日志：`D:/Projects/_worktrees/pg-w3-r9-20261225-evidence/gates-w3-r9-stage1-qa-independent.txt`。
- 复核范围仅自动门禁/单测；无账号 UI/刷新/重登/移除动作，未做真实微软 OAuth 刷新实机。
