# 松光启动器性能执行提示词 · 2026-11-25

以下内容用于在取得实施授权后交给执行者。

```text
你负责松光启动器的性能取证与指定优化包。先读项目 AGENTS.md、docs/open-items.md、docs/性能优化方案-2026-11-25.md 和 docs/handoff/HANDOFF-2026-11-25-codex-performance.md。使用 Matt Pocock 的 diagnosing-bugs 性能流程，先构建测量反馈循环、复现并缩小问题，再一次验证一个变量。按项目规则仅在 D:/Projects/_worktrees/ 的专用工作树执行。

参考分析提交为 49b371bb39806fdc6796abc42784e09ba2af8dce。开工时用 pwd、git rev-parse --show-toplevel、git rev-parse HEAD、git status --short --untracked-files=all 与 diff 冻结现场。如果执行范围与批准的候选提交不一致，先指出差异。保留主工作区、旧证据、用户数据、未跟踪文件和既有门槛。

第一段仅做已授权的 PERF-00：在隔离目录上准备 win-x64 发布形态，以 portable.flag 和明确的 UI 包目录运行。确认 WebView2 和应用的所有写入路径，再启动候选。使用测试实例、合成数据和受控网络。按分组测进程启动、首页可交互、/api/state、Java 发现、实例内容摘要、/api/stats、整合包内存和首进度。采集命令、CWD、UTC+08、版本、EXE 哈希、退出码、测试总数/失败/跳过、逐次样本、超时和跟踪路径。

第二段只实施明确批准的任务卡。PERF-01 先验证首页的 Java / 内容扫描 / 统计归因，再调整造成用户等待的单一阶段。PERF-02 先复跑 inspect-ui.cjs，再用 file.size + begin + 逐块读取替代整文件预读，保留服务端总量和单块配额。用真实隔离 HTTP 与 WebView2 复验上传进度、边界字节与取消。扩大导入容量或重建取消协议要单独确定范围。

允许修改的路径以本轮任务简报为准。建议就 PERF-01 明列涉及的 ui/js、LocalApiService 实例与状态文件和针对性测试。PERF-02 优先 ui/js/api.js 与针对性测试，真实链路证据落新目录。其余产品代码默认只读。禁止修改发布和 CI 门槛、删减测试、降低校验、操作主工作区旧文件、提交、推送、打 tag、发布或触碰线上服务。

先记录可复现的 RED，用现有路径做最小调整，再复跑 GREEN。用同机同数据交错测基线和候选，分开报告冷/热与受控/真实场景。保留速度、正确性和隐私的验收线。完成后将原始证据写入独立的 docs/evidence/<本轮目录>，交接写明路径、限制、复现命令和 RESULT。交由独立验收者另建工作树复验，FormalPhaseApproval=NOT_GRANTED。
```
