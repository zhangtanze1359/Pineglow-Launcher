# Cindy issue 描述：Pi 自定义供应商型号的上下文窗口校验（中 / EN）

同一问题分语言、分详简共四份，可按需取用：

| 版本 | 篇幅 | 用途 |
|---|---|---|
| 中文 · 完整版 | 含环境、复现、日志、根因、缓解方式、修复建议、影响面 | 提交给团队或写进 issue |
| 中文 · 精简版 | 只留描述、复现、期望结果 | 精简 issue 模板 |
| English · Full | 完整版英文对照 | upstream report |
| English · Short | 精简英文版 | 简短 issue 正文 |

完整版里引用的日志片段已单独摘出，见同目录 **`log.txt`**（原始时间戳、两次尝试、字段注释）；提交 issue 时可直接作为附件或正文附注。

---

# 中文 · 完整版

## [Pi] 自定义供应商型号没有上下文窗口时，切换模型被 target-window-unverified 拦截，型号列表却显示占位 500,000

### 环境

- Cindy 桌面版，构建 `2026-12-08T12:01:48+08:00`，source commit `33c41951cc7a45bf35e0c2862d88181fd75046d9`，Pi 引擎 1.8.0
- Windows（<host>），本机执行，操作来自同账号手机（device-link owner 发起的模型选择）
- 引擎：`pi`
- 供应商：自定义 API 连接「Open Design」（`https://amr-link.open-design.ai/v1`，OpenAI 兼容，`modelsUrl` = `/v1/models`）

### 复现步骤

1. 添加一个 OpenAI 兼容的自定义供应商，其 `/v1/models` 只返回型号 id（没有 `context_length` / `context_window` 字段）。
2. 在一个已有较长历史的 Pi 任务里（本机复现时该会话上下文约 152,173 tokens，当前模型是窗口已验证的 1,048,576 模型），把模型切换到该供应商下的任意型号（如 `hy4-flash`）。
3. 发送消息。

### 实际结果

- 发送被前置校验拒绝，任务气泡显示「**回复未完成**」，消息回到队列。
- 运行中的模型没有改变（校验在切换前失败）。
- 主进程日志：

```
[WARN] [maker-ipc] set-model: model window gate refused the runtime selection {
  sessionId: '516dd608-…',  category: 'target-window-unverified',
  detail: 'target model open-design/hy4-flash has no verified context window',
  model: 'hy4-flash', targetRouteProviderId: 'open-design',
  contextTokens: 152173, verifiedCurrentWindow: 1048576,
  targetContextWindow: undefined, piPreviewAction: 'hot' }
[WARN] [maker-ipc] agent-switch: pending apply failed; intent retained for next send
[ERR ] [PRECONDITION_FAILED] Pi final context window could not be verified
        (target-window-unverified: target model open-design/hy4-flash has no verified context window);
        runtime selection was not changed.
```

- 但型号选择器/型号列表里，该型号显示的上下文窗口是 **500,000**，看不出「未验证」：
  `list_model_providers` → `{"id":"hy4-flash","contextWindow":500000,"visible":true}`，
  `get_model_configuration` → `context: {limit: null, isCustomized: false}`。

### 期望结果

二选一即可，但至少要给出可执行的指引：

1. 型号列表/选择器对窗口未验证的型号明确标注（例如「约 500k，未验证」），不要把占位值当作真实窗口展示；
2. 拒绝时返回可操作的提示与入口（为该型号设置上下文窗口 / 切换到已验证型号），而不是通用「回复未完成」。

### 根因（据源码定位）

