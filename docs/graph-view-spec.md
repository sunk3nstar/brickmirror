# LitMan — 知识图谱可视化规格

> 生成时间：2026-08-17。基于「在文献关系之上建立类似 Obsidian Graph View 的可视化知识图谱」grill 访谈后的最终规格。
> 状态：**M1–M3 已实现并通过 GUI 手动测试，待文档补全与最终提交**。

## 1. 目标

在现有 `paper_relations` 关系数据之上，提供一张**知识图谱视图**：节点 = 文献，边 = 文献关系。用户通过主栏顶栏的视图切换按钮，在「列表」与「图谱」之间切换，并保留左右侧栏的过滤与笔记能力。

## 2. Milestone 划分

| Milestone | 内容 | 验收 |
|---|---|---|
| M1 | 后端：关系表新增 `is_directed` 列并回填；`create_relation` / `list_relations` 支持该字段；新增 `list_all_relations` 全量边命令 | `cargo test --lib` 全绿 |
| M2 | 关系面板前端：创建关系时 `custom` 类型可选「有向」；`cites` 锁死有向；无向关系标签在弹窗两侧显示为同一文本 | `npm run build` + GUI 手动走查 |
| M3 | 图谱视图：主栏视图切换、力导向布局、节点/边渲染、交互 | `npm run build` + GUI 走查 |

当前文档覆盖 **M1–M3 全量规格**；开发顺序 M1 → M2 → 用户测试 → 提交 → M3 → 用户测试 → 文档补全 → 提交。

## 3. 关系数据模型变更（M1）

### 3.1 迁移

新增迁移 `0004_relation_directed`：

```sql
ALTER TABLE paper_relations ADD COLUMN is_directed INTEGER NOT NULL DEFAULT 0;
UPDATE paper_relations SET is_directed = 1 WHERE relation_type = 'cites';
```

- `is_directed`：`1` 表示有向，`0` 表示无向。
- 回填策略：`cites` → `1`；`custom` → `0`。

### 3.2 模型与命令

- `CreateRelation` 新增可选字段 `is_directed: Option<bool>`。
- `PaperRelation` 新增 `is_directed: bool`。
- `create_relation` 命令逻辑：
  - 若 `relation_type == "cites"`，强制 `is_directed = true`。
  - 若 `relation_type == "custom"` 且未传值，默认 `false`。
- 新增命令 `list_all_relations()` → `Vec<PaperRelation>`：
  - 无条件 `SELECT` 全量关系（JOIN 两篇文献的标题）。
  - 图谱视图入口使用，避免按单篇循环查询。

### 3.3 测试

- 迁移回填正确性：新建内存库后，写入 `cites` 与 `custom` 各一条，断言 `is_directed`。
- `create_relation` 对 `cites` 强制有向，对 `custom` 默认无向。
- `list_all_relations` 返回全部边。

## 4. 关系面板前端变更（M2）

### 4.1 API 调整

`web/src/api.ts`：

- `PaperRelation` 增加 `is_directed: boolean`。
- `api.createRelation` 签名增加 `isDirected?: boolean`。
- 新增 `api.listAllRelations(): Promise<PaperRelation[]>`。

### 4.2 创建 UI

在编辑弹窗的「Tags & Relations」区（`paper-relations.ts` / `paper-form.ts` 关联 HTML）：

- 类型选择 `cites` 时：不显示「有向」复选框，提交 `is_directed = true`。
- 类型选择 `custom` 时：显示「有向」复选框，默认**未勾选**（无向），提交时携带用户选择。
- 自定义名称输入框保持原样。

### 4.3 列表标签渲染

`paperRelations.relationLabel()`：

- `relation_type === "cites"`：维持「引用 / 被引用」。
- `relation_type === "custom"` 且 `is_directed === false`：两侧均显示 `display_name ?? "相关"`，不再出现「被相关」。
- `relation_type === "custom"` 且 `is_directed === true`：保持「X / 被X」。

### 4.4 验收

- 创建无向 `custom` 关系，弹窗两侧均显示为同一标签。
- 创建 `cites` 关系，强制有向，无复选框。
- `npm run build` 通过。

## 5. 图谱视图（M3）

### 5.1 容器形态

- 入口：主栏顶栏「新建」按钮左侧增加一个图标切换按钮，图标在「列表」与「图谱」之间切换（二态按钮）。
- 容器：主栏内容区从固定显示列表改为 `x-show` 切换两块：
  - `mainView === "list"`：原文献列表。
  - `mainView === "graph"`：图谱 SVG 容器。
- 图谱模式下，顶栏的「排序字段」与「升降序」按钮隐藏（搜索框保留，因为搜索仍会过滤节点集合）。
- 右栏笔记面板在图谱模式下仍然可用；单击节点 = 选中该文献，右栏实时预览其笔记。

### 5.2 状态与事件

`app.ts` 新增：

- `mainView: "list" | "graph"`
- `toggleMainView()`：切换视图时若处于笔记编辑态，按统一 dirty 确认逻辑处理。
- 双击节点 = 打开元数据编辑弹窗（与列表视图双击行为统一，不切视图）。

