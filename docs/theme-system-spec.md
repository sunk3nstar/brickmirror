# LitMan — 主题系统规格

> 生成时间：2026-08-14。对应「简单主题系统」需求的最终规格，已通过 grill 确认。

## 1. 目标

为 LitMan 增加一个类似 VSCode 的、通过 JSON 定义主题色的主题系统：

- 一套**语义化颜色 token**，覆盖应用的控件与布局 chrome（背景、面板、边框、文字、强调色、状态色）。
- 主题通过 **JSON** 定义，每个主题含 `light` + `dark` 两套 token。
- 首版**仅内置主题**，选择与明暗模式存 `localStorage`，**Rust 后端零改动**。
- 明暗模式与主题正交：主题 = 视觉风格，明暗 = 亮度维度。

## 2. 架构

```
JSON 主题文件 (web/src/themes/*.json)
        │  import
        ▼
themes/index.ts ── 导出 themes 列表
        │
        ▼
app.ts (applyTheme) ── 运行时把选中主题的 token 写入 html 的 CSS 变量 --litman-*
        │
        ▼
style.css  @theme inline ── 把 --litman-* 映射成 Tailwind 颜色工具类 (bg-surface / text-foreground / ...)
        │
        ▼
index.html ── 使用语义工具类
```

- 运行时用 `html[data-theme="<id>"]` 标记当前主题，用 `html.dark` 标记明暗模式。
- `applyTheme()` 读取当前主题的 `light`/`dark` 对象，逐项 `setProperty("--litman-<token>", value)`。
- 颜色工具类通过 `@theme inline` 引用 `var(--litman-*)`，因此运行时改 `--litman-*` 即全局换肤。

## 3. Token 定义

11 个语义 token（8 核心 + 3 状态色）+ 2 个 UI 辅助 token：

| token | 语义 | 工具类示例 |
|---|---|---|
| `background` | 应用主背景 | `bg-background` |
| `surface` | 卡片/面板/弹窗/输入框底色 | `bg-surface` |
| `border` | 边框与分隔线 | `border-border` |
| `text` | 正文主文字 | `text-foreground` |
| `muted` | 弱化/次要文字 | `text-muted` |
| `accent` | 主按钮、focus ring、选中、链接 | `bg-accent` / `text-accent` / `ring-accent` |
| `accent-hover` | 强调色悬停 | `hover:bg-accent-hover` |
| `accent-contrast` | 强调色上的文字/图标 | `text-accent-contrast` |
| `success` | 已读/成功（绿） | `bg-success` / `text-success` |
| `warning` | 进行中/告警（琥珀） | `bg-warning` / `text-warning` |
| `danger` | 删除/危险（红） | `bg-danger` / `text-danger` |
| `scrollbar` | 滚动条滑块 | 直接引用 `var(--litman-scrollbar)` |
| `scrollbar-hover` | 滚动条滑块悬停 | 直接引用 `var(--litman-scrollbar-hover)` |

> 命名说明：JSON/token 键用 `text`（语义最直观），但 Tailwind 颜色名映射为 `foreground`，以避免 `text-text` 这种别扭工具类（即 `text` → `--color-foreground`）。

选中态与悬停态通过**透明度修饰符**派生，不新增 token：

- 选中态背景：`bg-accent/10`（替代原 `bg-blue-50 dark:bg-blue-900/30`）。
- 中性悬停背景：`hover:bg-muted/10`（替代原 `hover:bg-gray-100 dark:hover:bg-gray-900`）。
- 状态徽章：`bg-success/10 text-success` 等。

## 4. JSON Schema

```jsonc
{
  "id": "one",           // 唯一标识，用于 localStorage 与 data-theme
  "name": "One",         // 显示名
  "light": {             // 亮色 token 映射（必填）
    "background": "#fafafa",
    "surface": "#ffffff",
    "border": "#e1e1e3",
    "text": "#383a42",
    "muted": "#6a6c77",
    "accent": "#4078f2",
    "accent-hover": "#2f66d9",
    "accent-contrast": "#ffffff",
    "success": "#50a14f",
    "warning": "#986801",
    "danger": "#e45649"
  },
  "dark": { /* 与 light 相同的键，暗色值 */ }
}
```

`light` 与 `dark` 的键集合必须一致，值均为十六进制字符串。

## 5. 内置主题

### 5.1 `one` — One（默认）

| token | light | dark |
|---|---|---|
| background | `#fafafa` | `#282c34` |
| surface | `#ffffff` | `#21252b` |
| border | `#e1e1e3` | `#181a1f` |
| text | `#383a42` | `#abb2bf` |
| muted | `#6a6c77` | `#828997` |
| accent | `#4078f2` | `#61afef` |
| accent-hover | `#2f66d9` | `#7cb8f5` |
| accent-contrast | `#ffffff` | `#1b1d23` |
| success | `#50a14f` | `#98c379` |
| warning | `#986801` | `#d19a66` |
| danger | `#e45649` | `#e06c75` |
| scrollbar | `#cbd5e1` | `#475569` |
| scrollbar-hover | `#94a3b8` | `#64748b` |

### 5.2 `everforest` — Everforest

> 采用 Medium 对比度变体；`accent-hover`、`scrollbar`、`scrollbar-hover` 为 UI 派生态，`accent-contrast` 按明暗分别取深/浅字色。

