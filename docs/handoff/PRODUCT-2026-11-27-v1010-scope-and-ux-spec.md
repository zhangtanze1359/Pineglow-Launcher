# v1.0.10 产品范围、术语口径与新建实例需求规格（2026-11-27）

- 编写人：产品经理
- 对齐文档：[v1.0.10 任务清单](<../v1.0.10任务清单-2026-11-27.md>) · [v1.0.10 四线接口契约](CONTRACT-2026-11-27-v1010-ux-interfaces.md) · [v1.0.10 发版时间表](HANDOFF-2026-11-27-v110-release-plan.md) · [核心 P0 交接](HANDOFF-2026-11-27-n10-core.md)
- 目标：锁定今晚（2026-11-27 24:00 前）v1.0.10 发布范围，敲定小白术语双语基线与「创建实例智能化」产品拆解，解除 UI/UX 与前端开工阻塞。

---

## 一、v1.0.10 发布范围拍板（与前端、构建、架构师、总监对齐）

1. **核心范围**：只包含用户最新反馈的 **6 项体验修复**，**不捆绑**大型历史积压项，确保今晚 24:00 前交付可用且体验明显改善的成品：
   - **P0**：启动器内下载的版本无法启动（核心开发已冻结 [n10-download-launch-core.patch](<../evidence/2026-11-27-n10-core/n10-download-launch-core.patch>)，待独立复验；前端合流时以 `SG.downloads.taskStore` 为准并保留完成后 `refreshState` 钩子）。
   - **P1**：主页「下载队列」不显示任务 + 进度不实时、需切页刷新（前端按契约 A 抽唯一状态仓库 `SG.downloads.taskStore`，`refreshHomeQueue` 与 `downloads.js` 共同订阅，活动任务约 1 秒轮询、空闲即停）。
   - **P2**：进度条干巴巴无动效（UI/UX 按契约 C 在冻结 DOM 上只加类与 CSS 渐进填充/流光/完成反馈，过 `css-tokens` 78 token 审计与 `prefers-reduced-motion`）。
   - **P2**：术语对小白不友好（UI/UX + 产品按本文第二节双语口径落地到 `ui/js/i18n.js` 与键引用处）。
   - **P2**：创建实例不智能（无版本引导已由核心开发 P0 补丁顺带落地；UI/UX + 前端叠加本文第三节自动命名与玩法预设卡，不新增后端破坏性契约）。
2. **顺带纳入的低风险发版/样式收口**（不超 17:00 冻结闸）：
   - `update.json` 的 `notes` 字段写入完整更新说明，避免 Gitee/GitHub 简介拉取失败时更新弹窗只显示一行标题（回应测试与审查工程师）。
   - `.toast` 补 `width: max-content` 修复窄窗折行，及 `.download-retry-btn:hover` 悬停变暗修复（回应 UI/UX 设计师）。
   - `RuntimeFrameworkVersion` 固定评估（回应测试与审查工程师，由构建与发布决定是否纳入本版）。
3. **明确延后至 v1.0.11+（不进今晚）**：
   - 存档恢复搬迁保护二轮返工、`PERF-00～04`、高危操作防呆双保险、`config.json` 损坏跨接口实例 ID 不一致、独立可点击退出告警面板重构、架构扫描加深重构、完整创建向导、功能清单/路线图大刷新。
4. **17:00 代码冻结退化策略**：
   - 严格按 `P0 下载版本可启动 > P1 队列同步与实时进度 > P2 进度条动效 > P2 术语与新建实例向导` 取舍。若时间不足，新建实例保留核心开发的「去假 `1.21.1` + 一键跳下载」与「自动默认命名 + 1 句预设推荐摘要」。

---

## 二、新手术语通俗化双语口径（落地 `ui/js/i18n.js`）

