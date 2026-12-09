# OPEN-10 · v1.0.14 CDN 链路独立复验记录

- 验收对象：GitHub Release `v1.0.14`（Latest），发版提交 `d180195`，复验时本地 HEAD `66ac397`（复验期间执行方又提交 `afac362`）
- 复验时间：2026-12-10 01:35–01:45（UTC+08）
- 复验者：非发版执行会话（只读网络校验，未引用执行者日志）
- 执行方证据：见 [docs/evidence/2026-12-10-open10/README.md](../2026-12-10-open10/README.md)；本文件只记录独立复跑的原始结果，不改 OPEN-10 的销项结论
- 前置：COS 桶 `pineglow-launcher-1555369029`（ap-guangzhou，公有读私有写、禁匿名列举）；Gitee `update.json` 已由发版流程改写；GitHub Release 已发布

## 1. 更新链四项 + 全文 SHA-256

```powershell
node scripts/check-gitee-mirror.mjs --tag v1.0.14 `
  --cdn-base https://pineglow-launcher-1555369029.cos.ap-guangzhou.myqcloud.com --full
```

结果：`exit=0`，逐项全绿：

```text
✔ 版本：清单=1.0.14 · GitHub=1.0.14
✔ 大小：清单=53597667 · GitHub=53597667
✔ SHA256：清单=e3324d52428377b888326eb9fe9e505d07152420f32d41b968a4d67df8416d7c · GitHub=同值
✔ 下载地址走 CDN：清单 url=https://pineglow-launcher-1555369029.cos.ap-guangzhou.myqcloud.com/Pineglow-Launcher-win-x64-single-file.exe
✔ 附件可下载：HTTP 200
✔ 附件大小：实际=53597667 · GitHub=53597667
✔ 全文 SHA256：53597667 bytes · sha256=e3324d52428377b8…
OK：更新源与 GitHub v1.0.14 一致。
```

## 2. 匿名边界（公有读私有写 + 禁止列举）

| 请求 | 期望 | 实测 |
| --- | --- | --- |
| `GET /?list-type=2` | 403 | **403**（两次，01:12 / 01:35） |
| `GET /healthcheck/ping.txt` | 200 | **200** |
| `GET /__open10_missing__.txt` | 404 | **404** |

## 3. 国内下载速度（原始输出）

```text
http=200 size=53597667 time=8.322632 speed=6439993
```

即 53.6 MB 用时 8.32 s，约 **6.44 MB/s（≈51 Mbps）**；下载文件复算 `sha256=e3324d52…`，与 GitHub 资产 digest 一致。

## 4. Gitee update.json

- 匿名读取：`HTTP 200`（`raw/master` 302 跳转后跟随）
- `version=1.0.14`、`size=53597667`、`sha256=e3324d52…`、`url` 为 CDN 直链、`fallbackUrl` 为 v1.0.14 的 GitHub 直链

## 5. 版本与路由一致性

```text
node scripts/check-release-consistency.cjs  → exit 0（csproj=1.0.14 · 说明=v1.0.14.md · tag=v1.0.14）
node scripts/gen-api-inventory.cjs --check  → api-inventory OK: 101 routes
```

## 6. 发版过程

- `v1.0.14` Release run `48359025027`（push tag）：completed / success，`2026-12-09T17:13:49Z`
- 同期 `v1.0.13` Release run `48358442248`：verify 4m12s + release 18m27s，completed / success；CDN 上传未出现 900 秒级超时

## 7. 遗留与风险

1. **CDN 只保留桶根单一对象**：`Pineglow-Launcher-win-x64-single-file.exe` 每次发版被覆盖。历史版本（如 v1.0.13）Release 里的 `manifest.json` 仍把 `url` 指向该 CDN 地址，但当时记录的 `sha256=60a4e094…` 已与当前对象（`e3324d52…`）不一致；从旧版本 Release 取清单的客户端会在哈希校验处失败。需决定：改为按版本分 key（`releases/<tag>/…`），或历史版本清单保持 GitHub 直链、只有最新版走 CDN。
2. `healthcheck/ping.txt` 仍未删除：运行期密钥只有 `PutObject` / `GetObject`，需控制台或建桶期密钥删除。
3. 建桶期临时密钥是否已回收：本机无法核实，需 CAM 控制台确认。
4. 本次验收为只读网络校验，未在 `D:/Projects/_worktrees/` 隔离工作树重跑构建类门槛；如需按「第 6 步验收勾选清单」逐项签字，仍应由另一个工作树复核构建数字。
