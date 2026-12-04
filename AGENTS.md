# BrickMirror — Agent Notes

本文档为在 BrickMirror 项目上工作的 AI Agent 提供快速参考。本项目的 `README.md` 面向人类贡献者，本文档面向自动化工具与 Agent。

## 项目定位

BrickMirror 是一个桌面端文献管理工具，基于 Tauri 2 构建，核心功能包括：

- **文献管理**：完整的元数据管理（22个字段），支持多种文献类型
- **笔记系统**：为每篇文献创建 Markdown 笔记，支持实时预览和编辑
- **知识图谱**：基于文献关系的可视化图谱，支持缩放、平移、拖拽
- **导入导出**：BibTeX/Zotero 导入，BibTeX/RIS 导出
- **远程收录同步**：从远程 HTTP 源（协议见 `docs/ingest-protocol-v1.md`）或本地 Zotero 库拉取条目，dry-run 预览确认后入库，`(source, external_id)` 幂等
- **术语库**：全局术语与别名、Markdown 定义、文献关联、摘要/笔记选区查询及 JSON 导出；不受 Lens 过滤
- **多主题支持**：三套内置主题（One/Everforest/Modus），明暗模式切换

技术架构：

- **Rust** 后端 + **SQLite** 持久化（WAL模式）
- **HTML + Tailwind CSS + Alpine.js + TypeScript** 前端
- 使用 **Cargo** 驱动构建，Vite 仅负责前端资源

## 笔记功能

BrickMirror 的笔记系统是核心功能之一，为每篇文献提供独立的 Markdown 笔记空间：

### 功能特点

- **实时编辑**：基于 CodeMirror 6 的富文本编辑器，支持语法高亮、自动补全
- **即时预览**：使用 markdown-it 渲染 Markdown，支持代码块、表格、列表等格式
- **状态同步**：编辑状态实时同步到全局状态，支持未保存提醒
- **快捷键支持**：`Ctrl+S` 保存笔记，`Esc` 取消编辑
- **主题适配**：编辑器配色随主题自动切换，支持明暗模式

### 技术实现

- **编辑器实例管理**：CodeMirror 6 实例放在模块级变量，避免 Alpine.js 响应式代理破坏内部状态
- **生命周期控制**：进入编辑态创建 EditorView，离开即 destroy
- **事件通信**：通过 `brickmirror:note-edit-state` 等事件同步编辑状态
- **Markdown 渲染**：使用 `html: false` 防止 XSS，prose 排版走主题 token

### 相关组件

- `note-panel.ts`：右栏笔记面板（预览/编辑）
- `app.ts`：管理笔记编辑状态（`noteEditing`/`noteDirty`）
- `list-store.ts`：全局状态中的笔记相关字段

## 技术栈与版本

| 层级          | 技术                                        | 版本/说明                                                                  |
| ------------- | ------------------------------------------- | -------------------------------------------------------------------------- |
| 应用框架      | Tauri                                       | v2                                                                         |
| 后端          | Rust                                        | Edition 2021                                                               |
| 数据库        | SQLite                                      | `rusqlite` + `r2d2` 连接池                                                 |
| 数据库迁移    | 内置 SQL 脚本                               | 见 `src-tauri/src/db/migrations.rs`                                        |
| 前端结构      | HTML + TypeScript                           | 无重型框架                                                                 |
| 前端样式      | Tailwind CSS                                | v4，通过 `@tailwindcss/vite` 集成                                          |
| 前端交互      | Alpine.js                                   | v3                                                                         |
| 笔记编辑器    | CodeMirror 6                                | `@codemirror/*` 包，见 `web/src/components/note-panel.ts`                  |
| Markdown 渲染 | `markdown-it` + `@tailwindcss/typography`   | `html: false`；prose 排版走主题 token                                      |
| 图谱可视化    | d3-force / d3-zoom / d3-drag / d3-selection | 主栏 SVG 力导向图谱                                                        |
| 构建工具      | Cargo + Vite                                | `cargo tauri dev` / `cargo tauri build`                                    |
| BibTeX 处理   | `biblatex` crate                            | 导入与导出均使用                                                           |
| 出站 HTTP     | `reqwest`                                   | `rustls-tls` + `json`；收录 sync 源拉取，见 `src-tauri/src/ingest/http.rs` |

## 项目结构

