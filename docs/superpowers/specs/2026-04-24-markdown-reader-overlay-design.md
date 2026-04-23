# Markdown Reader Overlay — Design Spec

## Overview

全屏 Markdown 阅读器覆盖层，用于在沉浸式环境中阅读长内容。首期入口为 Agent Tool Result 区域的全屏按钮，架构设计为通用组件，后续可扩展到其他长内容区域。

## 用户场景

Agent 执行完成后产出的 Tool Result 通常超过 20K 字符，包含多级标题、代码块、表格等复杂 Markdown。在当前的 `DetailsCollapsible` 折叠区域内阅读体验差（窄宽度、深嵌套、无导航）。用户需要一个全屏阅读环境来高效消化这些内容。

## Architecture

### 组件结构

```
MarkdownReaderOverlay (新组件，portal 到 document.body)
├── ReaderToolbar (顶部工具栏)
│   ├── 标题 / 字符数
│   ├── TOC toggle 按钮
│   ├── 字体大小 +/- 按钮
│   ├── 复制按钮 (Markdown 源码)
│   └── 关闭按钮 / ESC 提示
├── ReaderTocPanel (左侧 TOC 面板，可折叠)
│   └── heading 列表 (点击滚动到对应位置)
└── ReaderContent (主内容区)
    └── <Markdown> (复用现有组件)
```

### 文件位置

```
src/features/shared/components/
├── MarkdownReaderOverlay.tsx   # 主 overlay 组件
├── ReaderToolbar.tsx           # 工具栏
└── ReaderTocPanel.tsx          # TOC 面板
```

放在 `features/shared/` 因为这是通用组件，不属于某个特定 feature。

### 触发入口 (首期)

在 `TaskSubagentMessages.tsx` 的 "Tool Result (N chars)" 区域，在 DetailsCollapsible 的右上角添加一个全屏按钮（`Maximize2` icon from lucide-react）。

触发位置具体为：Agent 工具卡片展开后，Tool Result 内容区域的右上角。

## Component API

### MarkdownReaderOverlay

```typescript
interface MarkdownReaderOverlayProps {
  content: string;          // Markdown 文本
  title?: string;           // 顶部标题（如 "Agent Tool Result"）
  onClose: () => void;      // 关闭回调
}
```

### 使用方式

```tsx
const [readerOpen, setReaderOpen] = useState(false);

{readerOpen && (
  <MarkdownReaderOverlay
    content={toolResultText}
    title="Agent Tool Result"
    onClose={() => setReaderOpen(false)}
  />
)}
```

## 详细设计

### 1. Overlay 层

- **渲染方式**: `createPortal(element, document.body)` — 脱离组件树，避免 z-index 层叠问题
- **Z-index**: `z-[9999]` — 与 PresentationOverlay、MermaidFullscreenOverlay 保持一致
- **定位**: `fixed inset-0` 全屏覆盖
- **背景**: `bg-gray-950` (dark mode) / `bg-white` (light mode)
- **入场动画**: `opacity-0 → opacity-100` + `scale-[0.98] → scale-100`，150ms ease-out
- **退出**: 无动画，立即卸载（与现有 overlay 一致）

### 2. 工具栏 (ReaderToolbar)

固定在顶部，不随内容滚动。

布局: `flex items-center justify-between`

**左侧**:
- 标题文本（如 "Agent Tool Result"）
- 字符数 badge（如 "26,417 chars"）

**右侧按钮组**:
- **TOC**: `List` icon，toggle TOC 面板显隐
- **字体 -**: `Minus` icon，缩小字体
- **字体 +**: `Plus` icon，放大字体
- **复制**: `Copy` icon → 点击后变 `Check` icon（1.5s），复制 Markdown 源码到剪贴板
- **关闭**: `X` icon

字体大小三档: `text-sm` (14px) → `text-base` (16px，默认) → `text-lg` (18px)

### 3. TOC 面板 (ReaderTocPanel)

