# Gitee 发布镜像核对清单

每次发版后（或补传后）照着跑一遍，确认国内更新源没有停留在旧版本。
背景与根因见 GitHub issue #3：GitHub runner 到 Gitee 的大文件上传长期超时，run 仍显示 success。

## 1. 发版后必做

```bash
# CI 上传失败时补传（需要 GITEE_TOKEN，脚本从 GitHub Release 取 exe 并重写 update.json）
node scripts/mirror-gitee.mjs vX.Y.Z

# 只读自检，exit 0 才算过
node scripts/check-gitee-mirror.mjs
```

自检覆盖：版本 / 大小 / SHA256 / 下载地址归属（CDN 模式）/ 附件可达与字节数；加 `--full` 会下载全文复算 SHA256。任一项 ✘ 时脚本会直接打印对应的处置命令。

## 2. 手动核对（自检脚本不可用时）

```bash
# Gitee 页面：必须用 GET，HEAD 会返回 405（见第 4 节）
curl -sL -o /dev/null -w '%{http_code}\n' \
  https://gitee.com/ztz1359/pineglow-launcher/releases/tag/vX.Y.Z

# exe 只取 1 字节：206 是正常的部分内容响应
curl -sL -r 0-0 -o /dev/null -w '%{http_code}\n' \
  https://gitee.com/ztz1359/pineglow-launcher/releases/download/vX.Y.Z/Pineglow-Launcher-win-x64-single-file.exe

# 固定更新清单
curl -sL https://gitee.com/ztz1359/pineglow-launcher/raw/master/update.json
```

## 3. 判据

- 每个 Gitee release 有三个附件：exe + zip + tar.gz
- Gitee 上 exe 的字节数 = GitHub 同版本资产（v1.0.10 = 53,577,187；v1.0.11 = 53,581,283）
- `update.json` 的 `version` 等于最新 tag，`size` / `sha256` 等于 GitHub 资产
- `url` 指向 Gitee 直链，`fallbackUrl` 指向 GitHub 同版本

## 4. 常见误判

- Gitee release 页面对 **HEAD 返回 405**，不等于死链，换 GET 再判
- exe 链接用 Range 请求返回 **206**，不是异常
- `update.json` 返回 **200 也可能停在旧版本**，必须看 `version` 字段
- **run 显示 success 不等于镜像成功**：镜像步骤是 optional，失败只有一行 `::error::`

## 5. 失败处置

1. 本机执行 `mirror-gitee.mjs vX.Y.Z` 补传，再跑 `check-gitee-mirror.mjs`
2. 补传成功后在发版记录里写一条，注明 CI 镜像失败原因
3. 连续失败时回到 issue #3，不要通过放宽 workflow 超时或加 `continue-on-error` 绕过

## 6. CDN 方案（OPEN-10 预研，2026-12-09）

目标：exe 走对象存储 / CDN，Gitee 仓库根只保留轻量 `update.json`，绕开 runner → Gitee 的大文件跨国上传。

**选型结论（2026-12-09）：腾讯云 COS，中国大陆地域（广州 / 上海优先），先用默认域名**

- 2024-01-01 后新建的 COS 桶只支持 virtual-hosted style，不支持 path-style；脚本用 `CDN_S3_ADDRESSING=virtual`。
- 默认域名对任意类型文件不预览、直接下载；exe 可正常分发，只有 apk/ipa 被禁止。更新链下载 exe 不受影响。
- 默认域名由腾讯云提供，不要求自有域名 / 备案；后续要自定义域名或 CDN 时再备案。
- 国内用户直连大陆节点，速度优于 R2 / AWS S3；按 55 MB/版本、100 次下载估算，外网下行约 5.5 GB，按 0.5–0.6 元/GB 约 2.75–3.3 元，存储每月不到 1 分钱。
- 不用阿里云 OSS 大陆桶做首发：2025-03-20 起新用户默认公网域名不能调用大陆桶数据 API，必须绑定已备案 CNAME；适配与备案成本都更高。
- R2 / AWS S3 保留为海外或应急源，不作国内主源。

**环境变量（腾讯云 COS）**

```bash
CDN_S3_ENDPOINT=https://pineglow-launcher-1555369029.cos.ap-guangzhou.myqcloud.com
CDN_S3_REGION=ap-guangzhou
CDN_S3_BUCKET=pineglow-launcher-1555369029
CDN_S3_ADDRESSING=virtual
CDN_S3_ACCESS_KEY=<SecretId>
CDN_S3_SECRET_KEY=<SecretKey>
CDN_PUBLIC_BASE=https://pineglow-launcher-1555369029.cos.ap-guangzhou.myqcloud.com
```

**建桶结果（2026-12-09，控制台创建）**