```
project_dog/
├── Cargo.toml                 # Cargo workspace 根，包含 release profile 配置
├── package.json               # 仅作 Tauri CLI 的前端目录锚点，dev/build 转发到 web/
├── README.md
├── AGENTS.md                  # 本文件
├── docs/                      # 协议与规范文档
│   └── ingest-protocol-v1.md  # 收录协议 v1（信封契约 + HTTP/sync 绑定）
├── examples/                  # 示例数据，仅用于开发与测试
│   └── bibtex/
│       └── reference.bib
├── src-tauri/                 # Rust 后端（Tauri crate）
│   ├── Cargo.toml
│   ├── build.rs
│   ├── capabilities/
│   │   └── default.json       # 前端插件权限（dialog 等）
│   ├── tauri.conf.json        # Tauri 配置；before*Command 在前端目录 web/ 下执行，故直接写 npm run xxx
│   ├── icons/
│   └── src/
│       ├── main.rs
│       ├── lib.rs             # Tauri 启动、插件、命令注册
│   │   ├── commands/          # Tauri invoke 命令
│   │   │   ├── export.rs      # 导出命令（BibTeX/RIS，支持 lens 过滤）
│   │   │   ├── import.rs      # 导入命令（BibTeX，支持归入 lens）
│   │   │   ├── ingest.rs      # 收录命令族（源 CRUD / pull / commit / auto_pull）
│   │   │   ├── lens.rs        # 透镜（Lens）CRUD
│   │   │   ├── paper.rs       # 文献 CRUD
│   │   │   ├── relation.rs    # 文献关系命令
│   │   │   ├── search.rs      # 搜索命令
│   │   │   ├── storage.rs     # 数据目录查询/校验/切换/打开
│   │   │   ├── tag.rs         # 标签 CRUD
│   │   │   ├── term.rs         # 术语 CRUD / 文献关联 / JSON 导出
│   │   │   ├── window.rs      # 窗口控制提示（平铺/堆叠 WM 检测）
│   │   │   └── zotero.rs      # Zotero 导入命令
│   │   ├── db/                # 数据库连接、迁移、表操作
│   │   │   ├── mod.rs         # 连接池初始化（数据目录解析 + 启动降级）
│   │   │   ├── config.rs      # settings.json 引导配置（数据目录持久化）
│   │   │   ├── migrations.rs  # 版本化迁移
│   │   │   ├── ingest_source.rs # ingest_sources 表 CRUD + 游标/错误状态
│   │   │   ├── lens.rs        # lenses / paper_lenses 表查询
│   │   │   ├── paper.rs       # papers 表查询
│   │   │   ├── paper_tag.rs   # 关联表
│   │   │   ├── relation.rs    # paper_relations 表查询
│       │   ├── tag.rs         # tags 表查询
│       │   └── term.rs        # terms / term_names / paper_terms 查询
│       ├── ingest/            # 收录核心（协议信封 + 判重 + 拉取）
│       │   ├── mod.rs         # 内存暂存、dry-run 分类、提交入库
│       │   ├── classify.rs    # 两级判重（external_id 幂等 + DOI/指纹内容级）
│       │   └── http.rs        # HTTP/sync 传输绑定（/v1/meta + /v1/items 分页）
│       ├── export/            # 导出格式渲染
│       │   ├── bibtex.rs      # 使用 biblatex crate
│       │   ├── mod.rs
│       │   └── ris.rs         # 手写 RIS 模板
│       ├── import/            # 导入格式解析
│       │   ├── bibtex.rs      # 使用 biblatex crate
│       │   ├── mod.rs
│       │   └── zotero.rs      # 只读解析 Zotero SQLite
│       ├── models/            # Serde 数据模型
│       │   ├── mod.rs
│       │   ├── ingest.rs      # 收录源 / 协议信封 / 预览与提交结果
│       │   ├── lens.rs
│           ├── paper.rs
│           ├── query.rs
│           ├── relation.rs
│           ├── tag.rs
│           └── zotero.rs
└── web/                       # 前端源码
    ├── index.html             # 主页面与布局（内含 <!-- Section: ... --> 分区标记）
    ├── main.ts                # 入口文件：import 所有组件 + Alpine.start()
    ├── style.css              # Tailwind 入口
    ├── package.json
    ├── vite.config.ts
    ├── tsconfig.json
    └── src/
        ├── api.ts             # Tauri invoke 封装
        ├── themes/            # 内置主题（JSON + 注册表）
        │   ├── one.json       # One（默认）
        │   ├── everforest.json # Everforest
        │   ├── modus.json     # Modus
        │   └── index.ts       # ThemeDef 类型 + themes 列表 + defaultThemeId
        ├── types/
        │   └── alpine.d.ts    # Alpine.js 类型补充
        ├── stores/
        │   └── list-store.ts  # Alpine.store('list') + asAlpine + listStore + toast
        └── components/
            ├── app.ts         # app() — 全局状态 / 主题 / 快捷键 / 模态开关
            ├── custom-select.ts   # customSelect() — 自绘下拉组件（替代原生 select）
            ├── paper-list.ts  # paperList() — 列表展示 / 删除
            ├── paper-form.ts  # paperForm() — 表单编辑 / 标签选择 / 保存
            ├── paper-relations.ts  # paperRelations() — 文献关系双向管理
            ├── filter-status.ts    # filterStatus() — 阅读状态侧边栏
            ├── filter-tags.ts      # filterTags() — 标签侧边栏
            ├── tag-manager.ts      # tagManager() — 标签 CRUD
            ├── lens-mount.ts       # lensMount() — 标题栏透镜挂载 pill + 透镜托盘 dropdown
            ├── lens-manager.ts     # lensManager() — 透镜 CRUD（弹窗，含色板与名称 hash 默认色）
            ├── export-panel.ts     # exportPanel() — BibTeX / RIS 导出
            ├── import-panel.ts     # importPanel() — BibTeX 导入
            ├── ingest-center.ts    # ingestCenter() — 收录中心模态（源列表 + dry-run 预览 + 提交）
            ├── zotero-import.ts    # zoteroSourcePanel() — 收录中心内的 Zotero 子面板（集合浏览）
            ├── note-panel.ts       # notePanel() — 右栏笔记（预览/编辑，CodeMirror 6 + markdown-it）
            ├── term-library.ts     # 术语主视图 / 右栏详情 / JSON 导出
            ├── term-editor.ts      # 术语编辑弹窗
            ├── term-picker.ts      # 摘要与笔记预览的选区术语浮层
            ├── graph-view.ts       # graphView() — 知识图谱可视化（d3 + SVG）
            ├── status-bar.ts       # statusBar() — 底栏状态栏（边栏切换/导入导出/设置/明暗）
            └── toasts.ts           # toasts() — 通知提示
```

