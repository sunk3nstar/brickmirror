## Important Note
This tool is mostly vibecoded and the repository owner offers no warranty.

**Use it at your own risk**

# BrickMirror

一个基于 Tauri + Rust + SQLite + Web 前端（HTML + Tailwind CSS + Alpine.js + TypeScript）的桌面端文献管理工具。

## 功能

- 文献元数据管理：标题、作者、编者、年份、文献类型、出处（期刊/会议/书名/网站名）、卷期、页码、DOI、ISBN、URL、摘要、出版社、出版地、版本、机构等
- 阅读状态（未读/在读/已读）
- 标签分类
- 全局术语库：Markdown 定义、别名、分类、文献关联、阅读选区查询与 JSON 导出
- 文献间关系管理（引用/被引等双向关系）
- 笔记系统：为每篇文献创建 Markdown 笔记，支持 CodeMirror 6 实时编辑和 markdown-it 渲染预览
- 多字段搜索与筛选
- 按年份、标题、更新时间排序
- BibTeX / Zotero 导入
- BibTeX / RIS 导出
- 多主题（One / Everforest / Modus，各含浅色/深色模式）
- 快捷键支持（Ctrl+K 搜索、Ctrl+N 新建、Ctrl+S 保存笔记）
- 知识图谱视图：基于文献关系生成力导向图，支持缩放/平移/拖拽、有向/无向边、按阅读状态着色
- 自定义标题栏：平铺式 WM（niri/sway 等）隐藏窗口控制按钮，堆叠式环境显示完整最小化/最大化/关闭按钮

## 技术栈

- **应用框架**：Tauri v2
- **后端**：Rust
- **数据库**：SQLite（rusqlite + r2d2）
- **前端**：HTML + TypeScript
- **样式**：Tailwind CSS v4
- **交互**：Alpine.js v3
- **笔记编辑器**：CodeMirror 6
- **Markdown 渲染**：markdown-it + @tailwindcss/typography
- **图谱可视化**：d3-force / d3-zoom / d3-drag / d3-selection
- **构建**：Cargo + Vite

## 开发

```bash
# 安装前端依赖
cd web && npm install

# 开发模式（Cargo 驱动，自动拉起前端 dev server）
cargo tauri dev

# 构建生产版本
cargo tauri build
```

## 项目结构

```
.
├── Cargo.toml                 # Cargo workspace 根
├── AGENTS.md                  # Agent 快速参考
├── src-tauri/                 # Rust 后端
│   ├── src/
│   │   ├── main.rs
│   │   ├── lib.rs             # Tauri 启动、插件、命令注册
│   │   ├── commands/          # Tauri invoke 命令
│   │   │   ├── export.rs      # 导出命令（BibTeX/RIS）
│   │   │   ├── import.rs      # 导入命令（BibTeX）
│   │   │   ├── paper.rs       # 文献 CRUD
│   │   │   ├── relation.rs    # 文献关系命令
│   │   │   ├── search.rs      # 搜索命令
│   │   │   ├── storage.rs     # 数据目录查询/校验/切换/打开
│   │   │   ├── tag.rs         # 标签 CRUD
│   │   │   ├── window.rs      # 窗口控制提示（平铺/堆叠 WM 检测）
│   │   │   └── zotero.rs      # Zotero 导入命令
│   │   ├── db/                # 数据库连接、迁移、表操作
│   │   │   ├── mod.rs         # 连接池初始化（数据目录解析 + 启动降级）
│   │   │   ├── config.rs      # settings.json 引导配置（数据目录持久化）
│   │   │   ├── migrations.rs  # 版本化迁移
│   │   │   ├── paper.rs       # papers 表查询
│   │   │   ├── paper_tag.rs   # 关联表
│   │   │   ├── relation.rs    # paper_relations 表查询
│   │   │   └── tag.rs         # tags 表查询
│   │   ├── export/            # 导出格式渲染
│   │   │   ├── bibtex.rs
│   │   │   ├── mod.rs
│   │   │   └── ris.rs
│   │   ├── import/            # 导入格式解析
│   │   │   ├── bibtex.rs
│   │   │   ├── mod.rs
│   │   │   └── zotero.rs
│   │   └── models/            # Serde 数据模型
│   │       ├── mod.rs
│   │       ├── paper.rs
│   │       ├── query.rs
│   │       ├── relation.rs
│   │       ├── tag.rs
│   │       └── zotero.rs
│   ├── Cargo.toml
│   ├── capabilities/default.json   # 前端插件权限（dialog 等）
│   └── tauri.conf.json
├── web/                       # 前端
│   ├── index.html             # 主页面与布局（内含 <!-- Section: ... --> 分区标记）
│   ├── main.ts                # 入口文件
│   ├── style.css              # Tailwind 入口
│   ├── vite.config.ts
│   ├── tsconfig.json
│   └── src/
│       ├── api.ts             # Tauri invoke 封装
│       ├── themes/            # 内置主题（JSON + 注册表）
│       ├── types/
│       │   └── alpine.d.ts
│       ├── stores/
│       │   └── list-store.ts  # 共享状态管理
│       └── components/
│           ├── app.ts
│           ├── custom-select.ts   # 自绘下拉组件（替代原生 select）
│           ├── paper-list.ts
│           ├── paper-form.ts
│           ├── paper-relations.ts
│           ├── filter-status.ts
│           ├── filter-tags.ts
│           ├── tag-manager.ts
│           ├── export-panel.ts
│           ├── import-panel.ts
│           ├── zotero-import.ts
│           ├── note-panel.ts       # 右栏笔记（预览/编辑）
│           ├── graph-view.ts       # 知识图谱可视化（d3 + SVG）
│           ├── status-bar.ts       # 底栏状态栏
│           └── toasts.ts
└── README.md
```

## 数据存储

数据库文件默认位于系统应用数据目录：

- Linux: `~/.local/share/top.brickmirror.brickmirror/brickmirror.db`
- macOS: `~/Library/Application Support/top.brickmirror.brickmirror/brickmirror.db`
- Windows: `%LOCALAPPDATA%\top.brickmirror.brickmirror\brickmirror.db`

数据目录可在「设置 → 存储」中更改为任意位置。配置文件 `settings.json` 始终位于默认应用数据目录，不随数据目录迁移。
