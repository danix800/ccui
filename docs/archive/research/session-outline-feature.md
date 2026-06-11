---
kind: spec
status: accepted
owner: dingfei
created: 2026-03-13
updated: 2026-03-13
archived_from: docs/session-outline/session-outline-feature.md
---

# Session Outline 功能设计

## 概述

在长会话中，用户难以快速定位和回顾对话结构。Session Outline 将会话的关键节点提取为可导航的目录视图，类似文档的 Table of Contents，点击条目跳转到对应消息。

### 阶段规划

- **Phase 1（当前）**：线状提纲——按时间顺序排列的消息摘要列表，支持点击跳转
- **Phase 2（未来）**：树状提纲——支持 rewind/checkpoint 分支后，提纲从线状变为树状

---

## 数据源：后端 `/outline` API

通过后端 API 一步到位，解决分页场景下前端无法获取完整消息列表的问题。

### API 端点

```
GET /api/projects/:projectName/sessions/:sessionId/outline?detail=user_only
```

### Detail 级别

前端通过 `detail` query param 控制大纲粒度：

| 级别 | 值              | 包含内容                                      | 适用场景                 |
| ---- | --------------- | --------------------------------------------- | ------------------------ |
| 1    | `user_only`     | 仅用户消息                                    | 快速浏览对话结构（默认） |
| 2    | `with_reply`    | 用户消息 + 每轮 assistant 最后一条文本回复    | 了解每轮对话的结论       |
| 3    | `with_all_text` | 用户消息 + 所有 assistant 文本回复            | 详细回顾 assistant 思路  |
| 4    | `full`          | 用户消息 + 所有 assistant 消息（含 tool use） | 完整审计视图             |

每条消息只取**第一句**（截断到句号/换行/80字符），附带消息类型和时间戳。

### 数据结构

```typescript
// === 后端响应 ===
interface OutlineResponse {
  entries: OutlineEntry[];
  totalMessages: number; // 完整消息总数
  totalUserMessages: number; // 用户消息总数
  sessionId: string;
  detail: OutlineDetail;
}

type OutlineDetail = 'user_only' | 'with_reply' | 'with_all_text' | 'full';

// === 单条 Outline 条目 ===
interface OutlineEntry {
  // 核心
  id: string; // 消息 ID（对应 ConvertedMessage.id）
  content: string; // 第一句截断文本
  role: 'user' | 'assistant';
  timestamp: string; // ISO 时间戳

  // 导航
  globalIndex: number; // 在完整消息列表中的全局 index
  isLoaded?: boolean; // 前端标记：该消息是否已加载到 DOM

  // 消息类型信息
  messageType: 'text' | 'tool_use' | 'tool_result' | 'thinking';
  toolName?: string; // messageType 为 tool_use 时的工具名

  // 树状扩展预留
  parentId?: string; // 父节点（rewind 分支起点）
  branchId?: string; // 分支标识
  depth?: number; // 树深度（线状时始终为 0）
}
```

### 后端实现要点

- 在 `server/projects/claude-sessions.ts` 新增 `getSessionOutline()` 函数
- 复用现有 JSONL 解析逻辑，遍历条目提取摘要
- 复用 `messageConverter.ts` 中的用户消息过滤逻辑（跳过 command markers、system reminders 等）
- 按 `detail` 级别决定包含哪些 role/type 的条目
- 在 `server/routes/internal/projects.ts` 注册路由

### 前端实时追加

后端 API 提供历史 outline。新消息通过 WebSocket 到达时，前端直接从 `convertedMessages` 派生新条目追加到 outline，无需重新调用 API。

---

## UI：右侧浮动面板

### 推荐理由

1. **现有先例**：项目有 `FloatingTerminal` 浮动面板，可复用模式
2. **不干扰现有布局**：toggle 显示/隐藏，默认隐藏
3. **与消息同屏**：一边看 outline 一边看消息
4. **移动端适配**：改为底部抽屉或全屏 overlay，复用 `MobileSidebarOverlay` 模式

### 触发方式

- ChatInterface 顶部 outline 图标按钮
- 键盘快捷键 `Cmd+Shift+O`

### 面板内容

- 标题 + detail 级别切换下拉
- 条目列表：截断内容 + 时间戳 + 消息类型标签
- 当前可视区域对应的条目高亮
- 未加载消息条目显示不同样式（灰色/虚线）
- 点击跳转到对应消息

---

## 交互：消息导航

### 已有能力（`useChatScroll.ts`）

- `scrollToBottom()`: 滚动到底部
- `navigateUserMessages(direction)`: `Cmd+U` / `Cmd+Shift+U` 顺序遍历用户消息
- `handleScroll`: 滚动到顶部自动加载更多
- 消息 DOM 使用 `data-role` 属性，`scrollIntoView` 已被使用

### 需要新增

1. **消息 DOM id**：给 `MessageComponent` 添加 `id="msg-${message.id}"`
2. **`scrollToMessage(messageId)`**：在 `useChatScroll` 中新增，按 id 定位并 `scrollIntoView({ behavior: 'smooth', block: 'start' })`

### 跳转到未加载消息

当前分页（`useMessageLoader`）只支持向上追加加载，不支持跳转到任意 offset。

实现方案：

1. Outline 条目携带 `globalIndex`
2. 前端 `useMessageLoader` 新增 `jumpToOffset` 模式：指定 offset 加载消息块，替换当前列表
3. 渲染后自动滚动到目标消息
4. 未实现前，对未加载条目显示提示（如"在更早的历史中，点击加载"）

---

## 关键文件清单

| 文件                                                              | 改动                                         |
| ----------------------------------------------------------------- | -------------------------------------------- |
| `server/projects/claude-sessions.ts`                              | 新增 `getSessionOutline()`                   |
| `server/routes/internal/projects.ts`                              | 注册 `/outline` 路由                         |
| `shared/models/api/messages.ts`                                   | 新增 `OutlineEntryDto`、`OutlineResponseDto` |
| `src/utils/api.ts`                                                | 新增 `sessionOutline()` API 方法             |
| `src/features/chat/hooks/useChatScroll.ts`                        | 新增 `scrollToMessage()`                     |
| `src/features/chat/hooks/useMessageLoader.ts`                     | 新增 `jumpToOffset` 模式（后续）             |
| `src/features/chat/components/MessageComponent.tsx`               | 添加 `id` DOM 属性                           |
| `src/features/chat/components/ChatInterface.tsx`                  | 集成 outline 面板入口                        |
| **新文件** `src/features/chat/hooks/useSessionOutline.ts`         | Outline 数据管理 hook                        |
| **新文件** `src/features/chat/components/SessionOutlinePanel.tsx` | 浮动面板 UI 组件                             |

### 可复用的现有模式

- 用户消息过滤：`messageConverter.ts` 的 `isSkippedUserMessage()`
- 键盘导航：`useChatScroll.ts` 的 `navigateUserMessages` 使用 `[data-role="user"]`
- 浮动面板：`FloatingTerminal` 的显示/隐藏、定位
- 移动端适配：`MobileSidebarOverlay` 的 overlay 模式

---

## 树状扩展兼容性

**现有基础**：JSONL 中的 `parentUuid`/`leafUuid`、`convertSessionMessages` 的 `childMessages` 机制、`isSidechain` 标记。

**兼容性风险**：低。线状 outline 是树状的退化形式（所有节点 `depth=0`，无 `parentId`），数据结构天然兼容。Phase 2 只需将列表渲染改为 tree view，数据层无需重构。