## 开发命令

```bash
# 开发模式（Cargo 驱动，自动拉起前端 dev server）
cargo tauri dev

# 仅检查 Rust
cargo check

# 运行 Rust 单元测试
cargo test --lib

# 生产构建（生成 deb/rpm 包）
cargo tauri build

# 单独构建前端（通常不需要手动执行）
cd web && npm run build
```

## 代码约定

### Rust 后端

- 命令函数使用 `#[tauri::command]`，错误统一返回 `Result<T, String>`。
- 数据库操作统一放在 `src-tauri/src/db/` 下，接收 `&Connection`。
- 数据模型放在 `src-tauri/src/models/`，对外暴露的字段使用 `serde`。
- 迁移脚本使用 `PRAGMA user_version` 做版本控制，启动时自动执行。
- 数据库文件位于数据目录下的 `brickmirror.db`，启用 WAL 和 foreign_keys。数据目录默认为 `app_local_data_dir()`，可由用户在「设置 → 存储」中更改为任意位置（解决 Windows C 盘空间问题）。
- **存储配置引导机制**：`db/config.rs` 的 `StorageConfig { data_dir }` 持久化在固定位置的 `app_local_data_dir()/settings.json`（不随数据目录迁移，否则换目录后无法定位配置）；文件缺失或损坏时回退默认值。
- **启动降级**：自定义数据目录不可用时（盘符移除等），启动回退默认目录并记录警告（`db::take_storage_warning()`），前端 `initApp` 拉取后强弹模态提示（不响应 Esc/点击遮罩，必须显式确认），保证界面可用、用户可在设置中改选有效位置。默认目录也失败才 panic。
- **数据目录切换**：`commands/storage.rs` 提供 `check_data_dir` 预检（同目录/已有库合法性/可写性）与 `set_data_dir` 切换；迁移现有数据用 `VACUUM INTO`（安全复制、规避 WAL 边界），目标已有合法 SQLite 库则直接使用、非 SQLite 文件一律拒绝（绝不覆盖）；重启后生效，旧目录文件不自动删除。
- 时间戳使用 RFC 3339 字符串存储。
- **透镜（Lens）**：与 tag 正交的可见性过滤维度（tag 按内容分类，lens 按研究方向分类），一篇文献可属于 0..N 个 lens。表结构为 `lenses` + `paper_lenses`（迁移 `0005_lenses`，双侧 `ON DELETE CASCADE`）；名称去空白后非空、≤ 16 字符（按 chars 计）、UNIQUE 约束保证唯一。`lens_id: Option<i64>` 贯穿列表查询 / 标签列表 / 导出 / 导入命令，`None` 表示全景（不过滤），后端无特殊行；文献保存通过 `lens_ids` 全量替换成员关系（与 `tag_ids` 模式一致），`Paper` 返回值带 `lens_ids: Vec<i64>`。
- **收录（Ingest）**：`papers` 表新增 `source`/`external_id`/`ingested_at`（迁移 `0006_ingest`），并有部分唯一索引 `(source, external_id) WHERE external_id IS NOT NULL` 作为幂等层。`ingest_sources` 表存源：`kind`（`sync`｜`zotero`）、`config`（JSON）、`cursor`（仅 sync 源，提交成功才推进）、`enabled`/`last_synced_at`/`last_error`。核心在 `src-tauri/src/ingest/`：`stage_batch()` 做 dry-run 分类并把解析结果暂存**内存**（不建收件箱表，重启后重拉即可），`commit()` 才写库——新条走 `db::paper::create`，命中同一实体走 `db::paper::fill_missing`（只补空字段，绝不覆盖用户编辑，也不清空字段）。判重两级：`(source, external_id)` 与 DOI 规范化（去前缀 + 小写）精确命中 → 填充；`(title, year, authors)` 指纹命中 → 跳过并报 `duplicate_of`。写库时的 `source` 取信封的 `provider`（Zotero 固定 `zotero`，BibTeX 导入固定 `bibtex`）。

