# v1.6.3 模组中文大词典 provenance

## 结论
- 内置词典 `mods`：**194 → 2477**（新增 2283；总数 2568 = mods 2477 + categories 35 + loaders 15 + phrases 41）。
- 既有 194 条全部保留（0 missing / 0 changed），categories/loaders/phrases 未丢。
- 逐条来源：`docs/evidence/v1.6.3-i18n/provenance.json`（2283 条新映射，含锚文本、模组页 URL、分类页 URL、许可证、抓取时间）。
- 冲突 30 条（同一英文名多个中文名）；保留先出现且有模组页来源的版本，冲突明细在 provenance `conflicts`。
- 加载 + 1000 次匹配实测 **12.17ms**（`GlossaryPerformanceTests`，entries=2567）。
- 同配置单文件 EXE：1.6.2 `53,798,194` B → 本分支 `53,839,154` B，增量 **40,960 B（0.039 MB）** ≤ 3MB。词典本身 16,010 → 122,122 B（+106,112 B）。
- 全量 gates 结果见 `docs/evidence/v1.6.3-i18n/gates.log`。

## 来源探测
### 1) GitHub 原始文件（优先，但未采用为模组名来源）
- `CFPAOrg/Minecraft-Mod-Language-Package`：`https://github.com/CFPAOrg/Minecraft-Mod-Language-Package`，`LICENSE` = **CC BY-NC-SA 4.0**（文件头 `Attribution-NonCommercial-ShareAlike 4.0 International`）。
- 抓取到的 `main` commit：`1f2d3559b9862dd9b896b40473b09ee0b12a9849`（2026-12-10）。
- 检查结论：该仓库的 `projects/assets/<mod>/<version>/<ns>/lang/zh_cn.json` 只翻译 item/block/UI 文本；抽样 30 个文件没有稳定的 `itemGroup.<modid>`/模组标题键，不能把任意 lang 值当模组名。为避免“用物品翻译冒充模组名”，不采用该源作为模组名映射。

### 2) MC百科分类页（采用）
- 入口：`https://www.mcmod.cn/class/category/1-1.html` 等 35 个分类；抓取时间 **2026-12-23T08:34:04.700Z**（本地 2026-12-23）。
- 页面页脚明确：除另有声明，开放公共编辑内容使用 **CC BY-NC-SA 3.0**（`http://creativecommons.org/licenses/by-nc-sa/3.0/`）。
- 每条映射的来源保留两层：`url` = 模组页（`https://www.mcmod.cn/class/<id>.html`），`pageUrl` = 抓到该条的分类页。
- 抓取纪律：脚本固定 `DELAY_MS = 1100`（≥1 秒/次）、只抓 320 页并立即落盘 `docs/evidence/v1.6.3-i18n/mcmod-raw.json`；命中 403 立即停止；已落盘时不再访问网络。

## 抽取规则（为什么可信）
1. 只在分类页 `div.name.t` 卡片内的 `<a href="/class/<id>.html">` 名称锚点取文本；图片、推荐位、导航链接不计入。
2. 文本必须匹配 `[缩写] 中文名 (English Name)`：去掉开头的 `[IC2]` 等缩写；括号前为中文名，括号内为英文名。
3. 中文名必须含汉字，英文名必须含拉丁字母；纯英文/纯中文条目丢弃（没有可配对的另一种语言）。
4. 英文键归一化：trim、连续空白压成一个空格、去掉末尾 ` (CurseForge)` / ` (Modrinth)`；词典查找本身大小写不敏感（`StringComparer.OrdinalIgnoreCase`）。中文值保留页面原文，不做二次机器翻译。
5. 同一英文名多次出现：先到先得；与既有 194 条冲突时既有条目不覆盖；新条目之间的中文差异记入 `conflicts`（30 条）。
6. 每条新增条目都能指回原始模组页；`anchor` 保留原始「中文名 (English Name)」文本，可人工逐条核对。