1. 自定义供应商型号的窗口来自供应商自报或内置预设。该供应商是 `models: []` 的预设（无内置型号清单），只能从 `/v1/models` 发现，而该接口不返回窗口 → 数据库里 62 个型号的 `discoveredMetadata` 均无 `contextWindow`。
2. 展示路径给缺失窗口的自定义供应商型号填占位默认值 `DEFAULT_CUSTOM_CONTEXT_WINDOW = 5e5`（`app.asar`），于是列表显示 500,000；该值不是声明值，也没有 `contextWindowVerified: true`。
3. 切换前的窗口校验 `resolveModelSwitchWindows` / `lookupVerifiedContextWindow` 使用
   `resolveConfiguredContextWindow(catalog, agent, provider, model, budget, "required")`
   （手机端 owner 选择模型时会走 `required` 分支，见 `deviceLinkModelSelectionOrigin === "owner"`）。
   其中默认窗口取自
   `resolveModelDefaultContextWindow(catalog, agent, providerId, modelId)`
   —— 它只读 catalog 型号条目的 `contextWindow`，**不读展示用的 5e5 占位值**，因此返回 `null`，于是 `verifiedTargetWindow = undefined`，判定 `target-window-unverified` 并中止发送。
4. 结论：同一型号在「展示」和「校验」两条路径上使用了不同来源，校验必然失败；用户看不到差异在哪。护栏本身是对的（不该把 15 万 token 的历史塞进一个窗口未知的模型），问题在于不可预判 + 不可自助解除。

### 目前唯一的用户侧缓解方式（未在 UI 中提示）

为具体型号设置上下文窗口上限（设置 → 供应商 → 型号高级配置 → 上下文窗口；等价调用
`set_model_configuration`，`change: {setting: "contextLimit"}`）。写入后
`resolveConfiguredContextWindow` 的 `required` 分支能拿到
`readModelContextLimit(...)`，校验即通过。实测：为 `open-design / pi / hy4-flash` 写入
`contextLimit: 960000` 后，`get_model_configuration` 返回 `limit: 960000, isCustomized: true`，
列表返回 `contextWindow: 500000, contextLimitOverride: 960000`。
但这个入口：① 需要先知道「未验证」这件事；② 逐型号、逐引擎各设一次（本例供应商有 62 个型号）。

### 修复建议

1. **数据源一致**：展示与校验使用同一份窗口来源；`5e5` 占位值必须带上「未验证」语义，不能在校验路径上被当作真实值，也不应在选择器里显示成确定的 500k。
2. **解析供应商自报字段**：OpenAI 兼容 `/v1/models` 常见 `context_length` / `context_window` / `max_model_len`（vLLM/LiteLLM/OneAPI 类网关）→ 有值即标记 `contextWindowVerified: true`。
3. **供应商级默认窗口**：允许在添加/编辑自定义供应商时声明一个默认窗口（一次覆盖该供应商所有未声明型号），避免 62 次逐型号填写；也允许批量编辑。
4. **拒绝时给可操作出口**：错误码因 `target-window-unverified` 时应返回深链（预填 providerId/agent/modelId 的设置入口）+ 一句结论（例如「该型号未声明上下文窗口，请设置或换回已验证型号」）；同类错误不要只映射成「回复未完成」。
5. **保留校验**：以上建议都不应削弱护栏本身；另请注意 `agent-switch: pending apply failed; intent retained for next send` —— 失败后切换意图仍被保留，用户「重试」会连续撞同一个错，建议在失败时把意图显式回滚或在 UI 上标出待应用的选择。

### 影响面

所有「自定义/第三方中转供应商 + 内置预设无型号清单」的组合，只要会话已有一定上下文，就无法把模型切到该供应商下的**任何**未声明窗口的型号；撤销/换回原模型才能继续。这类中转供应商在第三方 API 聚合场景中很常见。

---

# 中文 · 精简版

## [Pi] 自定义供应商型号列表显示 500,000 上下文窗口，实际切换却被 target-window-unverified 拦截

**问题描述。** 添加一个 OpenAI 兼容的自定义供应商后（其 `/v1/models` 只返回型号 id，不带 `context_length`），Cindy 把该供应商下每个型号都显示成 500,000 上下文窗口。在一个已有历史的 Pi 任务里（本例上下文约 15.2 万 token，当前模型窗口已验证为 1,048,576）选择其中任一型号并发送消息，发送即被中止：气泡只显示「回复未完成」，消息回到队列，运行中的模型没有改变。日志记录

`set-model: model window gate refused the runtime selection … category: 'target-window-unverified', targetContextWindow: undefined`