### 前端

- 组件逻辑集中在 `web/src/components/*.ts` 的 `Alpine.data(...)` 中，每个文件一个组件。`web/main.ts` 仅作入口，通过 side-effect import 自动注册所有组件。
- 由于 Alpine.js 的 `this` 类型不易推导，`tsconfig.json` 关闭了 `noImplicitThis`，并通过 `asAlpine<T>()` 辅助函数（位于 `web/src/stores/list-store.ts`）进行类型转换。
- API 调用统一封装在 `web/src/api.ts`。
- 样式使用 Tailwind CSS 工具类；暗色模式通过 `html.dark` 切换（`@custom-variant dark` 已配置为 class 驱动）。
- **主题系统**：界面颜色只用语义工具类（`bg-background`/`bg-surface`/`text-foreground`/`text-muted`/`border-border`/`bg-accent`/`text-accent`/`bg-success`/`bg-warning`/`bg-danger` 等），**禁止**在 `index.html` 里硬编码 `gray/blue/green/red/amber` 色值与 `dark:` 颜色变体。主题定义在 `web/src/themes/*.json`，运行时由 `app.ts` 的 `applyTheme()` 写入 `html` 的 `--brickmirror-*` CSS 变量；`localStorage` 键为 `brickmirror-theme`（主题 id）+ `brickmirror-theme-mode`（`light|dark`）。
- 标签动态色（`:style` 里的 `tag.color`）与模态遮罩 `bg-black/50` 不随主题，保持不变。
- 空数组初始化需显式标注类型，例如 `papers: [] as Paper[]`。
- **笔记系统**：笔记面板位于右栏，分为预览模式和编辑模式。编辑模式使用 CodeMirror 6，实例必须放在模块级变量中，不得放入 Alpine 响应式数据。编辑状态通过 `brickmirror:note-edit-state` 事件同步到 `app.ts` 的 `noteEditing`/`noteDirty` 状态。保存笔记使用 `Ctrl+S` 快捷键，取消编辑使用 `Esc`。
- **共享状态使用 `Alpine.store()`**：文献列表、加载状态、搜索/排序/标签/阅读状态等统一放在 `Alpine.store('list')`，各组件通过 `$store.list` 读取，通过 `listStore()` 辅助函数在 TypeScript 代码中访问。
- **跨组件动作使用 `brickmirror:*` 窗口事件**：例如 `brickmirror:edit-paper`、`brickmirror:paper-saved`、`brickmirror:refresh-list`。不要依赖 `this.$root` 访问父组件数据。
- **选中态、视图与边栏状态在 `app.ts`**：`selectedPaperId`（单击选中，卡片/图谱节点双击才打开编辑弹窗）、`mainView`（"list" / "graph"，顶栏切换）、`sidebarLeftOpen` / `sidebarRightOpen`（持久化到 `localStorage` 键 `brickmirror-sidebar-left` / `brickmirror-sidebar-right`）、`sidebarRightWidth`（右栏可拖拽调宽，`app.ts` 的 `startRightResize`，持久化键 `brickmirror-sidebar-right-width`；下限 = 文献区的 1/3 宽，上限 = 文献区仅剩滚动条）、`noteEditing` / `noteDirty`。笔记面板相关事件：`brickmirror:select-paper`（卡片/图谱节点单击→app）、`brickmirror:paper-selected`（app→右栏）、`brickmirror:note-edit-state`（右栏→app 同步 editing/dirty）、`brickmirror:note-exit-edit` / `brickmirror:cancel-note` / `brickmirror:save-note`（app→右栏）、`brickmirror:paper-deleted`（编辑弹窗删除→app）。快捷键：`Ctrl+B` 左栏、`Ctrl+J` 右栏、`Ctrl+S` 保存笔记、`Esc` 编辑态优先取消笔记编辑。
- **CodeMirror 实例管理**：`note-panel.ts` 用模块级变量管理 `EditorView` 生命周期（进入编辑态创建、离开即 `destroy`），避免 Alpine.js 响应式代理破坏编辑器内部状态。
- **自定义标题栏（三段布局）**：`decorations: false` + HTML 自绘标题栏。左 = 应用图标+标题，中 = 透镜挂载 pill（`x-data="lensMount()"`，pill 外的空白区保留 `data-tauri-drag-region`），右 = 窗口控制。`app.ts` 通过 `get_window_controls_hint` 命令读取 `XDG_CURRENT_DESKTOP` 判断平铺/堆叠式 WM；平铺 WM（niri/sway/i3/Hyprland 等）隐藏最小化/最大化/关闭按钮，堆叠式及 Windows/macOS 显示完整按钮。拖拽区用 `data-tauri-drag-region`，窗口控制走 `@tauri-apps/api/window` 的 `getCurrentWindow()`。
- **透镜语义与全景 sentinel**：透镜（Lens）按"当前研究方向"过滤文献可见性，与 tag 正交；无过滤状态显示为「全景」，是前端 sentinel——`activeLensId === null`，invoke 时 `lensId` 传 `null`。当前透镜持久化到 `localStorage` 键 `brickmirror-lens`（`stores/list-store.ts` 的 `activeLensId()` 读取，`app.ts` 的 `setActiveLens()` 写入；持久化 id 失效即透镜已删时回退 `null`）。切换透镜由 `setActiveLens()` 统一入口：持久化 + 派发 `brickmirror:lens-changed`（刷新文献列表与标签）+ 触发对焦动效（`refocusing` 状态 + `.refocus-overlay`，光圈式圆形 mask，260ms，`prefers-reduced-motion` 禁用，仅此一处动效）。透镜 CRUD / 成员关系变化后派发 `brickmirror:load-lenses`（刷新 `app.ts` 的 `lenses` 与表单透镜多选）。透镜动态色（`:style` 里的 `lens.color`）与 `tag.color` 同例，豁免主题 token。导入/导出命令带当前 `activeLensId()`（全景传 `null`）；新建文献默认归入当前活跃透镜；表单透镜多选保存为 `lens_ids`（CreatePaper 必填）。
- **收录中心与数据源**：源的静态 CRUD 在「设置 → 数据源」选项卡（`app.ts` 的 `settingsTabs` 新增 `sources`），动作/预览/提交在底栏「收录外部源」入口打开的收录中心模态（`ingest-center.ts`）；`zotero-import.ts` 是其中的 Zotero 子面板（`zoteroSourcePanel()`，集合勾选持久化到 `localStorage` 键 `brickmirror-zotero-collections-<sourceId>`）。拉取为 dry-run，候选分 `new`/`fill`/`duplicate`，默认只勾选非 duplicate；提交成功后派发 `brickmirror:load-tags`/`brickmirror:load-lenses`/`brickmirror:refresh-list`。启动后台拉取（`api.ingestAutoPull`，仅 enabled 的 HTTP 源，后端 1h 节流）产生的待确认预览由 `app.ts` 持有并广播（`brickmirror:ingest-pending`、`brickmirror:request-ingest-pending`），底栏入口显示 `ingestPendingCount` 角标。
- **标签变更需派发 `brickmirror:load-tags`**：创建/更新/删除标签（含导入创建新标签）后，除刷新列表外还应派发 `brickmirror:load-tags`，让左侧标签栏与编辑表单的标签选择器同步。
- **图谱视图在 `app.ts` 的 `mainView` 状态**：列表/图谱切换按钮在顶栏，图谱模式隐藏排序控件、保留搜索；`brickmirror:select-paper`（节点单击→app→右栏笔记）、`brickmirror:graph-open-paper`（节点双击→app→打开编辑弹窗）。d3-force/zoom/drag 实例必须放模块级变量，退出图谱视图时 `stop()` 并清理监听器/ResizeObserver。
- **关系方向**：`paper_relations.is_directed` 控制图谱箭头与弹窗标签；`cites` 类型固定有向，自定义类型可选有向（默认无向），无向关系在编辑弹窗两侧显示同一标签。
- **列表刷新统一走 Store**：启动、`$watch` 过滤器变化、导入/保存/删除后都调用 `listStore().load()` / `refresh()`。
- **设置选项卡采用数据驱动**：`app.ts` 的 `settingsTabs` 数组定义选项卡配置（`id`/`name`/`icon`），`settingsTab` 状态管理当前选中项；`index.html` 中导航栏通过 `x-for` 循环渲染，内容区通过 `x-show` 切换。新增选项卡只需添加配置和内容，无需复制导航按钮 HTML。

