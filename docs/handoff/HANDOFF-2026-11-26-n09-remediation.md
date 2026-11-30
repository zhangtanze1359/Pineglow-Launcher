# 松光启动器 v1.0.9 · N09-09～11 第二轮候选交接

**已完成两个阻断项的返工，第二轮独立复验待完成。** 本轮没有合入或发布。 `FormalPhaseApproval=NOT_GRANTED`。

- 源项目 `D:/Projects/松光启动器`。基线 `49b371bb39806fdc6796abc42784e09ba2af8dce`。执行目录 `D:/Projects/_worktrees/pineglow-n09-remediation`。原独立验收候选保留。 [现场](../evidence/2026-11-26-n09-remediation/source-before.txt)
- 清单结构错误或非空列表全部缺少有效字符串 ID 时，尝试配置中的备用源。合法空数组保留空结果，混合对象中保留有效记录。主版本和来源的时间预算沿用第一轮。设置调用已注入的刷新接口，保存成功后显示新来源，防止不同弹窗重复发起切换。
- 香港时间 12:59 左右，原候选下载源界面专项 1 项失败，C# 6 项中 3 失败，均退出 1。修复后 C# 专项 6 条通过，Web 专项 47 条通过，均零失败、零跳过，退出 0。 [C# 失败](../evidence/2026-11-26-n09-remediation/red-csharp.txt) · [设置失败](../evidence/2026-11-26-n09-remediation/red-ui.txt) · [C# 复跑](../evidence/2026-11-26-n09-remediation/green-csharp.txt) · [前端复跑](../evidence/2026-11-26-n09-remediation/green-ui.txt)
- 13:02 完成全量四门，C# 1518 和前端 515，失败 0、跳过 0。CSS 变量和 UI 资源检查通过，退出 0。 [门槛原始结果](../evidence/2026-11-26-n09-remediation/gates.txt)
- 13:01 完成本地 Windows x64 单文件构建，退出 0。便携副本实测从官方源切换到 BMCLAPI，设置立即显示“当前：BMCLAPI”，隔离配置读回一致。正式版本号尚未调整，构建未注入 CurseForge 发布密钥。 [构建与产物指纹](../evidence/2026-11-26-n09-remediation/publish.txt) · [界面截图](../evidence/2026-11-26-n09-remediation/source-confirmed.png) · [配置读回](../evidence/2026-11-26-n09-remediation/source-persistence.txt)
- [完整第二轮补丁](../evidence/2026-11-26-n09-remediation/n09-start-download-r2.patch) 共 15 个文件，SHA-256 `8F6272FAE9BAE9D707B26A03EB042DFCBC7DD4ED573FBC155AF6F99EFF24C606`。以干净基线应用完整补丁。 [补丁检查](../evidence/2026-11-26-n09-remediation/candidate-freeze.txt)
- [第一轮独立复验](HANDOFF-2026-11-26-n09-independent.md) 已验证原版和合成 Fabric 进入单人世界、Java 21 自动补齐、慢源回退和离线提示。第二轮未重跑真实进世界。用户受影响实例、Java 安装失败再试、自然秒退及两版各 20 次桌面性能对照仍待补。现有团队在独立 Git 工作树复验。
 
RESULT: BLOCKED
