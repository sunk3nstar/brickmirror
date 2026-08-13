# Zotero 导入规格（LitMan）

> 本文档记录「从 Zotero 导入文献（仅导入）」需求的规格，作为后续实现的依据。
> 状态：已与需求方完成访谈确认，待实现。

## 1. 目标与范围

为 LitMan 增加「从本地 Zotero 导入文献」的能力，**仅导入元数据**（不导入附件文件、不回写 Zotero）。

- 输入：本机 Zotero 的 `zotero.sqlite`（只读）。
- 输出：向 LitMan 的 SQLite 写入文献条目（`papers` 及其标签关联 `paper_tags`）。
- 不做：写回 Zotero、Zotero 在线库（Web API）、Zotero 本地 JS API（其仅能在 Zotero 进程内运行，外部 Tauri 应用无法调用）。

## 2. 数据来源与运行时约束

- **数据来源**：用户本机 Zotero 数据目录内的 `zotero.sqlite`（Linux 默认 `~/Zotero/zotero.sqlite`）。
- **读取方式**：只读打开 Zotero SQLite，**绝不写入**。
- **运行时约束（强制）**：导入前必须**关闭 Zotero**。LitMan 在导入前通过 UI 明确提示，不自动检测 Zotero 是否运行。用户数据安全优先于便利。

## 3. 支持的 Zotero 条目类型

仅支持以下类型（Zotero `itemTypes.typeName`），其余类型在导入时跳过并计数：

| Zotero itemType | 含义 | GB/T 7714 类型标识 |
|---|---|---|
| `journalArticle` | 期刊论文 | `[J]` |
| `conferencePaper` | 会议论文 | `[C]` |
| `book` | 专著 | `[M]` |
| `bookSection` | 书籍章节（析出文献） | `[M]//` |
| `thesis` | 学位论文 | `[D]` |
| `preprint` | 预印本 | `[J/OL]` |
| `report` | 报告 | `[R]` |
| `webpage` | 网页 | `[EB/OL]` |

**默认排除**：回收站（deleted）与附件（attachment）、笔记（note）类型不作为文献条目导入（笔记按第 10 节规则处理）。

## 4. 数据库 Schema 变更（类型化扩展）

为对齐 Zotero 数据模型与 GB/T 7714 著录要求，做以下变更（迁移 `0003_add_item_type_fields`）：

### 4.1 字段重命名（不冗余）

| 旧字段 | 新字段 | 说明 |
|---|---|---|
| `journal` | `container_title` | 由「期刊名」泛化为「容器题名」，承载期刊名 / 会议论文集名 / 书名 / 网站名，具体含义由 `item_type` 区分；迁移用 `ALTER TABLE ... RENAME COLUMN journal TO container_title` 保留现有数据 |

### 4.2 新增字段

| 新字段 | SQLite 类型 | 说明 |
|---|---|---|
| `item_type` | `TEXT NOT NULL DEFAULT 'document'` | 文献类型，取值对齐 Zotero `itemType`；迁移默认 `document` 兜底，前端新建默认 `journalArticle` |
| `editors` | `TEXT` | 编者，格式同 `authors`（`姓 名; 姓 名`） |
| `place` | `TEXT` | 出版地 |
| `edition` | `TEXT` | 版本 |
| `institution` | `TEXT` | 机构（学位授予单位/报告机构/预印本仓库） |

### 4.3 全链路改动点

- **迁移**：`src-tauri/src/db/migrations.rs` 新增 `0003_add_item_type_fields`（`RENAME COLUMN journal → container_title` + `ADD COLUMN` 上述 5 字段）。
- **模型**（`models/paper.rs`）：`journal` 改名 `container_title`；`Paper` / `CreatePaper` / `UpdatePaper` 增加 `item_type`/`editors`/`place`/`edition`/`institution`。
- **数据库层**（`db/paper.rs`）：`create` / `update` / `get_by_id` / `list` 的列与参数同步（含 `journal` → `container_title`）。
- **前端**：
  - `web/src/api.ts` 的 `Paper` / `PaperFormData` / `normalizePaper`：`journal` 改名 `container_title` 并新增字段。
  - `web/index.html` 表单：`期刊 / 会议` label 改为 `出处`（placeholder 提示"期刊 / 会议论文集 / 书名 / 网站名"），并新增「文献类型」下拉、「编者」「出版地」「版本」「机构」输入。
  - `web/src/components/paper-form.ts` 的 `form` / `reset` / `fill` 同步字段。
  - `web/src/components/paper-list.ts`：列表展示里的 `paper.journal` 改 `paper.container_title`。