即列表显示的 500,000 是占位值（`DEFAULT_CUSTOM_CONTEXT_WINDOW = 5e5`），切换校验并不认可它。护栏本身合理，但结果无法从界面预判，也没有自助出口——只能切回原模型，或逐型号手动设置上下文窗口。

**复现步骤。**
1. 添加一个 `/v1/models` 不带窗口信息的 OpenAI 兼容供应商。
2. 在一个已有一定上下文的 Pi 任务里，选择该供应商下任意型号（如 `hy4-flash`）。
3. 发送消息。

**期望结果。** 要么在选择器里把该型号标注为「窗口未验证」，要么拒绝时给出可操作提示（「为该型号设置上下文窗口」或「切回已验证型号」）。

**环境。** Cindy 桌面版，构建 2026-12-08（commit `33c4195`），Pi 引擎 1.8.0，Windows，本机执行；模型选择来自同账号手机（device-link，owner 发起）。

---

# English · Full

## [Pi] Switching a session to a custom-provider model fails with `target-window-unverified`, while the model list shows a placeholder context window of 500,000

### Environment

- Cindy desktop, build `2026-12-08T12:01:48+08:00`, source commit `33c41951cc7a45bf35e0c2862d88181fd75046d9`, Pi engine 1.8.0
- Windows (host `<host>`), local execution; the model selection was made from a mobile client on the same account (device-link, `owner` origin)
- Engine: `pi`
- Provider: custom API connection "Open Design" (`https://amr-link.open-design.ai/v1`, OpenAI-compatible, `modelsUrl = /v1/models`)

### Steps to reproduce

1. Add an OpenAI-compatible custom provider whose `/v1/models` returns only model ids (no `context_length` / `context_window` / `max_model_len`).
2. In an existing Pi task with non-trivial history (in this report: ~152,173 tokens, current model has a verified 1,048,576 window), select any model from that provider (e.g. `hy4-flash`).
3. Send a message.

### Actual behavior

- The send is rejected by a pre-flight check; the chat bubble shows a generic "reply incomplete" / `回复未完成`, and the message is put back into the queue. The runtime model is never changed.
- Main-process log:

```
[WARN] [maker-ipc] set-model: model window gate refused the runtime selection {
  sessionId: '516dd608-…',  category: 'target-window-unverified',
  detail: 'target model open-design/hy4-flash has no verified context window',
  model: 'hy4-flash', targetRouteProviderId: 'open-design',
  contextTokens: 152173, verifiedCurrentWindow: 1048576,
  targetContextWindow: undefined, piPreviewAction: 'hot' }
[WARN] [maker-ipc] agent-switch: pending apply failed; intent retained for next send
[ERR ] [PRECONDITION_FAILED] Pi final context window could not be verified
        (target-window-unverified: target model open-design/hy4-flash has no verified context window);
        runtime selection was not changed.
```

- Meanwhile the model picker / model list reports a concrete window for that model, so the failure is not predictable from the UI:
  - `list_model_providers` → `{"id":"hy4-flash","contextWindow":500000,"visible":true}`
  - `get_model_configuration` → `context: { limit: null, isCustomized: false }`

### Expected behavior

At minimum, one of these:

1. Models whose context window is not verified are labelled as such in the picker/model list (e.g. "~500k, unverified") instead of presenting the placeholder as a real window.
2. The rejection returns an actionable hint plus an entry point ("set a context window for this model" / "switch back to a verified model") rather than a generic "reply incomplete".

### Root cause (from source inspection)

1. This provider's built-in preset declares `models: []`, so its model list comes only from `/v1/models`, which carries no window information. All 62 discovered models therefore have `discoveredMetadata` without `contextWindow`.
2. The display path fills the gap with the placeholder `DEFAULT_CUSTOM_CONTEXT_WINDOW = 5e5` (`app.asar`), which is why the UI shows 500,000. That value is not a declared window and has no `contextWindowVerified: true`.
3. The pre-switch check (`resolveModelSwitchWindows` → `lookupVerifiedContextWindow`) resolves the target via
   `resolveConfiguredContextWindow(catalog, agent, providerId, modelId, budget, "required")`
   — the `required` branch is used when the model selection originates from the phone (`deviceLinkModelSelectionOrigin === "owner"`). Its default window comes from
   `resolveModelDefaultContextWindow(...)`, which reads only `contextWindow` of the catalog entry and **does not** read the display placeholder → returns `null` → `verifiedTargetWindow = undefined` → `target-window-unverified` → the send is aborted.