### 5.3 渲染技术

- `d3-force`、`d3-zoom`、`d3-drag` 按需引入；SVG 自绘。
- 力导向参数固定一套默认值，不提供调节面板。
- 初始位置使用**固定种子**（按文献 id 排序后等距分布在圆周上），保证每次打开布局一致。
- 节点位置不持久化。

### 5.4 视觉编码

| 元素 | 编码 |
|---|---|
| 节点颜色 | `read_status`：与卡片左缘边注语义一致（未读 / 在读 / 已读对应主题 token） |
| 节点大小 | 固定 |
| 边颜色 | 统一 muted / accent 弱化色，按类型着色延后 |
| 边箭头 | 仅当 `is_directed === true` 时绘制，方向 `source → target` |
| 边 tooltip | 关系类型名称 / 自定义显示名 |
| 节点 tooltip | 文献标题 |

### 5.5 交互

- 缩放/平移：鼠标滚轮缩放，拖拽画布平移。
- 节点 hover：高亮相邻节点与边，其余节点/边淡出（或降低透明度）。
- 节点单击：选中该文献（设置 `selectedPaperId`，同步右栏笔记预览）。
- 节点双击：打开元数据编辑弹窗（与列表视图统一）。
- 节点拖拽：临时钉住节点位置（力导向仍作用于其他节点），不持久化。
- 侧栏折叠/右栏拖拽改变主栏宽度时，SVG 自动重居中 / 缩放适应。

### 5.6 节点与边数据源

- 节点集合 = `listStore().papers`（当前筛选结果）。
- 边集合 = `api.listAllRelations()`，过滤掉目标节点不在当前筛选集合中的边（保证图谱与列表语义一致）。
- 孤立节点（无关系）照常渲染，自然散在边缘。

## 6. 文件改动清单

| 文件 | 改动 |
|---|---|
| `src-tauri/src/db/migrations.rs` | 新增 `0004_relation_directed` 迁移 |
| `src-tauri/src/models/relation.rs` | `PaperRelation` / `CreateRelation` 增加 `is_directed` |
| `src-tauri/src/db/relation.rs` | `create` 支持 `is_directed`；新增 `list_all_relations`；测试更新 |
| `src-tauri/src/commands/relation.rs` | `create_relation` 强制 cites 有向；新增 `list_all_relations` 命令 |
| `src-tauri/src/lib.rs` | 注册 `list_all_relations` |
| `web/src/api.ts` | 类型更新；`createRelation` 加 `isDirected`；新增 `listAllRelations` |
| `web/src/components/paper-relations.ts` | `custom` 类型方向复选框；标签渲染按 `is_directed` 分支 |
| `web/index.html` | 编辑弹窗关系区增加方向复选框（custom 类型） |
| `web/src/components/app.ts` | `mainView` 状态、视图切换、节点双击打开编辑弹窗 |
| `web/src/components/graph-view.ts`（新） | 图谱组件（M3） |
| `web/main.ts` | 注册 `graph-view.ts`（M3） |
| `web/package.json` | 新增 `d3-force` / `d3-zoom` / `d3-drag`（M3） |
| `AGENTS.md` / `README.md` | M3 通过后再补 |

## 7. 实现注意点

- **后端**：`cites` 的有向性必须在命令层强制，不能信任前端传值。
- **前端**：`is_directed` 默认值仅在新建时生效；已存在的 `custom` 关系按迁移回填为无向。
- **主题适配**：图谱所有颜色走 `--litman-*` CSS 变量，禁止硬编码色值；SVG 内通过内联 style 引用变量。
- **CodeMirror 响应式约束**：图谱的 d3 模拟实例也不得放入 Alpine 响应式数据，应使用模块级变量管理，并在组件销毁/视图切走时 `stop()` 模拟 + 清理事件监听器。

## 8. 验证清单

### M1 + M2
- [ ] `cargo test --lib` 全绿
- [ ] `cd web && npm run build` 通过
- [ ] GUI：创建 `cites` 关系无方向复选框，标签为「引用 / 被引用」
- [ ] GUI：创建 `custom` 关系可勾选有向，默认无向，无向时两侧均显示同一标签
- [ ] GUI：创建 `custom` 有向关系，两侧仍显示「X / 被X」

### M3
- [ ] 点击顶栏图标可切换到图谱视图
- [ ] 图谱显示当前筛选结果的节点与边，孤立节点也显示
- [ ] 有向边带箭头，`cites` 边默认有向，`custom` 无向边无箭头
- [ ] 节点颜色与卡片左缘边注颜色语义一致
- [ ] 单击节点右栏显示该文献笔记
- [ ] 双击节点打开元数据编辑弹窗（不切视图）
- [ ] 缩放、平移、拖拽节点可用
- [ ] 搜索/筛选变化后图谱同步更新
- [ ] 侧栏折叠 / 右栏拖拽后图谱自适应