- **BibTeX 导入/导出**：`journal` 映射改 `container_title`；解析与渲染 `editor`；`item_type` 与 BibTeX entry type 互转（`@article`/`@book`/`@inbook`/`@inproceedings`/`@phdthesis`/`@techreport`/`@misc`/`@online`）。
- **RIS 导出**：`JO`/`T2` 由 `container_title` 渲染；`TY` 由 `item_type` 决定；新增 `ED`（编者）、`CY`（出版地）、`ET`（版本）。

## 5. 字段映射（Zotero → LitMan）

### 5.1 通用映射

| Zotero 字段 | LitMan 字段 | 说明 |
|---|---|---|
| `itemType` | `item_type` | 直接映射 |
| `title` | `title` | 必填，缺失则跳过该条 |
| `date` | `year` | 提取前 4 位年份；无法解析则为 `None` |
| `abstractNote` | `abstract_text` | |
| `DOI` | `doi` | |
| `ISBN` | `isbn` | |
| `url` | `url` | |
| `place` | `place` | |
| `edition` | `edition` | |
| `volume` | `volume` | |
| `issue` | `issue` | |
| `pages` | `pages` | 归一化连字符（`-`/`–` → `--`） |
| creator（`author`） | `authors` | 见 5.2 |
| creator（`editor`） | `editors` | 见 5.2 |
| 其余字段（`series`/`language`/`numPages`/`ISSN`/`accessDate`/`extra`/`shortTitle` 等） | 丢弃 | LitMan 无对应字段 |

### 5.2 creators 映射

- 仅映射 `author` 与 `editor` 两种角色；`translator`/`contributor`/`seriesEditor` 等角色丢弃。
- 格式：`lastName firstName`（姓在前、名在后），多值用 `; ` 分隔；`fieldMode=1`（单字段，如机构名）时直接使用该字段内容。
- 与现有 BibTeX 导入的 `authors` 格式保持一致（例：`Li Guoqi; Deng Lei`）。

### 5.3 各条目类型字段映射（消除语义妥协后）

| Zotero itemType | Zotero 字段 → LitMan 字段 |
|---|---|
| `journalArticle` | `publicationTitle → container_title`、`publisher → publisher` |
| `conferencePaper` | `proceedingsTitle → container_title`、`publisher → publisher` |
| `book` | `publisher → publisher` |
| `bookSection` | `bookTitle → container_title`、`publisher → publisher` |
| `thesis` | `university → institution` |
| `preprint` | `repository → institution` |
| `report` | `institution → institution` |
| `webpage` | `websiteTitle → container_title` |

> 说明：`container_title` 统一承载「容器题名」（期刊/会议论文集/书名/网站名），`institution` 统一承载「机构」（大学/研究所/仓库），不再复用 `publisher` 承载机构信息。

## 6. 去重策略

导入前对**将要导入的条目**执行去重检测：

1. **DOI 去重**：条目有 DOI 且与 LitMan 现有 `papers.doi` 匹配 → 标记为重复。
2. **指纹去重**：`(title + year + authors)` 组合与现有条目匹配 → 标记为重复。
3. 汇总以上两个来源发现的**重复条目**，弹出对话框，由用户决定**跳过**或**仍然导入**。
4. 更复杂的重复（如作者顺序不同、标题微小差异）**不做保证**（no warranty）。

## 7. 标签映射

- Zotero tag 名称 → LitMan tag 名称。
- Zotero tag 有颜色则映射颜色；无颜色使用默认色 `#3b82f6`。
- 若 LitMan 已存在同名 tag，复用其 `id`（不重复建）。
- 自动 tag 与手动 tag **一并导入**，不过滤。