## 20 组人工可核对映射
| 英文名 | 中文名 | 模组页 |
|---|---|---|
| Industrial Craft 2 | 工业时代2 | https://www.mcmod.cn/class/2.html |
| HBM's Nuclear Tech Mod | HBM的核科技 | https://www.mcmod.cn/class/513.html |
| Create: Biotech | 机械动力：生物科技 | https://www.mcmod.cn/class/27483.html |
| AE2 Crystal Science | 应用能源：水晶科技 | https://www.mcmod.cn/class/24350.html |
| AnvilCraft | 铁砧工艺 | https://www.mcmod.cn/class/14068.html |
| Machinera | 机电纪元 | https://www.mcmod.cn/class/33576.html |
| Create : Copper Dynamics | 机械动力：铜管动力学 | https://www.mcmod.cn/class/33540.html |
| GregTechCEu Modern | 格雷科技现代版 | https://www.mcmod.cn/class/12850.html |
| GregTech 6 CE | 格雷科技6社区版 | https://www.mcmod.cn/class/32292.html |
| Create Fly | 机械动力飞越版 | https://www.mcmod.cn/class/22110.html |
| Aurelium | 樱粉星愿 | https://www.mcmod.cn/class/32282.html |
| CRH-Hexie | CRH-和谐 | https://www.mcmod.cn/class/32828.html |
| Oritech Addons One | Oritech：插件合一 | https://www.mcmod.cn/class/31238.html |
| RotaryCraft | 旋转工艺 | https://www.mcmod.cn/class/85.html |
| Create Aeronautics | 机械动力：航空学 | https://www.mcmod.cn/class/26350.html |
| Singularity Iteration | 奇点迭代 | https://www.mcmod.cn/class/28898.html |
| Matter Overdrive: Community Edition | 超能物质社区版 | https://www.mcmod.cn/class/5526.html |
| Ender IO | 末影接口 | https://www.mcmod.cn/class/181.html |
| Electrical Age | 电力时代 | https://www.mcmod.cn/class/300.html |
| Industrial Crops | 尖端工业化农作物 | https://www.mcmod.cn/class/30586.html |

## 10 条出处（原始锚文本 / 键）
| # | 英文名（provenance 键） | 原始锚文本 | 来源页 |
|---|---|---|---|
| 1 | Create: Biotech | 机械动力：生物科技 (Create: Biotech) | https://www.mcmod.cn/class/27483.html |
| 2 | Create : Copper Dynamics | 机械动力：铜管动力学 (Create : Copper Dynamics) | https://www.mcmod.cn/class/33540.html |
| 3 | Create Fly | 机械动力飞越版 (Create Fly) | https://www.mcmod.cn/class/22110.html |
| 4 | Create Aeronautics | 机械动力：航空学 (Create Aeronautics) | https://www.mcmod.cn/class/26350.html |
| 5 | Create: Crystal Industry | 晶簇工业 (Create: Crystal Industry) | https://www.mcmod.cn/class/31170.html |
| 6 | Mekanism: More Machine | 通用机械：更多机器 (Mekanism: More Machine) | https://www.mcmod.cn/class/20094.html |
| 7 | Applied More Machines | AE2：更多机器 (Applied More Machines) | https://www.mcmod.cn/class/34018.html |
| 8 | Mekanism Community Edition | 通用机械：社区版 (Mekanism Community Edition) | https://www.mcmod.cn/class/6007.html |
| 9 | Applied Energistics 2 Supergiant | 应用能源2超巨星 (Applied Energistics 2 Supergiant) | https://www.mcmod.cn/class/28382.html |
| 10 | Mekanism Compact Fuel | 通用机械：紧凑型燃料产线 (Mekanism Compact Fuel) | https://www.mcmod.cn/class/32289.html |

