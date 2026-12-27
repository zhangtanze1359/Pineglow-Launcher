# 更新清单签名 Runbook（2026-12-27）

> 目标：让线上 `update.json` / `manifest.json` 带 **ES256 独立签名**，客户端 R10 才会接受；
> 当前三条源全部报 `UPD-SIG-001`（缺签名），真实用户拿不到任何更新。
> 本文只写**条件与步骤**；私钥不落仓库，`release.yml` 的改动需要 L4/编排方授权后再落。

## 一、为什么现在不通过

`release.yml` 生成 `dist/manifest.json` 时只写：

```
version / url / fallbackUrl / size / sha256 / notes / publishedAt / releaseNotesUrl / mandatory / sourceCommit / sourceTag
```

**没有** `signatureAlgorithm` / `keyId` / `signature`。客户端 `UpdateSignatureVerifier.Verify` 的第一条就是
「缺签名 → UPD-SIG-001」，于是 Gitee `update.json`、GitHub `manifest.json`、CDN 对象全部被拒。
这不是网络问题，也不是客户端 bug：签名链只缺「发布侧签名」这一环。

## 二、现状（2026-12-27 已做的轮换）

旧公钥 `pg-update-2026a` 的私钥不在手上，所以**不再等它**，直接轮换：

| 项 | 状态 |
|---|---|
| 新公钥 `pg-update-2027a` | **已写进信任库**（`UpdateSignatureVerifier.ProductionKey2027A`），旧 Key 保留过渡、未吊销 |
| 新私钥 | 生成于仓库外 `D:\Projects\_secrets\pineglow-update-2027a.private.pem`（**由你/发布方保管，不入库**） |
| CI secret `PINEGLOW_UPDATE_SIGNING_KEY_PEM` | **待配置**（把上面 PEM 全文贴进仓库 Secrets） |
| `release.yml` 签名步骤 | **已加**（`Sign update manifest (ES256)`，失败即阻断；见 §五） |
| 本机验收 | `verify-update-production-trust-live` **13/13 PASS**（真钥、内置信任、下载→替换→重启 1.6.7） |

**已知限制（必须说清）**：≤1.6.6 的旧客户端只信任 `pg-update-2026a`，会拒绝新钥签的清单
（`UPD-SIG-003`）——这是 fail-closed 的正确行为。它们需要**手动升级一次**到带新公钥的版本；
之后自动更新才接得上。等新版本覆盖率足够，再把旧 Key 标 `Revoked=true`。

## 二·补、仍缺的外部条件（缺一不可）

| # | 条件 | 说明 | 谁提供 |
|---|---|---|---|
| A | ~~生产私钥~~ **已轮换生成**（`pg-update-2027a`） | 私钥在仓库外，等你保管/搬入密码库 | 你 |
| B | **CI secret**：`PINEGLOW_UPDATE_SIGNING_KEY_PEM` | 把 `D:\Projects\_secrets\pineglow-update-2027a.private.pem` 全文贴进仓库 Secrets；不进仓库、不打印 | 你（仓库 Settings → Secrets） |
| C | ~~允许改 `release.yml`~~ **已加签名步骤** | 失败即 `exit 1` 阻断发布，未放宽任何通过条件 | 已完成 |
| D | （已有）`GITEE_TOKEN` | `update.json` 只是 manifest 的拷贝，签名随 manifest 走，无需额外配置 | 已有 |

不想复用旧私钥时，走**轮换**（同样需要 A/B/C）：新 keypair → 新 KeyId（例 `pg-update-2027a`）→
把新公钥写进 `UpdateSignatureVerifier.DefaultTrustedKeys` → 发一版新客户端。
注意：**旧版本客户端只信任旧 KeyId**，轮换当版只能保证「新版本以后能更新」。

## 三、本地/CI 已经有了的工具

| 工具 | 作用 |
|---|---|
| `scripts/sign-update-manifest.mjs` | 按客户端**同一规范化载荷**签名，写回 `signature/keyId/signatureAlgorithm`；签完自验一次 |
| `scripts/verify-update-manifest-signature.mjs` | 用**内置公钥**验线上清单，输出与客户端一致的 `UPD-SIG-001/002/003/005/006` |
| `dev/PineglowLauncher.Tests/UpdateManifestCanonicalPayloadGoldenTests.cs` + `scripts/tests/update-signing-tool.test.cjs` | 同一份 GOLDEN 载荷钉在 C# 与 Node 两侧，任何一边改字段顺序/长度前缀都会先红 |