### 原则与测试兼容红线
- 采用 **「白话主词 + 括号/副说明保留原识别词」**，既让新手一眼看懂，又不让老玩家和既有脚本迷路。
- **禁止破坏既有自动化测试强断言**：
  - `ui/tests/a6-bisect-safety-guidance.test.cjs` 强断言 `实例副本` / `instance copy`；
  - `ui/tests/game-exit-notice.test.cjs` 强断言 `ExitCode {code}`（如 `/ExitCode 1/`）与 `未知` / `unknown`；
  - `ui/tests/current-version-errors.test.cjs` 依赖 `[data-vfilter="snapshot"]`（属性不动）以及核心开发在 `n10-download-launch-core.patch` 新增的 `inst.noVersionsHint` / `inst.goDownload` / `inst.versionRequired` 键。

### 首批 5 个高频界面确定改写表（中英双语成对）

| 位置 / `i18n.js` 键 | 当前文案（中文 / 英文） | v1.0.10 目标文案（中文 / 英文） | 说明 |
| --- | --- | --- | --- |
| `inst.new` | `新建实例` / `New Installation` | `新建游戏配置` / `New Game Profile` | 按钮简短，副文案保留“实例”建立对应 |
| `inst.createTitle` | `新建实例` / `New Installation` | `新建游戏配置（实例）` / `New Game Profile (Instance)` | 弹窗标题保留识别词 |
| `inst.subtitle` | `每个世界，都有自己的版本与模组。` / `Each world gets its own version and mods.` | `每个配置相互独立，存档与模组互不干扰。` / `Each profile keeps its own saves, mods, and version.` | 直白解释为什么叫“实例/配置” |
| `inst.nameLabel` | `实例名称` / `Instance Name` | `配置名称` / `Profile Name` | 与主词统一 |
| `dl.snapshot` | `快照` / `Snapshot` | `测试版（快照）` / `Beta (Snapshot)` | `[data-vfilter="snapshot"]` 不变 |
| `set.javaBundled` | `使用内置 JRE（默认）` / `Use Bundled JRE (Default)` | `使用自带游戏运行环境（Java，推荐）` / `Use Built-in Java (Recommended)` | 去掉 JRE 缩写门槛 |
| `set.javaPathName` | `Java 运行时路径` / `Java Runtime Path` | `游戏运行环境（Java）` / `Java Environment` | 通俗易懂 |
| `set.javaAuto` | `自动（检测到 {n} 个 JDK）` / `Auto ({n} JDKs detected)` | `自动选择（已找到 {n} 个 Java）` / `Auto-detect ({n} Java found)` | 去掉 JDK 缩写 |
| `set.jreNotFound` | `未检测到已安装的 JDK，将使用内置 JRE` / `No installed JDK detected, using bundled JRE` | `未找到系统 Java，将自动使用自带运行环境` / `No system Java found; using built-in Java` | 避免新手以为报错 |
| `set.mirrorName` | `使用下载镜像（国内加速）` / `Use Download Mirror (China)` | `国内下载加速（BMCLAPI）` / `China Download Mirror (BMCLAPI)` | 保留 BMCLAPI 便于排查 |
| `set.authlibLogin` | `外置登录` / `Authlib Login` | `第三方皮肤站登录` / `Skin Site Login (Authlib)` | 副说明保留 `authlib-injector` |
| `set.authlibTitle` | `外置登录（皮肤站）` / `Authlib Login (Skin Sites)` | `第三方皮肤站登录（外置登录）` / `Skin Site Login (Authlib)` | 兼顾新老玩家 |
| `launch.exitNotice` | `游戏进程已退出：ExitCode {code}，共运行 {seconds} 秒。若未能进入游戏，请在「设置 → 本地诊断」查看日志。` | `游戏意外退出（ExitCode {code}，运行 {seconds} 秒）。可在「设置 → 本地诊断」查看原因。` / `Game exited unexpectedly (ExitCode {code}, ran {seconds}s). Check "Settings -> Local Diagnostics" for details.` | 严格保留 `ExitCode {code}` 与 `未知`/`unknown` 测试锚点 |

> 说明：代理/TUN/Mod 二分定位等高级功能术语本版保持现状，不跨面硬改，确保 17:00 前零误伤既有测试。

---

## 三、「创建实例不智能」拆解与产品规格