- 桶名：`pineglow-launcher-1555369029`（APPID `1555369029`）。
- 地域：`ap-guangzhou`（公有云园区-中国-广州）。
- 默认域名：`https://pineglow-launcher-1555369029.cos.ap-guangzhou.myqcloud.com`。
- 建桶选项：访问权限「公有读私有写」；数据冗余「单 AZ」；版本控制关闭；服务端加密「不加密」；默认告警开启（1 分钟内网外下行 > 5000 MB 告警）。
- 匿名验证（2026-12-09）：
  - `GET /`（列举）→ **403 AccessDenied**，禁止匿名列举生效。
  - `GET /__cindy_probe_does_not_exist__.txt` → **404 NoSuchKey**；若桶不存在会返回 `NoSuchBucket`，因此该结果同时证明桶存在且匿名可读对象（公有读生效）。
- 桶策略显式 Deny：控制台预设已实测禁止匿名列举，暂未单独加，后续若调整权限需复查。
- 真实上传与 SHA-256 复核：2026-12-10 已完成（`healthcheck/ping.txt` + `sigv4-probe.txt` 签名 PUT 200、匿名 GET 200、SHA-256 一致）；复核后已用签名 DELETE 清理，复测匿名 GET 404。
- GitHub Secrets 与 workflow 接入（2026-12-10 完成，同日实发验收通过）：7 项 CDN Secrets 已配齐；`release.yml` 新增「Upload exe to CDN」步骤（exe 上传 COS，key 按版本分目录 `releases/v<version>/Pineglow-Launcher-win-x64-single-file.exe`，上传后用 `--verify etag` 校验），并把 manifest.url 改写为 CDN 直链、fallbackUrl 保留 GitHub；Gitee 镜像步骤改为只写轻量 update.json、不再上传 53MB exe。CDN 步骤已去掉 `continue-on-error`，缺 Secrets / 上传失败 / 校验失败改为 `exit 1`（fail-closed）；该收紧从 v1.0.16（tag `e6e80ac`，run `48375501212`）起实发生效。验收结果见 `docs/open-items.md` 的 OPEN-10 / OPEN-12 销项记录。
- 凭证配置的可勾选清单见 `docs/open-items.md` §凭证配置步骤。

**6.1 传输层实测与口径（2026-12-10）**

- **不要在 CI 里用 `fetch` 传大文件**：Node 的 `fetch`（undici）默认 `headersTimeout = 300s`（发出请求 → 收到响应头）。GitHub runner（westus）→ 广州 COS 实测上行 **58–60 KB/s**，51.1 MB 需要 **~870 秒**，300 秒必被中止并抛 `TypeError: fetch failed`，看起来像「上传失败」，其实只传到一半。`publish-cdn.mjs` 已改为 `node:https` 流式 PUT，只在 `--idle-timeout`（默认 120 秒）内**完全无进展**时才中止，每 10 MB 打印一次 KB/s。
  - 同一带宽也能解释旧问题：53 MB 需要 ~890 秒，正好卡在 Gitee 那步的 900 秒超时线上。
