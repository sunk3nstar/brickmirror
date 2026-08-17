# LitMan — Dock 布局与笔记强化规格

> 生成时间：2026-08-16。对应「左栏可折叠 + 笔记强化」两个需求的最终规格，已通过 grill 确认。
> 状态：**已实现并提交**。

## 1. 目标

把 LitMan 的主界面从「左栏 + 主栏」升级为 Zed 风格的 **dock 布局**，并强化「阅读笔记」：

1. **左栏可折叠**：侧栏（过滤器）可完全隐藏，由底栏控制，模仿 Zed 等编辑器的 panel 显隐。
2. **新增右栏 + 底栏**：右栏承载笔记的预览与编辑；底栏作为状态栏承载边栏切换与低频操作入口。
3. **笔记从弹窗中独立出来**：卡片单击选中、右栏预览笔记；双击才编辑元数据；笔记编辑走 CodeMirror，预览走 markdown 渲染。

后端 **零改动**：`notes` 字段已完整支持（`Paper` / `CreatePaper` / `UpdatePaper`），且 `db::paper::list` 查询已 `SELECT` 了 `notes` 与 `abstract`（`abstract_text`）。

## 2. 布局架构

```
+--------+----------------+--------+
| 左栏    |  主栏（列表）    | 右栏   |
| 过滤器  |                | 笔记   |
+--------+----------------+--------+
|          底栏（状态栏）            |
+----------------------------------+
```

- **左栏**：保留「阅读状态 / 标签过滤器」及标签「管理」按钮；**可完全隐藏**（无活动栏、无窄图标条）。
- **右栏**：笔记专用，**默认显示**，宽 `w-80`（320px），可折叠。
- **底栏**：状态栏，见 §3。

### 2.1 显隐与持久化

| 项 | 规格 |
|---|---|
| 左栏切换 | 底栏按钮 + `Ctrl+B` |
| 右栏切换 | 底栏按钮 + `Ctrl+J` |
| 持久化 | 左右栏各自独立存 `localStorage`：`litman-sidebar-left` / `litman-sidebar-right`（布尔） |
| 动画 | 宽度过渡（`transition`，**不用 scale**，避免 WebKitGTK 闪屏） |

> 左栏完全隐藏后，其内的导出/导入/设置入口会随之消失，因此这些入口迁到底栏（§3）；过滤器与标签「管理」按钮仍留在左栏，展开左栏即可用。

## 3. 底栏规格

- **左端**：6 个图标按钮，均带 tooltip 文字提示：
  1. 左栏切换
  2. 右栏切换
  3. 导入 BibTeX
  4. 导入 Zotero
  5. 导出
  6. 设置
- **中间**：当前选中文献标题（截断）+ 文献总数。
- **右端**：明暗模式切换（**从设置弹窗挪出；设置弹窗内移除该开关**）。

> 底栏功能图标与现有 `openExport` / `openImport` / `openZotero` / `openSettings` 复用；`openTagManager`（标签管理）**不**迁入底栏，仍留在左栏标签过滤区。

## 4. 卡片交互规格

- **单击** = 选中（不弹窗；右栏可见则显示该篇笔记预览）。
- **双击** = 打开元数据编辑弹窗。
- **单击/双击区分**：浏览器双击会先触发两次 `click`，用约 **250ms 延迟**区分（`setTimeout` + `dblclick` 取消）。
- **选中高亮**：左缘 **accent 边注加粗** + 行背景 **`bg-accent/10`**（呼应现有阅读状态边注）。
- **卡片 hover「删除」按钮移除**；删除入口移入编辑弹窗（§7）。

> 选中态建议作为全局状态（`app.ts` 新增 `selectedPaperId`）管理，供主栏高亮与右栏预览共用。

## 5. 右栏笔记规格（预览 / 编辑 两态）

- **编辑器**：CodeMirror 6（markdown 模式）。
- **预览渲染**：`markdown-it`（`html: false` 防 XSS）+ `@tailwindcss/typography` 的 `prose` 排版。
- **头部**：标题 + 元信息（作者/年份）+ **可折叠摘要参考区**（默认折叠，点击展开）。
- **预览态**：渲染后的笔记 + 右下角 **FAB「编辑」**；`notes` 为空时显示空状态文案 + 同样的 FAB。
- **编辑态**：CodeMirror 编辑区 + 底部操作栏「取消 / 保存」（**不用 FAB 变形**）。

### 5.1 数据流

- 列表接口已返回 `notes` / `abstract_text` → **单击选中即同步预览**，无需额外 `getPaper`。
- 保存笔记走 `api.updatePaper(id, { notes })`（`Partial` 已支持），只传 `notes`。

