# 独立走查交叉核对

基线：49b371bb39806fdc6796abc42784e09ba2af8dce。Orca 独立走查在 UTC+08 16:33–16:34 完成，Dispatch `ctx_9f719798ab75`。产品测试 0，构建 0。

初始报告记载一条长文件路径状态异常。对独立工作树用默认 Git 读 diff 曾返回 Filename too long。用单命令 `git -c core.longpaths=true -C D:/Projects/_worktrees/松光启动器/architecture-scan-20261125 diff --quiet HEAD` 复核退出 0，同配置 status 无输出，未改 Git 配置或历史文件。

- 存档：SaveRecoveryService.cs:181–190 记录 failed、保留副本，373–375 拒绝恢复，455–471 允许清理。由两个走查分别确认。273–289 的同卷失败风险保留为待验证假设。
- 导入：LocalApiService.Instances.ImportUpload.cs:155–182、195–206 的 offset 与文件写入顺序由两个走查分别确认。前端 operationId 未随分块请求发送，旧单请求已有取消注册。性能改动另见原计划。
- Java：LocalApiService.Instances.Import.cs:203 与 Instances.Launch.cs:115 复用 ResolveJavaPathAsync。Launch.cs:301、323 可调用运行时安装，实际预检、启动和并发需要验证。

主工作区近期变更历史、diff 与证据版本见 source-root.txt，扫描前后状态分别记录。Claude 比较的候选范围和测试要求见简报。