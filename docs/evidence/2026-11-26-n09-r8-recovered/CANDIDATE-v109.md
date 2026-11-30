# v1.0.9 发布候选（r8 修复 + 1.0.9 元数据）

时间：2026-11-27 00:45 左右
构建人：构建与发布工程师

## 1. 输入

| 项 | 值 |
|---|---|
| 基线 | `49b371bb39806fdc6796abc42784e09ba2af8dce` |
| r8 修复补丁 | `2026-11-26-n09-r8-recovered/n09-start-download-r8-recovered.patch`，SHA-256 `AAA06E20…A97CDE0E`（21 文件） |
| 版本号 | `dev/PineglowLauncher/Pineglow.Launcher.csproj` `<Version>1.0.9</Version>` |
| 更新说明 | `release-notes/v1.0.9.md` |
| 叠合补丁 | `n09-start-download-r8-v109.patch`，98,597 字节，SHA-256 `CE11E018…41CDE7A1`，22 文件（r8 的 21 个 + release-notes） |

## 2. 构建产物

- 名：`candidate-v109-1.0.9.exe`（本目录）
- 大小：53,429,554 字节
- `FileVersion`：1.0.9.0；`ProductVersion`：1.0.9+49b371bb…
- SHA-256：`3C1F250C492D2D19670E47BDFF00E92E3092F35A4FED1ADD859215D83733EDB2`

## 3. 校验

- 一致性检查：`csproj=1.0.9 · 最新说明=v1.0.9.md`，退出 0（仅 v1.0.0 历史缺口警告）。
- 四道门（含 1.0.9 元数据）：C# **1525**、前端 **519**、CSS 78 token、资源闭包，零失败零跳过，退出 0（`gates-candidate-v109.txt`）。
- 构建机未注入 CurseForge Key（与 v1.0.8 发布物一致）。

## 4. 状态

- **未提交、未打 tag、未推送、未发布。** 主树 `49b371b` 未动（tracked 改动 0）。
- 该候选是“修复 + 版本号”的发布级重建，但 **r8 尚未经独立复验**。按流程：独立复验 PASS → 用本补丁最终冻结 → 合入 → 打 `v1.0.9` tag → 双源发布与升级验收。
- CI 会用 tag 版本号重算 `-p:Version`，并断言程序集版本等于 tag；本候选的 1.0.9 与将来 tag 对齐。
