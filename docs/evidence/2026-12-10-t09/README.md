# T-09 A2 执行前备份清单

执行时间：2026-12-10 04:07（UTC+8）
用途：A2 将 `v1.0.17` tag 从 `18b56e3` 重指到 `642159c` 并触发重建前，固化可回滚的 Release / CDN / Gitee 状态。

## 原状态

- tag `v1.0.17` → `18b56e3e5bff7d2b8402ae1246a288c65326cbfe`（轻量 tag）。
- Release `v1.0.17` id `475721355`：3 个资产。
  - `Pineglow-Launcher-win-x64-single-file.exe`：53,597,667 字节，sha256 `9ae788b19ce91996f2a6552e57057ce5e940c8c284de2bff9ebaf7d1c963e89d`
  - `manifest.json`：2,286 字节，sha256 `73decfa017ec071cbcbdccc705a85498ccbe6a04b0041bce4e7961ea6c2f5896`
  - `LICENSE`：35,823 字节，sha256 `230184f60bae2feaf244f10a8bac053c8ff33a183bcc365b4d8b876d2b7f4809`
- CDN `releases/v1.0.17/Pineglow-Launcher-win-x64-single-file.exe`：HTTP 200，ETag `"61decb2398b3836b41dc06465f862300"`，53,597,667 字节。
- Gitee `update.json`：version 1.0.17、sha256 `9ae788b1…`、size 53,597,667，`sha` 见 `snapshot-before.json` 对应记录。

## 本目录文件

- `snapshot-before.json`：执行前快照（tag、Release 资产 digest、manifest/CDN/Gitee 哈希、采集时间）。
- `manifest-before.json`：Release 原 `manifest.json` 全文。
- `LICENSE-before`：Release 原 `LICENSE`。
- `gitee-update-before.json`：Gitee 原 `update.json` 全文。
- `cdn-head-before.txt`：CDN 原 HEAD 响应（200 / ETag / Content-Length）。

体积较大的旧 exe 全文（Release 资产与 CDN 各一份）保存在：
`C:/Users/Administrator/AppData/Local/doubao_cli/agent_mode/4484270918741546/workspace/t09-20261210-backup/`
（`Pineglow-Launcher-win-x64-single-file.exe`、`cdn-old.exe`；两份 sha256 均为 `9ae788b1…`，未提交入库）。

## 结果

A2 重建 run `48394074325` attempt 2 success；新产物与旧产物字节一致，Release/CDN/Gitee 内容未变化，无需回滚。执行结果与六项复验见 `docs/evidence/2026-12-10-t09-a2/`。
