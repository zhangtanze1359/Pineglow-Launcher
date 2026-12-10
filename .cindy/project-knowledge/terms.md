# 术语

> 跨需求稳定的业务术语。写入前已与当前代码核对；依据写在各条末尾。

### 侧车（sidecar，`.mcmini.json`）

从 Modrinth / CurseForge 安装或更新 Mod 时，除 jar 外还会在**同目录、同名**后追加 `.mcmini.json` 写一份来源记录：`a.jar` → `a.jar.mcmini.json`，字段 Source / ProjectId / VersionId / VersionNumber / InstalledAt。

侧车与 jar 是**一对**，按"同一次恢复操作的文件对"处理：删除 Mod 是隔离而不是删——jar 与侧车一起移进恢复区，恢复/撤销时一起移回（默认不覆盖同名文件，撤销替换时客户端显式传 `overwrite:true`）。

两个边界，容易写错：

- **手动导入的 jar 没有侧车**（拖拽或文件选择导入只做结构校验，不写来源），列表里它就没有 `OnlineSource` / `ProjectId` / `VersionId` / `OnlineVersionNumber`，不能被当作平台安装的 Mod。
- 资源包与光影也**不**走这个侧车，它们的元数据在包内（`pack.mcmeta`、`shaders/` 下的着色器文件）。

注：`ModService.DeleteMod` 是真删除且会连侧车一起删，但当前没有生产调用点（测试同名用例走的是 `/api/mods/{name}/delete` 的隔离接口）；判"删除"行为时认接口，不要认这个方法名。

> 依据：`ModService.cs:137-152`（WriteOnlineMetadata）、`:206-227`（ApplyOnlineMetadata）、`:231-241`（MoveOnlineMetadata）；`LocalApiService.Mods.cs:94-121`（删除=恢复区隔离 jar+侧车）；`FileRecoveryTests.cs:140`；导入不写侧车见 `feat/l2-20261210@e59ed2d` 的 `LocalApiService.Mods.Import.cs`。
