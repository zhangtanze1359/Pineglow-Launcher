# v1.0.10 测试版 GitHub 发布记录（2026-12-03）

## 结果

- Release：<https://github.com/zhangtanze1359/Pineglow-Launcher/releases/tag/v1.0.10>
- 标题：`v1.0.10 测试版`
- 类型：**Pre-release**，未占用 Latest；`releases/latest` 仍是 `v1.0.9`
- tag：annotated tag `v1.0.10`，tag 对象 `a8b977b6d0e012acda27a45b90a56c4abf38a95a`
- tag 指向提交：`489bd700f65db953b1a82a06a32f29026f5fa748`（`main`）
- 远端 `main` 已从 `4250d75` 更新到 `489bd70`
- Release 工作流：run `47120562623`，`success`，耗时约 35 分 51 秒

## 发布资产

- `Pineglow-Launcher-win-x64-single-file.exe`
  - 53,577,187 字节
  - SHA256 `321bafd2e346503045eb90bba552cdf03dd928b0a45d4876c9b7670fd1c8dd70`
- `manifest.json`
  - 4,856 字节
  - GitHub asset digest `sha256:98197919e6f6ccb06325c30d8971c60c000e8238ff63feb4fee0ae499ede9820`
- `LICENSE`
  - 35,823 字节

`manifest.json` 与最终 EXE 已逐项核对：

- `version = 1.0.10`
- `size = 53577187`，与实际 EXE 一致
- `sha256 = 321bafd2...`，与实际 EXE 一致
- `url` 指向本次 GitHub Release 的 win-x64 单文件附件

## CI 门槛

- `verify` job：通过
  - C#：1550 通过 / 0 失败 / 0 跳过
  - 前端：544 通过，测试清单双向一致
  - UI 资源闭包：完整，无缺失引用
- `release` job：通过
  - 最终 EXE 自检 `curseforge-key=present`，退出码 0
  - 发布目录已清理 PDB 2 个
  - 发布目录恰好 1 个 EXE，无外置 UI、无原生 DLL
  - 单文件冷启动：PASS，18 项检查 0 失败（CI 无交互会话，跳过窗口标题检查）
  - `manifest` 与最终附件一致
  - 真实默认更新源检查：当前默认源仍返回 `latestVersion=1.0.9`，`updateAvailable=false`

## 对已上传 EXE 的本地复验

从 GitHub Release 重新下载 EXE 后实测：

- API 冒烟：**31/31 PASS**
- 真机 UI 逐页验收：**10/10 PASS**
  - downloads 在 8462ms 落到「暂无下载任务」空态
  - 0 未捕获异常、0 console.error、0 本机资源失败
  - 新闻图片 `dns_private` 属本机外部网络限制，不计产品失败

直接双击启动时，第一次曾报 `%TEMP%\.net` 解包目录创建失败（error code 5）；确认该目录可创建后，重新下载同一 EXE 再启动正常，进程保持存活。CI 冷启动和上述 API / UI 复验均通过，判断为当前机器临时解包目录问题，不是发布物缺失；原始错误保留在 `direct-launch-first-attempt.err.txt`。

## Gitee 镜像

本次 Release 工作流的 Gitee 镜像没有成功：

- `GITEE_TOKEN` 存在
- 两次上传各等待 900 秒，均返回 `curl (28) timed out ... 0 bytes received`
- `mirror-status.json`：`attachmentUploaded=false`、`updateJsonUpdated=false`、`manifestUrlSource=github`
- Gitee 侧确实生成了 release `1403121`（`v1.0.10`），但只有平台自动生成的源码 zip/tar.gz，没有 EXE 附件
- 默认更新源 `update.json` 仍是 v1.0.9（`gitee-update.json`）

这对测试版的实际影响：**启动器内「检查更新」不会提示 1.0.10，必须从 GitHub Release 手动下载。** Release 说明已按此改写，避免用户误以为能在应用内自动收到测试版。若后续要发正式版，需要重新处理 Gitee 附件与 `update.json`。

## 发布边界

- `v1.0.10` tag 已被本次 Pre-release 占用。若之后要发稳定版，建议使用新的版本号/tag（例如 `v1.0.11`），不要移动已公开的 `v1.0.10` tag。
- 发布平台仍只有 Windows x64。
- 本次未重新做真实微软/Authlib 登录、Minecraft 下载与启动、CurseForge/Modrinth 安装、皮肤上传、更新替换、存档恢复等外部链路。
- 本次没有推送其他 tag、没有创建其他 Release；Gitee 侧没有补传。

## 证据

本目录共 41 个文件，约 4.24 MB：

- `push.log`：`main` + `v1.0.10` tag 的原子推送结果
- `run.json` / `run-final.json` / `run-status.json` / `run-watch.log`：Release 工作流创建与完成状态
- `verify.log`：C# 1550、前端 544、闭包等 verify 日志
- `release.log`：CurseForge、PDB 清理、单文件冷启动、Gitee 超时等 release 日志
- `release-final.json` / `release-before.json` / `release-after.json`：Release 元数据
- `release-body.md`：最终 GitHub Release 正文（含测试版手动下载说明）
- `manifest-check.json`：manifest 与 EXE 的版本/大小/SHA256 核对
- `api-smoke.log` / `api-smoke.json`：已上传 EXE 的 31/31 冒烟
- `ui-live.log` / `ui-live.json` 与 `ui-live/`：已上传 EXE 的 10/10 真机验收与截图
- `mirror-status.json`：Gitee 镜像失败的结构化结果
- `release-consistency-post.log`：tag `v1.0.10` 与 csproj / release-notes 一致性复跑
- `gitee-release.json` / `gitee-update.json`：Gitee 发布页（只有源码包）与默认更新源仍为 1.0.9 的公开查询结果
- `direct-launch-first-attempt.err.txt` / `direct-launch-note.txt`：直接启动首次失败与重试说明
- `artifacts/`：CI 的 `mirror-status` 与 `standalone-cold-start` 证据
- `assets/manifest.json`：从 Release 下载的清单（EXE 校验后已删除本地副本）

本目录仍是主工作区的未跟踪文件，没有提交到 git。