- **位置**: 内容区左侧，固定宽度 240px
- **默认状态**: 展开（如果内容有 ≥ 2 个 heading）；否则隐藏 TOC 按钮
- **内容**: 通过 `extractHeadings()` 从 Markdown 文本提取标题层级
- **交互**: 点击标题 → `scrollIntoView({ behavior: 'smooth', block: 'start' })` 滚动到对应位置
- **高亮**: 当前视口内的标题高亮显示（throttled scroll listener via rAF）
- **折叠**: 点击工具栏 TOC 按钮切换显隐，带 200ms slide 动画

### 4. 主内容区 (ReaderContent)

- **渲染**: 直接复用 `<Markdown>{content}</Markdown>`
- **排版**: `max-w-4xl mx-auto` 居中，`px-8 py-6` 内边距
- **滚动**: `overflow-y-auto` 独立滚动，滚动区域 = 全屏高度 - 工具栏高度
- **代码块**: 继承现有 CodeBlock 组件的语法高亮和 Mermaid 渲染能力

### 5. 快捷键

| 快捷键 | 动作 |
|--------|------|
| `Esc` | 关闭阅读器 |
| `+` / `=` | 增大字体 |
| `-` | 减小字体 |
| `t` | Toggle TOC |

通过 `useEffect` + `keydown` listener 实现，组件卸载时清理。

### 6. 触发按钮

在 `TaskSubagentMessages.tsx` 中，每个展开的 tool result 区域添加一个 expand 按钮：

```tsx
<button
  onClick={() => setReaderContent({ content: fullResult, title: toolName })}
  className="absolute top-2 right-2 p-1 rounded hover:bg-gray-700/50 text-gray-400 hover:text-gray-200 transition-colors"
  title="全屏阅读"
>
  <Maximize2 size={14} />
</button>
```

状态提升到 ChatInterface 层级（或使用 context），这样 MarkdownReaderOverlay 在最外层渲染，不受嵌套限制。

**状态管理方案**: 新增一个轻量 context `MarkdownReaderContext`：

```typescript
interface MarkdownReaderState {
  isOpen: boolean;
  content: string;
  title: string;
}

const MarkdownReaderContext = createContext<{
  open: (content: string, title?: string) => void;
  close: () => void;
}>(...);
```

Provider 包裹在 `App` 或 `MainContent` 层级。任何子组件可以通过 `useMarkdownReader().open(content, title)` 触发阅读器。这个设计天然支持后续扩展到其他入口。

## 不做的事

- **不做** 编辑功能 — 这是只读阅读器
- **不做** 全文搜索 — 浏览器原生 Cmd+F 在全屏 overlay 中可用
- **不做** 多 tab / 分屏阅读 — 超出首期范围
- **不做** 自动触发 — 只通过用户主动点击打开
- **不做** 除 Agent Tool Result 以外的入口 — 后续按需扩展

## 复用的现有模块

| 模块 | 用途 |
|------|------|
| `Markdown.tsx` | Markdown 渲染（react-markdown + 插件） |
| `extractHeadings()` | 从 Markdown 提取 heading 层级 |
| `markdownComponents.jsx` | Markdown 组件样式 |
| `CodeBlock.tsx` | 代码块语法高亮 + Mermaid |
| `CopyButton.tsx` | 复制到剪贴板 + 反馈动画 |

## 新增文件

| 文件 | 说明 |
|------|------|
| `src/features/shared/components/MarkdownReaderOverlay.tsx` | 主 overlay（含 portal） |
| `src/features/shared/components/ReaderToolbar.tsx` | 工具栏 |
| `src/features/shared/components/ReaderTocPanel.tsx` | TOC 面板 |
| `src/features/shared/hooks/useMarkdownReader.tsx` | Context + hook |

## 修改的文件

| 文件 | 变更 |
|------|------|
| `src/features/chat/components/TaskSubagentMessages.tsx` | 添加全屏按钮到 tool result 区域 |
| `src/components/MainContent.tsx` 或 `App.tsx` | 包裹 `MarkdownReaderProvider` |
