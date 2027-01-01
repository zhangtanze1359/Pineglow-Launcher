# 为什么 `v15-shell-palette-inspector.test.cjs` 没有合回 main（2027-01-02）

## 来源

归档自 `pg-t12-impl` 的未跟踪文件（原路径 `ui/tests/v15-shell-palette-inspector.test.cjs`，13,399 B）。
它在 `git rev-list --all --objects` 里另有 4 个历史 blob，说明这个文件在别的分支上存在过、之后从 main 消失。

## 实测结果：红，且是**结构性红**

把文件放进基于 `origin/main@298c205` 的干净工作树后直接跑：

```
$ node --test ui/tests/v15-shell-palette-inspector.test.cjs
Error: ENOENT: no such file or directory, open '...\ui\css\visual-overlay.css'
```

读文件那一行是 `const CSS = fs.readFileSync(path.join(ROOT, 'ui/css/visual-overlay.css'), 'utf8')`，
而 `ui/css/` 整个目录在 v2 重构后已不存在（四层 CSS 换成 `ui/v2/*.css`），`visual-overlay.css` 是 v1 的第四层。

## 它断言的东西也属于上一代外壳

- `T12-1`：必须存在 54px 的 `<header class="title-bar pg-topbar" id="titleBar">`；
- 导航顺序 `[installations, content, playtime, skins, news, downloads, settings]`；
- 断言对象还有 `ui/js/sidebar-instances.js`、`ui/js/dynamic-island.js` 这些 v1 布局件。

v2 外壳用的是 `.v2-winbar` + `data-v2-nav`，导航项与 DOM 都已不同（WinUI P2 还另加了 `data-host="winui"` 分支）。
所以这条测试不是"过时但可跑"，而是**针对已删除的一代 UI**：合进 main 会让 `Build` 三平台必红。

## 处置

- **不合并**。文件与本文留在归档里，需要时可 `git apply` / 直接拷回任意工作树。
- 若要"复活"它代表的能力（外壳调色板 inspector 的静态契约），正确做法是按 v2 重写断言（`ui/v2/*.css` + `.v2-winbar`），
  而不是把 v1 断言塞进 v2 主干。当前 v2 侧已有 `ui/tests/v2-system-theme.test.cjs` 与 `v15-acceptance-gates.test.cjs` 覆盖主题与门槛面。
- 归档里另外 236 项同理封存，不再逐条追。