4. Conclusion: the display path and the verification path use two different sources, so the check can never pass for these models; the user has no way to see or predict that. The guard itself is correct (a 152k-token history must not be pushed into a model with an unknown window); the problems are unpredictability and the absence of a self-service escape hatch.

### Workaround users have today (not surfaced anywhere in the UI)

Setting a context-window limit for the specific model (Settings → Providers → model advanced settings → context window; equivalently `set_model_configuration` with `change: { setting: "contextLimit" }`) makes the `required` branch pick up `readModelContextLimit(...)` and the check passes.

Verified in this report: writing `contextLimit: 960000` for `open-design / pi / hy4-flash` yields `limit: 960000, isCustomized: true`, and the model list then returns `contextWindow: 500000, contextLimitOverride: 960000`.

Problems with this workaround:
- users must first learn that the window is "unverified";
- it must be done once per model **and per engine** — 62 models for this single provider.

### Proposed fixes

1. **One source of truth**: the model list and the switch check should read the same window data. The `5e5` placeholder must carry an "unverified" semantic and must not be treated as a real value on the verification path (nor displayed as a definite 500k).
2. **Parse provider-reported fields**: OpenAI-compatible `/v1/models` endpoints very often expose `context_length`, `context_window` or `max_model_len` (vLLM / LiteLLM / OneAPI-style gateways). When present, set `contextWindowVerified: true`.
3. **Provider-level default window**: allow declaring a default window when adding/editing a custom provider, applied to all models of that provider that do not declare one; also allow batch editing in the settings UI instead of one-by-one entry.
4. **Actionable rejection**: when the category is `target-window-unverified`, return a deep link to the settings entry pre-filled with providerId/agent/modelId, plus a one-line reason ("this model does not declare a context window; set one or switch back to a verified model"). Do not map this class of error to a generic "reply incomplete".
5. **Keep the guard**: none of the above should weaken the check. Also note `agent-switch: pending apply failed; intent retained for next send` — after the failure the pending selection intent is retained, so a plain retry keeps hitting the same error. Consider rolling the intent back on failure, or marking the un-applied selection in the UI.

### Blast radius

Any combination of "custom / third-party relay provider + built-in preset with no model list": once a session has accumulated context, the model can no longer be switched to **any** model of that provider whose window is not declared; the user must switch back to the previous model to continue. Such relay providers are common in third-party API aggregation setups.

---

# English · Short

## [Pi] Switching to a custom-provider model fails with `target-window-unverified` although the model list shows a 500,000 context window

**Description.** After adding an OpenAI-compatible custom provider whose `/v1/models` returns only model ids (no `context_length`), Cindy lists every model with a 500,000 token context window. Selecting one of them in an existing Pi task (here: ~152k tokens of history, current model verified at 1,048,576) and sending a message aborts the send: the bubble shows only "reply incomplete", the message returns to the queue, and the runtime model is never changed. The log records

`set-model: model window gate refused the runtime selection … category: 'target-window-unverified', targetContextWindow: undefined`

so the displayed 500,000 is a placeholder (`DEFAULT_CUSTOM_CONTEXT_WINDOW = 5e5`) that the switch check does not accept. The guard is reasonable, but the result is unpredictable from the UI and gives no way to proceed other than switching back or setting a per-model window override.

**Steps to reproduce.**
1. Add an OpenAI-compatible provider whose `/v1/models` has no window metadata.
2. In a Pi task with non-trivial history, select any model from that provider (e.g. `hy4-flash`).
3. Send a message.

**Expected.** Either mark the window as unverified in the picker, or reject with an actionable hint ("set a context window for this model / switch back to a verified model").

**Environment.** Cindy desktop build 2026-12-08 (commit `33c4195`), Pi engine 1.8.0, Windows, local execution; model selection made from a mobile client on the same account (device-link `owner` origin).