- **CI 校验用 `--verify etag`**：COS 单段 PUT 的 `ETag` 就是对象 MD5（`healthcheck/ping.txt`、`healthcheck/selftest.txt` 均实测一致）。比 Content-Length + ETag 等价于全文校验，且**不用把 51 MB 再从广州下载回 runner**（那又是十几分钟）；国内链路上复核仍用 `--full` 做全文 SHA-256。
- **自检加 token**：`check-gitee-mirror.mjs` 支持 `GITHUB_TOKEN` / `GH_TOKEN`（只加在 `api.github.com` 请求上）。匿名是 60 次/小时，连续复验很容易 403（`X-RateLimit-Remaining: 0`），别误判成数据不一致。
- **验收命令（按版本目录）**：`node scripts/check-gitee-mirror.mjs --cdn-base https://pineglow-launcher-1555369029.cos.ap-guangzhou.myqcloud.com/releases/v1.0.15 --full`；通用写法 `--cdn-base <root>/releases/<tag>`，脚本会在后面拼 `Pineglow-Launcher-win-x64-single-file.exe`，不要只传桶根。
- **版本目录的边界与状态**：同一版本目录只对应一个 tag，正常发版不再互相覆盖；`release.yml` 的 key 已改 `releases/<tag>/`，CDN 步骤已 fail-closed。v1.0.15（run `48372432669`，tag `6632e91`，fail-open）与 v1.0.16（run `48375501212`，tag `e6e80ac`，fail-closed）连续两次按版本目录实发成功：两版对象各异且互不覆盖（v1.0.16 上传后 `releases/v1.0.15/` 的 ETag `74eecd8d…` 未变），各自 manifest / Gitee `update.json` 三方一致，`--full` exit 0；缺 Secrets 分支由本地按步骤原文模拟得到 `exit 1` 与 `cdn-status.json`。v1.0.17（run `48379727726`，tag `642159c`，从 main 切出并含存档恢复修复）为连续第三个版本目录发版：上传 8.1 秒、`ETag=MD5 一致 61decb23…`，`--full` exit 0，`releases/v1.0.15/16/17` 与 `v1.0.13/14` 六个对象并存互不覆盖；**该版随后已回退撤下**（提交 `18b56e3` 版本号回到 1.0.16，Release 与 tag 删除，说明并入 v1.0.16；仅桶内对象保留）。OPEN-12 已于 2026-12-10 销项，证据见 `docs/evidence/2026-12-10-open12-v1016/README.md` 与 `docs/evidence/2026-12-10-backfill-cdn/README.md`。
- **桶根的历史对象**：桶根 `Pineglow-Launcher-win-x64-single-file.exe` 仍是 v1.0.14（ETag `dd699b7a…`），仅作历史遗留保留。v1.0.13 / v1.0.14 的 exe 已于 2026-12-10 回补到 `releases/v1.0.13/`（ETag `9184c478…`）与 `releases/v1.0.14/`（ETag `dd699b7a…`），回补工作流 run `48378941539` success；两个 Release 的 `manifest.json` 已改指各自版本目录，sha256 / size 未变。
- **更早版本的回补（2026-12-10）**：`v1.0.12` / `v1.0.3` / `v1.0.0` 三版（GitHub Release 确有 exe 资产）经 `backfill-cdn.yml` run `48385635215` success 补传到 `releases/v1.0.12/`（ETag `7f3b0c74…`，53,597,667）、`releases/v1.0.3/`（`d7e3cec0…`，51,676,641）、`releases/v1.0.0/`（`f1b45c86…`，43,989,943）；三个 Release 的 `manifest.json` 已改指各自版本目录，重新下载对象全文 SHA-256 与清单一致（`selfcheck-old-manifests.txt`）。`v1.0.4` ～ `v1.0.11` 的 Release 从未挂 exe 资产（exe URL 实测 404，Gitee 只有源码包），无原始二进制可补，清单仍指失效的 GitHub 直链。
- **update.json 与镜像的竞态（2026-12-10 已修）**：`mirror-gitee.yml` 推送前备份、推送后恢复 update.json；并发发版时，先备份（旧版）、release 写新清单、再恢复（旧版）会把默认更新源打回上一版（本次见 Gitee 提交 `0d940d8 mirror: restore update.json`）。`scripts/mirror-gitee-manifest.ps1` 的 restore 已改为「文件仍存在就跳过恢复，只有被推送删掉才 POST 重建」。补写清单用 `.github/workflows/sync-update-json.yml`（`workflow_dispatch`，输入 tag）：run `48382539811` 已把 1.0.17 写回并读回核对。

**建桶参数（备查，重建时用）**

- 地域：`ap-guangzhou`（备选 `ap-shanghai`）。
- 桶名：`pineglow-launcher-<APPID>`，COS 要求 `<name>-<appid>`，全小写。**必须从控制台「存储桶列表」复制完整桶名；不要把文档示例 `1250000000` 当成真实 APPID。**
- 访问权限：公有读私有写；匿名可 `GetObject`，但禁止匿名 `GetBucket` / `GetBucketObjectVersions`。
- 桶策略（如控制台预设未禁止列举时补加）：`Deny`、`Principal: qcs::cam::anyone:anyone`、`Action: name/cos:GetBucket + name/cos:GetBucketObjectVersions`、`Resource: qcs::cos:ap-guangzhou:uid/<APPID>:<bucket>/*`。
- 默认域名：`https://<bucket>.cos.ap-guangzhou.myqcloud.com`。
- 验证：上传 `healthcheck/ping.txt` → 匿名 GET 200；匿名 `?list-type=2` 返回 403；删除测试对象。

**上传与校验（本地先跑通，发版轮次再进 workflow）**

```bash
# 需要上面的 S3 兼容凭证
node scripts/publish-cdn.mjs --file <exe> --key releases/vX.Y.Z/Pineglow-Launcher-win-x64-single-file.exe

# 只验证已有地址（不上传）
node scripts/publish-cdn.mjs --verify-only --url <公共读 URL> --expect-sha256 <hex>
```

脚本上传后会匿名下载全文并比对大小与 SHA-256；`--dry-run` 只打印签名后的 URL。

**清单与自检口径**

- `update.json` 的 `url` 指向 CDN，`fallbackUrl` 保持 GitHub Release；`update.json` 仍写 Gitee 仓库根。
- 自检加 CDN 前缀：`node scripts/check-gitee-mirror.mjs --cdn-base https://cdn.example.com [--full]`
  会额外校验「清单 url 以 CDN 开头」「CDN 附件可达」「字节数一致」，`--full` 再复算全文 SHA256。

**边界**

- 非发版轮次不改 `.github/workflows/*`；2026-12-10 用户明确授权本轮为 CI 接入轮次，已改 `release.yml` 并配套 Secrets，仅动这一个 workflow（build.yml / mirror-gitee.yml 未动）。
- `publish-cdn.mjs` 已支持 `path`（AWS S3 / R2 / MinIO，默认）与 `virtual`（COS）两种寻址；阿里云 OSS 还需要 `x-oss-s3-compat` 与 `x-oss-content-sha256`，本轮未接。
- provider 选定不等于 OPEN-10 销项；还要建 bucket、配凭证、真实上传、国内测速、CI 接入，一次真实发版后才销项。