已实测：签名工具产出的清单被**真实启动器接受**（`verify-update-apply-live` 20/20，闭环里已改为调用该工具签名）。

## 四、生成密钥（只做一次，私钥离线保管）

```powershell
# 1) 生成 P-256 私钥（PKCS#8 PEM）与公钥（SPKI Base64）
$ec = [System.Security.Cryptography.ECDsa]::Create([System.Security.Cryptography.ECCurve+NamedCurves]::nistP256)
$pem = $ec.ExportPkcs8PrivateKeyPem()
$spki = [Convert]::ToBase64String($ec.ExportSubjectPublicKeyInfo())
$pem | Set-Content 'pg-update-signing-key.pem' -Encoding ascii    # 立刻移入密码库/离线介质
$spki                                                              # 公钥，写进代码用
```

写回代码（**只放公钥**）：

```csharp
// dev/PineglowLauncher/Pineglow.Launcher.Services/UpdateSignatureVerifier.cs
private const string ProductionKey2026A = "<上一步输出的 SPKI Base64>";
// 轮换时改成新 const + 新 KeyId，并把旧 Key 标 Revoked=true 保留一个版本
```

同时更新 `scripts/verify-update-manifest-signature.mjs` 的 `DEFAULT_PUBKEY_SPKI`（C# 测试会钉住两者一致）。

## 五、CI 步骤（YAML 片段，请 L4 审后粘进 `release.yml`）

位置：**生成 `dist/manifest.json` 之后、写 Gitee `update.json` 之前**（两边都必须是签名后的清单）。

```yaml
      - name: Sign update manifest (ES256)
        shell: pwsh
        env:
          PINEGLOW_UPDATE_SIGNING_KEY_PEM: ${{ secrets.PINEGLOW_UPDATE_SIGNING_KEY_PEM }}
        run: |
          if (-not $env:PINEGLOW_UPDATE_SIGNING_KEY_PEM) {
            Write-Host "::error::缺少 secrets.PINEGLOW_UPDATE_SIGNING_KEY_PEM，拒绝发布无签名清单"
            exit 1
          }
          node scripts/sign-update-manifest.mjs --manifest dist/manifest.json --key-id pg-update-2026a --in-place
          if ($LASTEXITCODE -ne 0) { Write-Host "::error::清单签名失败"; exit 1 }
          node scripts/verify-update-manifest-signature.mjs --manifest dist/manifest.json --key-id pg-update-2026a
          if ($LASTEXITCODE -ne 0) { Write-Host "::error::签名自验失败"; exit 1 }
```

要点：
- 失败即阻断（`exit 1`），**不**发布无签名清单；
- 不打印私钥、不落盘私钥（脚本从环境变量读）；
- 只在 `dist/manifest.json` 上签名，`update.json` 与 GitHub 附件都用同一份产物。

## 六、发布后验收（任何人可复核）

```powershell
# 线上三条源逐条验收（默认用内置公钥）
node scripts/verify-update-manifest-signature.mjs --manifest https://gitee.com/ztz1359/pineglow-launcher/raw/master/update.json
node scripts/verify-update-manifest-signature.mjs --manifest https://github.com/zhangtanze1359/Pineglow-Launcher/releases/latest/download/manifest.json
# 真机：客户端自己怎么判断
node scripts/verify-update-signature-live.cjs --app <EXE>     # 8 条 fail-closed 回归
```

期望：前两条 `PASS OK version=<新版本> keyId=pg-update-2026a sha256=…`；
真机检查更新出现 `signatureVerified=true`、`updateAvailable` 按版本判断。

## 七、边界与回滚

- 签名错 → CI 直接红，不会把坏清单发出去；
- 已发出去的清单无法撤回：发现签错要**立即重发一版**（版本号 +1），客户端会取更高版本；
- 私钥泄露 → 轮换 KeyId + 在代码里 `Revoked=true` 旧 Key，旧清单从此被拒（这本身是 fail-closed 的正确行为）；
- 本机不保存私钥：`docs/evidence/**` 里的本地闭环私钥是**临时测试密钥**，与生产无关，不入库。
