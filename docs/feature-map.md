# UI Feature Map（给 agent / qa 用）

> 用途：任何 agent 改 UI 前先来这里找「用户怎么到达、用哪个稳定选择器、期望看到什么、哪条命令验证」，不要翻代码猜。
> 维护：新增视图/入口时同步补一行；选择器不稳就不要写进来，标 `待补` 并注明原因。
> 验证命令见 `.agents/skills/verify-ui/SKILL.md`；真实 WebView2 十视图脚本 `scripts/verify-ui-pages-live.cjs`。

## 1. 一级导航（`.nav-item[data-nav="<id>"]`）

| id | 视图 | 期望激活态 / 容器 | 备注 |
|---|---|---|---|
| `installations` | 实例（默认首页） | `.nav-item.active[data-nav="installations"]`，主区含 Hero / 最近动态 | 启动页 |
| `content` | 资源（Mod / 资源包 / 光影） | `.nav-item.active[data-nav="content"]`，`.content-tab` 或内容列表非空 | 含子页签 |
| `playtime` | 游玩统计 | `.nav-item.active[data-nav="playtime"]`，统计卡非空 | |
| `skins` | 皮肤 | `.nav-item.active[data-nav="skins"]`，皮肤预览画布存在 | |
| `news` | 新闻 | `.nav-item.active[data-nav="news"]`，新闻列表/骨架存在 | 依赖网络或 mock |
| `downloads` | 下载 | `.nav-item.active[data-nav="downloads"]`，版本列表或加载中骨架 | 含加载器一览（T-66） |
| `settings` | 设置 | `.nav-item.active[data-nav="settings"]`，`.settings-subnav` 出现 | 子分区见 §3 |

## 2. 灵动岛（`ui/js/dynamic-island.js`）

| 场景 | 如何触发 | 稳定选择器 | 期望 |
|---|---|---|---|
| 收起态（运行中） | 启动实例后 | `#pgIslandHost .pg-island` | 高 36px、胶囊圆角 `--r-island`、含时长 `MM:SS` |
| 运行中极简 | 游戏运行中 | `.pg-island[data-minimal="true"]` | 只显示时长，不展开任务 |
| 下载进行中 | 下载任务开始（mock 或真实） | `.pg-island .pg-island-bar` / 进度环 | 文案含「下载」「%」；展开含任务列表与「全部暂停」 |
| 更新可用 | 有新版提示 | `.pg-island .pg-island-dot` | 文案含「有新版本」 |
| 备份 / 恢复 | 触发自动备份或手动恢复 | `.pg-island .pg-island-bar` | 文案含「备份 n/m」或「恢复 n/m」 |
| 一般提示 | `SG.island.notify(...)` 或 toast 镜像 | `.pg-island` | 一行文案，展开有详情 |
| 展开面板 | 点击胶囊 / hover | `.pg-island-ie-head`、`.pg-island-ie-grid`、`.pg-island-ie-actions` | 宽 384px、三格数据（时长/内存/FPS）、三个按钮且危险色只在「结束进程」 |
| 关闭开关 | 设置 → 外观 → 显示状态胶囊 | `#toggleDynamicIsland` | 关闭后 `#pgIslandHost` 从 DOM 移除，tick 停止 |

测试对应：`ui/tests/dynamic-island.test.cjs`；截图目录 `docs/evidence/T-77-灵动岛-*`。

## 3. 设置子分区（`ui/js/settings.js` 动态渲染）

| 分区 | 稳定选择器 | 期望 |
|---|---|---|
| 外观 | `#set-appearance` | 主题卡（默认 + 自定义）、`#toggleIsland` 家族开关、主题工作室入口 `#btnOpenThemeStudio` |
| Java 与内存 | `#set-java` | Java 路径、内存滑杆、手选 Java 按钮 |
| 下载与更新 | `#set-download` / `#set-update` | 下载源、自动检查更新、检查更新按钮 |
| 账号 | `#set-account` | 账号卡列表、删除按钮走确认框 |
| 日志 | `#set-logs` | 打开日志目录、日志查看器入口 |
| 存储 | `#set-storage` | 占用统计、清理按钮走确认框 |
| 高级 / AI / 快捷 | `#set-advanced` / `#set-ai` / `#set-quick` | 各自开关与表单 |

> 子导航选择器 `待补`：settings 子导航目前由 JS 生成，若需稳定点击请让实现方补 `data-sub` 属性后回填本表。

## 4. 主题工作室（抽屉）

| 元素 | 选择器 | 期望 |
|---|---|---|
| 抽屉容器 | `#modalHost[data-drawer="true"] .modal` | 玻璃 standard 档（`glass-standard`） |
| 列表/编辑器 | `.theme-card` / 编辑器表单 | 默认卡只读、自定义卡有选中徽记 |
| 8 色编辑器 | 颜色输入 + hex 文本 | 非法值字段级报错、保存按钮禁用 |
| 背景图 | 导入按钮 | png/jpg/webp ≤10 MiB，失败有原因 |
| 恢复默认 | 抽屉内按钮 | 覆盖层移除、selectedId 置空、profile 保留 |

## 5. 已知不稳定/待补

- 实例右键菜单：需 `SG.__test__.openInstanceMenu` 或真实点击（JS 点击有冒泡自关干扰，qa 已在证据里记录）。
- 设置子导航：缺 `data-sub`，见 §3 备注。
- 新闻/下载依赖网络，离线时按骨架/错误态断言，不按真实数据断言。