## 8. 附件处理

附件（PDF、网页快照等）**一律忽略**。仅导入文献元数据；LitMan 当前无附件存储能力。

## 9. 导入粒度（集合选择）

- **按 Collection（集合）勾选**：列出 Zotero 所有集合（含层级缩进），用户勾选一个或多个集合。
- 提供「**包含子集合（递归）**」开关。
- 默认排除回收站/已删除项。
- 不做「按全库导入」「按标签导入」「逐条勾选」等其它粒度。

## 10. 笔记映射与独立笔记警告

- **子笔记**（挂在文献条目下的 child note）：合并进该文献的 `notes` 字段，多条用换行分隔。
- **独立笔记**（standalone note）：**不导入**。
- **交互**：在去重扫描同一遍中顺带识别含独立笔记的条目；查重对话框关闭后，若存在独立笔记未导入的情况，再弹出一个告知框，列出「哪些条目包含未导入的独立笔记」。

## 11. 错误处理

- 条目缺 `title`（`papers.title` 为 NOT NULL）或解析失败 → **跳过该条并计数**，不中断整体导入。
- 导入完成返回结果结构：`total` / `imported` / `failed`（复用现有 BibTeX 导入 `ImportResult` 的结构）。

## 12. UI 交互流程

1. 用户在侧边栏点「导入 Zotero」进入导入面板。
2. 面板提示「请先关闭 Zotero」，并提供文件选择（Tauri `dialog`）选择 `zotero.sqlite`。
3. 读取并列出 Zotero 的集合（含层级），提供「递归子集合」开关，用户勾选目标集合。
4. 用户确认后，后端扫描目标集合内的条目：解析字段、检测重复（DOI + 指纹）、识别独立笔记。
5. 若有重复条目：弹出重复项对话框，用户逐项选择「跳过 / 仍然导入」。
6. 若存在未导入的独立笔记：弹出告知框，列出相关条目。
7. 执行导入，展示 `成功 X 篇 / 失败 Y 篇`（复用现有导入面板的结果展示风格）。
8. 导入完成后刷新列表与标签。

## 13. 后端命令设计（草案）

- 新增 `commands/zotero.rs`，提供：
  - `zotero_list_collections(path: String) -> Vec<ZoteroCollection>`：读取集合树。
  - `zotero_preview_import(path: String, collection_ids: Vec<i64>, recursive: bool) -> ZoteroImportPreview`：扫描并返回待导入条目、重复项、独立笔记告警。
  - `zotero_import(path: String, decisions: ...) -> ImportResult`：执行导入。
- 解析逻辑放在 `src-tauri/src/import/zotero.rs`（或 `zotero/` 模块），只读打开外部 SQLite。
- 复用现有 `db::paper::create` 与 `db::tag` / `db::paper_tag` 完成写入与标签关联。

## 14. 测试计划

- **Schema 扩展字段**（`item_type`/`editors`/`place`/`edition`/`institution` + `journal → container_title`）：CRUD 读写、BibTeX 导入解析 editor/类型互转、BibTeX/RIS 导出渲染。
- **Zotero 解析**：构造最小 `zotero.sqlite` 测试库（覆盖 8 种类型、多作者/编者、日期提取、字段映射）做只读解析测试。
- **去重**：DOI 命中、指纹命中、二者结合。
- **集合选择**：递归与非递归、空集合。
- **笔记**：子笔记合并、独立笔记识别。
- 命令层仍依赖连接池，核心逻辑下沉到纯函数/db 层以利单测（沿用现有测试约定）。

## 15. 工作路径与里程碑

1. （本次已完成）访谈 + 本规格文档。
2. **实现类型化 Schema 扩展**：迁移（`journal → container_title` 重命名 + 新增 `item_type`/`editors`/`place`/`edition`/`institution`）+ 模型 + db 层 + 前端 + BibTeX/RIS 导入导出，补测试，提交。
3. **实现 Zotero 导入**：按本规格实现解析、去重、集合选择、笔记告警与导入命令，补测试，提交。