### 数据库变更

- 新增表/字段时，在 `src-tauri/src/db/migrations.rs` 添加新的迁移版本。
- 不要在现有迁移中修改已发布版本的 SQL，应新增迁移。
- 关联表使用 `ON DELETE CASCADE`。

## 测试

- Rust 单元测试放在对应模块的 `#[cfg(test)] mod tests` 中。
- 已有测试覆盖：
  - BibTeX 导入解析（含 editor/item_type 映射）
  - 使用示例文件导入并写入 SQLite
  - BibTeX 导出（article/book，含 editor 渲染）
  - 导出 → 导入往返验证
  - 文献/标签/关联表 CRUD（创建、读取、更新、删除、级联删除）
  - 类型化字段（item_type/editors/container_title/place/edition/institution）读写与默认值
  - 列表查询：关键词、标签 any/all、阅读状态、排序、分页、无上限（limit <= 0 返回全部）
  - 文献关系：双向列表、唯一约束、级联删除、方向标志 `is_directed`、`cites` 强制有向、全量边查询
  - Zotero 解析：8 种类型、字段映射、creators、集合递归、独立笔记识别
  - 存储配置：settings.json 解析 roundtrip、损坏/类型错误回退默认
  - 数据目录切换：SQLite 合法性校验、目录可写性探测、`VACUUM INTO` 迁移往返（行数一致）、拒绝已存在目标且不破坏原文件
  - 收录：信封解析（缺字段容忍 / 缺 title 或 external_id 拒收）、DOI 规范化、两级判重、dry-run 分类、填充式 upsert（不覆盖用户内容）、提交与游标推进（sync 源 / Zotero 源不产生游标）、`ingest_sources` CRUD 与游标/错误生命周期、1h 节流窗口
  - 术语：CRUD、名称/别名忽略大小写交叉判重、精确匹配、搜索筛选、文献关联幂等与双向级联、JSON 导出不含内部 ID
  - 笔记功能：预览/编辑模式切换、快捷键保存、状态同步（通过 GUI 交互测试验证）