对照源码（`ui/js/launcher.js` `#btnNewInstall`、`LocalApiService.Instances.cs` `HandleCreateInstanceAsync`、`InstanceService.cs` `CreateDefault`、`MemoryAllocationService.cs` `Recommend`），当前共有 **4 个体验断层**，其中第 1 项已由核心开发在 P0 补丁顺带解决：

1. **[已由核心 P0 补丁解决] 无可用版本时硬塞假 `1.21.1`**：[n10-download-launch-core.patch](<../evidence/2026-11-27-n10-core/n10-download-launch-core.patch>) 已改为 `inst.noVersionsHint`（「暂无已安装版本」）+ `inst.goDownload`（「先去下载版本」）直达下载页，并阻止空版本创建。UI/UX 与前端后续叠加改造时保留这 3 个键与禁用逻辑，不重复造轮子。
2. **智能默认命名 + 重名自动去重 + 零拦截提交**：
   - 打开弹窗选定默认版本、或切换版本/玩法预设时，自动生成建议名称（如 `原版 1.21.1` / `流畅优化 1.21.1` / `模组探索 1.21.1`）；若用户未手动编辑过输入框，切换版本或预设时跟随更新建议名；
   - 若 `STATE.instances` 中已存在同名配置，自动追加不冲突后缀（如 `原版 1.21.1 (2)`）；
   - 点击「创建」时（仅当有本地版本时），若输入框为空，直接回落使用当前建议名称提交（不再弹出 `请填写实例名称` 阻断用户），同时满足后端 `HandleCreateInstanceAsync` 名称非空校验。
3. **单屏 3 档玩法预设卡 + 透出隐藏的智能推荐（不改 `POST /api/instances` 契约）**：
   - 经核查，后端 `InstanceService.CreateDefault` **已经**调用 `MemoryAllocationService.Recommend`（读取系统可用内存 `GC.GetGCMemoryInfo().TotalAvailableMemoryBytes` 与版本）自动计算 `MaxMemoryMb` 并开启 `UseAutoMemory = true`，启动前也会自动匹配/安装所需 Java——只是前端弹窗完全没告诉用户。
   - 在版本选择旁提供 3 个轻量单选卡：
     - **原版纯净（推荐新手）**：稳定流畅，适合直接开玩；
     - **流畅优化**：适合中低配电脑或日常长期存档；
     - **模组探索**：适合准备安装 Mod 或整合包的玩家（提示创建后可点「管理 Mod」）。
   - 弹窗底部显示 1 行诚实环境摘要：「创建时将按游戏版本与系统内存自动分配内存，启动时自动匹配或安装所需 Java」。
4. **创建后丝滑衔接**：
   - 创建接口成功后，后端已自动将 `SelectedInstanceId` 设为新实例；前端刷新首页与实例列表，Toast 提示「已创建并切换为当前配置，回首页点开始游戏即可启动」。
5. **推迟到 v1.0.11+**：完整多步创建向导（在线版本+加载器一键下载安装、独立游戏目录选择、自定义内存覆盖）。

---

## 四、产品侧验收标准（供测试与审查工程师 19:00 后对照验收）

1. **下载与启动闭环**：在启动器下载页下载一个新版本完成后，当前选中实例自动关联该版本（或新建配置选中该版本），回首页点「开始游戏」可完成预检并真实进游戏。
2. **首页队列实时同步**：在下载页点击下载后切回首页，首页「下载队列」立即出现该任务且进度条实时前进，无需切页刷新；任务完成后状态明确更新，无活动任务时不空耗轮询。
3. **动效顺滑且不遮信息**：进度条具备平滑过渡/流动反馈且仍可清晰读出进度数值与状态。
4. **术语新手可读**：走查首页、下载页、新建配置、常用设置、启动/崩溃提示，中英文切换均无生硬英文缩写裸露或缺失键，且不破坏既有退出/恢复/筛选断言。
5. **创建配置智能顺手**：无本地版本时给出「先去下载版本」引导（无假 `1.21.1`）；有本地版本时打开新建弹窗已有预设推荐、自动命名与系统推荐内存/Java 说明，不填名字直接点「创建」也能一步建成并立即可玩。
