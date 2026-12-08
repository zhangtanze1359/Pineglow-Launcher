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

自检四项：版本 / 大小 / SHA256 / exe 可下载。任一项 ✘ 时脚本会直接打印对应的补传命令。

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