## 6. 编辑态行为规格

- **保存**：`api.updatePaper(id, { notes })` → **回到预览态** + toast「已保存」。
- **取消**：放弃修改回预览态；有 dirty 时 `confirm`。
- **快捷键**：`Ctrl+S` 保存；`Esc` 在编辑态**优先 = 取消编辑回预览态**（dirty 时 confirm），编辑态之外 `Esc` 仍为 `closeAllModals`。
- **离开编辑态**（切换选中文献 / 折叠右栏）时若有 dirty，统一 `confirm("放弃未保存的笔记？")`。
- **保存后刷新列表**：`update` 会写 `updated_at`，故按「最近更新」排序时该文献会跳到顶部 → 保存后 `listStore().refresh()`。

> 需在 `app.ts` 的全局 `Esc` 处理中区分「是否处于笔记编辑态」，编辑态优先拦截。

## 7. 元数据编辑弹窗（双击打开）

- **移除**笔记 `textarea`；**保留**摘要 `abstract_text`。
- 新增**删除**按钮：弹窗底部左下角、`danger` 色，与右下「取消/保存」隔离。
- 关系管理（`paper-relations`）保持不变。

## 8. 新增依赖

```bash
cd web && npm install \
  @codemirror/state @codemirror/view @codemirror/language \
  @codemirror/lang-markdown @codemirror/commands \
  markdown-it && npm install -D @types/markdown-it @tailwindcss/typography
```

> 安装需网络权限；按项目约定加 `--cache /tmp/npm-cache`。

## 9. 文件改动清单

| 文件 | 改动 |
|---|---|
| `web/index.html` | 布局四区重构（左栏 + 主栏 + 右栏 + 底栏）；卡片单击/双击/选中；弹窗移除笔记 + 加删除按钮 |
| `web/src/components/app.ts` | 新增全局状态：`selectedPaperId`、左右栏显隐、右栏预览/编辑态、笔记 dirty；快捷键 `Ctrl+B`/`Ctrl+J`/`Ctrl+S`；`Esc` 优先级；明暗切换移到底栏 |
| `web/src/components/paper-list.ts` | 单击选中/双击编辑（250ms 延迟）；选中高亮；移除卡片删除按钮 |
| `web/src/components/note-panel.ts`（新） | 右栏笔记：预览/编辑两态、CodeMirror 初始化/销毁、markdown-it 渲染、保存/取消、FAB、dirty |
| `web/src/components/status-bar.ts`（新） | 底栏：左右栏切换、导入/导出/设置图标（tooltip）、选中标题/总数、明暗切换 |
| `web/src/api.ts` | 新增 `updateNotes(id, notes)` 便捷封装（或直接复用 `updatePaper`） |
| `web/src/style.css` | `@plugin "@tailwindcss/typography"`；prose 颜色经 CSS 变量映射到主题 token；CodeMirror 主题适配；底栏/右栏样式 |
| `web/main.ts` | side-effect import 注册 `note-panel.ts`、`status-bar.ts` |
| `web/package.json` | 新增依赖 |

## 10. 实现注意点

- **主题适配**：CodeMirror 用 `EditorView.theme()` 基于 `var(--litman-*)` 适配，禁止硬编码颜色；`prose` 排版同理用 CSS 变量映射，遵循「语义工具类 + CSS 变量」约定。
- **CodeMirror 生命周期**：进入编辑态创建 `EditorView`，离开/切走时 `destroy`，避免重复挂载与内存泄漏；`Ctrl+S` 可用 CodeMirror keymap 或全局 keydown 绑定到保存。
- **markdown-it 安全**：实例化 `MarkdownIt({ html: false })`，渲染结果写入预览容器 `innerHTML`。
- **明暗切换**：从设置弹窗移除后，弹窗内原切换开关删除；底栏右侧新增开关，复用 `toggleTheme()`。
- **两个默认约定**（如无异议照此实现）：① 右栏摘要参考区默认折叠；② 列表上**不做**「已记笔记」视觉标记（已取消卡片按钮）。

## 11. 验证

- 前端构建：`cd web && npm run build`（`tsc && vite build`）。
- 后端不受影响：`cargo test --lib` 应保持通过（当前 41 passed）。
- GUI 人工验证：左/右栏折叠与持久化、`Ctrl+B`/`Ctrl+J`/`Ctrl+S`、单击选中（250ms 延迟）/双击编辑、笔记预览与编辑切换、dirty 确认、保存后列表按「最近更新」重排、明暗切换。