- GUI 交互测试由于LLM能力限制较难执行，应当交给用户；若LLM具备图像读取功能，可运行程序并调用截图检验前端界面是否实现正确而不告知用户；核心逻辑应通过 Rust 单元测试验证。

## 常见任务

### 添加新的 Tauri 命令

1. 在 `src-tauri/src/commands/` 下新建或修改模块。
2. 在 `src-tauri/src/commands/mod.rs` 中导出。
3. 在 `src-tauri/src/lib.rs` 的 `invoke_handler` 中注册。
4. 在 `web/src/api.ts` 添加前端调用封装。

### 添加新的数据库表

1. 在 `migrations.rs` 添加迁移 SQL。
2. 在 `src-tauri/src/db/` 下添加操作模块。
3. 在 `src-tauri/src/models/` 下添加数据模型。
4. 如有必要，在 `src-tauri/src/commands/` 暴露命令。

### 添加新的导出格式

1. 在 `src-tauri/src/export/` 下实现渲染函数。
2. 在 `commands/export.rs` 中添加分支。
3. 前端 `web/src/components/export-panel.ts` 添加格式选项。

### 添加新的导入格式

1. 在 `src-tauri/src/import/` 下实现解析函数。
2. 在 `commands/import.rs` 中添加命令。
3. 前端添加导入 UI 与 API 封装。