## 重复/冲突与归一化
- 冲突 30 条，例如 `Create: Steam Powered` 同时出现「蒸汽动力」与「蒸汽动力（非官方）」，保留第一条（`/class/4944.html`）；完整明细见 provenance `conflicts`。
- 英文名大小写不敏感；标点不做激进删除，只归一化空白与末尾来源后缀，避免 `Create` 与 `Create: ...` 被错误合并。
- 既有 194 条人工词典优先，新增不覆盖：`Sodium→钠（渲染优化）`、`Iris Shaders→虹膜光影`、`Fabric API→Fabric 前置 API` 保持不变。

## 许可证与署名
- 采用数据：MC百科分类页（CC BY-NC-SA 3.0）；抓取日期 2026-12-23；逐条 URL 见 provenance。
- 该词典的新增部分按 CC BY-NC-SA 3.0 共享；设置页「关于」已显示来源、许可证、抓取日期，不静默使用。
- CFPA 语言包（CC BY-NC-SA 4.0）仅作探测，不作为本词典模组名数据源；其 commit `1f2d3559...` 记录在上文，便于复核为何未采用。
- 未使用任何大模型生成/编造的中文名；脚本只做锚文本配对与去重。

## attempt 3 复核（同日复跑）

本轮只复核、不改实现；以下为**实跑**数字（原始日志 `docs/evidence/v1.6.3-i18n/gates-fresh.log`）。

| 项 | 实测 |
|---|---|
| 词条 | `mods` **2477** + categories 35 + loaders 15 + phrases 41 = **2568** |
| provenance | entries **2283**；`url` / `pageUrl` / `capturedAt` / `license` / `anchor` 覆盖率 **2283/2283（100%）** |
| 冲突 | **30** 条 |
| 既有 194 条 | **0 missing / 0 changed**；categories/loaders/phrases 与 `eb53496` 深比较完全一致 |
| 词典体积 | `mod-glossary-zh.json` **122,122 B**；provenance **795,966 B** |
| 加载 + 1000 次匹配 | **1.99 ms**（`node scripts/build-mod-glossary.cjs --bench` → `docs/evidence/v1.6.3-i18n/glossary-bench.json`；entries=2477、hits=1000/1000） |
| 单文件 EXE 增量（**同机同参数**两次发布） | `eb53496` **111,717,543 B** → `d8ec8ea` **111,824,039 B**，**+106,496 B ≈ 0.102 MB**（≤3 MB） |
| `node scripts/gates.cjs` | **exit 0**：csharp **2012/0/0**、inventory **702/0**、css-tokens PASS、closure PASS、v15 **6/6** |
| 前端四套 | **72/72**（含 `GLOSSARY-20`、`GLOSSARY-21`） |

> EXE 增量的两套参数会产生不同数值（本表用同一命令分别发布基线与本分支，取更保守的 0.102 MB）。
> `docs/baseline.md` 过期提示（记 `af96257`，本分支 HEAD `d8ec8ea`）属基线自身旧，非本轮引入。

## 归档位置与工具变更（attempt 3 收口）

- 逐条来源文件已从 `dev/PineglowLauncher/Data/` 迁到 **`docs/evidence/v1.6.3-i18n/provenance.json`**（795,966 B，2283 条）：
  词典随发行包走，来源明细属证据归档，不随二进制分发；词典 `_source.note` 与 `scripts/build-mod-glossary.cjs` 均已指向新路径。
- 加载耗时改由**同一构建脚本**的 `--bench` 模式测量（读词典 + 1000 次忽略大小写匹配），结果写 `glossary-bench.json`：
  `readMs 1.26–2.01`、`match1000Ms 0.14–0.74`、`totalMs 1.4–2.75`、`hits 1000/1000`、`budgetMs 50`、`pass true`。
- 重算保护：脚本在「本次新增=0」时**不再覆盖已有 provenance**，避免一次离线重算把历史来源冲成空表（实测已加 guard 并验证 entries 仍 2283）。
- `build-mod-glossary.cjs` 默认模式在无网络时用已落盘的 `mcmod-raw.json` 离线重算（`added=0` 表示词典已是最新），不会重复爬站。