| token | light | dark |
|---|---|---|
| background | `#fdf6e3` (bg0) | `#2d353b` (bg0) |
| surface | `#f4f0d9` (bg1) | `#343f44` (bg1) |
| border | `#e6e2cc` (bg3) | `#475258` (bg3) |
| text | `#5c6a72` (fg) | `#d3c6aa` (fg) |
| muted | `#939f91` (grey1) | `#859289` (grey1) |
| accent | `#3a94c5` (blue) | `#7fbbb3` (blue) |
| accent-hover | `#2f82b0` (派) | `#92c8c1` (派) |
| accent-contrast | `#ffffff` | `#2d353b` (bg0) |
| success | `#8da101` (green) | `#a7c080` (green) |
| warning | `#dfa000` (yellow) | `#dbbc7f` (yellow) |
| danger | `#f85552` (red) | `#e67e80` (red) |
| scrollbar | `#e0dcc7` (bg4) | `#475258` (bg3) |
| scrollbar-hover | `#bdc3af` (bg5) | `#4f585e` (bg4) |

### 5.3 `modus` — Modus

| token | light (Operandi) | dark (Vivendi) |
|---|---|---|
| background | `#ffffff` | `#000000` |
| surface | `#f2f2f2` | `#1e1e1e` |
| border | `#9f9f9f` | `#646464` |
| text | `#000000` | `#ffffff` |
| muted | `#595959` | `#989898` |
| accent | `#0031a9` (blue) | `#2fafff` (blue) |
| accent-hover | `#002486` | `#79a8ff` (blue-warmer) |
| accent-contrast | `#ffffff` | `#000000` |
| success | `#006800` (green) | `#44bc44` (green) |
| warning | `#6f5500` (yellow) | `#d0bc00` (yellow) |
| danger | `#a60000` (red) | `#ff5f59` (red) |
| scrollbar | `#9f9f9f` | `#646464` |
| scrollbar-hover | `#595959` | `#989898` |

> 三套均源自官方调色板；`surface`/`border`/`accent-hover`/`accent-contrast` 中标记为「派」的值是为 UI 推导的，可按需微调。

## 6. 运行时机制

### 6.1 持久化与迁移

- `localStorage["litman-theme"]`：当前主题 id（默认 `"one"`）。
- `localStorage["litman-theme-mode"]`：明暗模式 `"light" | "dark"`。

迁移规则（`loadTheme()`）：

- 旧值 `litman-theme` 为 `"light" | "dark"` 时，视为旧版语义：写入 `litman-theme-mode`，主题回落 `"one"`。
- 无 `litman-theme-mode` 时，回退到 `prefers-color-scheme`。

### 6.2 应用（`applyTheme()`）

1. 找到当前主题定义，取其 `light` 或 `dark` 对象。
2. 逐项 `documentElement.style.setProperty("--litman-" + key, value)`。
3. `documentElement.classList.toggle("dark", isDark)`。
4. `documentElement.dataset.theme = id`。

### 6.3 主题选择 UI

设置窗口「外观」选项卡：主题单选列表（One / Everforest / Modus）+ 明暗开关，二者合一。

## 7. 样式接入（style.css）

```css
@import "tailwindcss";

@custom-variant dark (&:where(.dark, .dark *));

@theme inline {
  --color-background: var(--litman-background);
  --color-surface: var(--litman-surface);
  --color-border: var(--litman-border);
  --color-foreground: var(--litman-text);
  --color-muted: var(--litman-muted);
  --color-accent: var(--litman-accent);
  --color-accent-hover: var(--litman-accent-hover);
  --color-accent-contrast: var(--litman-accent-contrast);
  --color-success: var(--litman-success);
  --color-warning: var(--litman-warning);
  --color-danger: var(--litman-danger);
}
```

`:root` 提供默认主题（One）亮色值、`.dark` 提供其暗色值，作为 JS 就绪前的防闪烁兜底。

## 8. 重构映射（index.html）

| 原 | 现 |
|---|---|
| `bg-gray-50` | `bg-background` |
| `bg-white` | `bg-surface` |
| `bg-gray-100` / `hover:bg-gray-100` | `bg-muted/10` / `hover:bg-muted/10` |
| `text-gray-900` / `text-gray-700` | `text-foreground` |
| `text-gray-600` / `500` / `400` | `text-muted` |
| `border-gray-200` / `300` | `border-border` |
| `bg-blue-600` | `bg-accent` |
| `hover:bg-blue-700` | `hover:bg-accent-hover` |
| `text-blue-600` / `700` | `text-accent` |
| `focus:ring-blue-500` | `focus:ring-accent` |
| `bg-blue-50` | `bg-accent/10` |
| `hover:border-blue-300` | `hover:border-accent/50` |
| `bg-green-50` / `text-green-700` / `text-green-600` | `bg-success/10` / `text-success` / `text-success` |
| `bg-amber-50` / `text-amber-600` | `bg-warning/10` / `text-warning` |
| `bg-red-50` / `text-red-500/600` / `bg-red-600` | `bg-danger/10` / `text-danger` / `bg-danger` |
| 所有 `dark:*` 颜色变体 | 删除（由 `--litman-*` 变量切换接管） |

保留不动的：

- 标签动态 hex 色（`:style="background-color: ${tag.color}"`，属用户数据）。
- 模态遮罩 `bg-black/50`（半透明遮罩）。
- toast 通知条：`bg-foreground text-background`（普通）/ `bg-danger text-white`（错误）。

## 9. 验证

- 前端构建：`cd web && npm run build`（`tsc && vite build`）。
- 后端不受影响，`cargo test --lib` 应保持通过。
- GUI 人工验证：切换 3 个主题、切换明暗、刷新后持久化、旧 `localStorage` 迁移。