### 添加新的收录通道

1. 在 `ingest_sources.kind` 增加取值，并在 `commands/ingest.rs` 的 `validate_source` 与 `ingest_pull` 分派分支中实现取数。
2. 把取数结果转换为 `ParsedEnvelope`，统一交给 `ingest::stage_batch`（dry-run）与 `ingest::commit`（入库）；不要绕过核心另写入库逻辑。
3. 若通道需要新的传输绑定，在 `docs/ingest-protocol-v1.md` 增补章节，第一章的信封契约原样复用。

### 添加新主题

1. 在 `web/src/themes/` 新建 JSON（`{ id, name, light: {…11 个 token…}, dark: {…} }`，键集合与现有主题一致）。
2. 在 `web/src/themes/index.ts` 的 `themes` 数组中 import 并加入。
3. 无需改后端；若新增 token 名，需同步 `web/style.css` 的 `@theme inline` 映射。

### 添加新的设置选项卡

设置选项卡采用数据驱动模式（`app.ts` 的 `settingsTabs` 数组 + `settingsTab` 状态）。

1. 在 `web/src/components/app.ts` 的 `settingsTabs` 数组中添加一项：
   ```typescript
   { id: "your-tab-id", name: "显示名称", icon: "SVG_PATH_DATA" }
   ```
   - `icon` 为 Heroicons 风格的 SVG `d` 属性值（24x24 viewBox，`stroke-width="1.5"`）。
2. 在 `web/index.html` 设置模态框的内容区（`<!-- 未来选项卡内容将在此处添加 -->` 注释处）添加对应内容：
   ```html
   <div x-show="settingsTab === 'your-tab-id'">选项卡内容...</div>
   ```
3. 无需修改导航栏 HTML，`x-for` 循环会自动渲染新按钮。

## 注意事项

- `cargo tauri build` 当前仅生成 `deb` 和 `rpm`，未配置 AppImage（需要 `linuxdeploy`）。
- 构建时可能出现 `__TAURI_BUNDLE_TYPE variable not found` 警告，不影响打包，与 Tauri CLI/库版本有关。
- `vite build` 会提示 chunk 超过 500 kB 的警告（CodeMirror 6 + markdown-it + d3 全部打在单 chunk），桌面端从本地磁盘加载、无网络瓶颈，属预期现象，无需处理；如需静默可调高 `web/vite.config.ts` 的 `build.chunkSizeWarningLimit`。
- 收录 sync 源要求远端实现 `docs/ingest-protocol-v1.md` 的 `/v1/meta` 与 `/v1/items`；客户端拉取前先请求 `/v1/meta` 做连通性与协议版本（当前仅支持 v1）协商。
- 示例文件 `examples/bibtex/reference.bib` 通过 `include_str!` 嵌入二进制，用于前端“加载示例”功能；修改后需重新构建。
- 原生 `<select>` 的展开选项弹层由 OS/WebKitGTK 渲染，无法用 CSS 主题化；闭合字段已用 `appearance: none` 适配主题，彻底统一需自绘下拉组件。`custom-select.ts` 提供了自绘下拉组件 `customSelect()`，支持 `x-modelable` 双向绑定，可完全主题化。
- 进行较大代码改动之后如有`clean-code`技能可供调用，请使用这一技能清理代码。

## 环境要求

- Rust / Cargo
- Node.js + npm
- Tauri 系统依赖（Linux 上需要 WebKitGTK 等开发库）
