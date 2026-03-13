# Session Outline - 探索分析报告

## 1. 数据来源分析

### 调研发现

**前端消息转换流程** (`src/utils/messageConverter.ts`)：

`convertSessionMessages()` 采用三遍算法处理原始消息：

1. 第一遍：收集所有 tool result，建立 `tool_use_id → result` 映射
2. 第二遍：处理消息，关联 tool result
3. 第三遍：将子消息（agent sidechain）分组到父 Task tool call 下

输出的 `ConvertedMessage` 关键字段：

- `id`: 格式为 `${timestamp}-${index}`，可选
- `type`: `'user' | 'assistant'`
- `content`: 已过滤和清理的消息文本
- `timestamp`: ISO 格式时间戳
- `childMessages`: tool use 的子消息数组（Phase 2 树状结构的基础）

用户消息已内置过滤逻辑（跳过 command markers、system reminders、CLI 续传提示等），outline 可以直接复用。

**JSONL 原始数据** (`server/projects/claude-sessions.ts`)：

JSONL 条目中确实存在 `type: 'summary'` 字段（Lines 264-295），但它是**会话级摘要**（用于会话列表展示），不是消息级摘要。每条 JSONL 条目包含 `uuid`、`parentUuid`、`leafUuid` 等字段，可用于未来树状结构。

**后端分页 API** (`server/routes/internal/projects.ts` Lines 71-87)：

```
GET /api/projects/:projectName/sessions/:sessionId/messages?limit={limit}&offset={offset}
```

返回结构：

```typescript
{
  messages: ClaudeProviderSessionEntry[];
  total: number;      // 总消息数
  hasMore: boolean;   // 是否还有更多
  offset: number;
  limit: number;
}
```

分页采用**反向索引**：从最新消息开始加载，每页 100 条。

### 结论：推荐混合方案

| 维度             | 纯前端方案         | 后端 API 方案  | **推荐：混合方案**   |
| ---------------- | ------------------ | -------------- | -------------------- |
| 短会话 (<100 条) | 完美               | 不必要         | 前端提取             |
| 长会话 (100+ 条) | 只能显示已加载部分 | 完整           | 后端提供完整 outline |
| 实时更新         | 自然支持           | 需要 WebSocket | 前端追加新条目       |
| 后端改动         | 零                 | 新增端点       | 新增一个轻量端点     |

**推荐实现路径**：

- **Phase 1a**：纯前端方案，从已加载的 `convertedMessages` 中提取 `type === 'user'` 的消息构建 outline。这覆盖了大部分使用场景（会话 <100 条消息）。
- **Phase 1b**：新增后端端点 `GET /api/projects/:projectName/sessions/:sessionId/outline`，只返回用户消息摘要列表（无需加载完整消息体），解决长会话场景。

后端端点实现思路：在 `claude-sessions.ts` 的 JSONL 解析中，只提取 `role === 'user'` 的条目，返回 `{ id, content (截断), timestamp, index }` 数组。

---

## 2. UI 形态分析

### 现有布局结构

```
AppContent
├── Sidebar (左侧, 可折叠)
│   ├── SidebarHeader
│   ├── ProjectsList (项目+会话列表)
│   └── SearchFilter
├── MainContent (中/右区域)
│   ├── TabNavigation (Chat/Files/Git/Tasks)
│   └── ContentPanels
│       ├── Chat: ChatInterface 或 SplitSessionView
│       ├── Files: FileTree
│       ├── Git: GitPanel
│       └── Tasks: TaskList
└── ModalsAndOverlays
```

ChatInterface 内部：

- 消息滚动区域 (`scrollContainerRef`, `flex-1 overflow-y-auto`)
- 底部输入区域 (`flex-shrink-0`)
- 无虚拟化，所有消息直接渲染到 DOM

### 候选位置评估

| 位置                | 优点                       | 缺点                             | 适合度 |
| ------------------- | -------------------------- | -------------------------------- | ------ |
| **右侧浮动面板**    | 不影响现有布局；可独立开关 | 窄屏下遮挡内容                   | ★★★★★  |
| 左侧 sidebar 新区段 | 与会话列表整合             | sidebar 已有较多内容；上下文切换 | ★★★    |
| 消息区顶部折叠区    | 位置直觉                   | 占用消息阅读空间                 | ★★     |
| Tab 新标签页        | 实现简单                   | 与消息视图分离，无法同时查看     | ★★     |

### 推荐：右侧浮动面板

理由：

1. **现有先例**：项目已有 `FloatingTerminal` 浮动面板模式，可复用模式
2. **不干扰现有布局**：通过 toggle 按钮显示/隐藏，默认隐藏
3. **与消息同屏**：用户可以一边看 outline 一边看消息
4. **移动端适配**：移动端改为底部抽屉（bottom sheet）或全屏 overlay，复用 `MobileSidebarOverlay` 模式

触发方式：

- 在 ChatInterface 顶部或输入框旁添加一个 outline 图标按钮
- 键盘快捷键（如 `Cmd+Shift+O`）

面板内容：

- 标题："Session Outline"
- 用户消息列表，每条显示截断内容 + 时间戳
- 当前可视区域对应的条目高亮
- 点击条目跳转到对应消息

---

## 3. 交互机制分析

### 现有滚动机制 (`src/features/chat/hooks/useChatScroll.ts`)

已有能力：

- `scrollToBottom()`: 滚动到底部
- `navigateUserMessages(direction)`: Cmd+U / Cmd+Shift+U 在用户消息间导航
- `handleScroll`: 滚动到顶部时自动加载更多消息
- 消息 DOM 使用 `data-role="user"` 属性，`scrollIntoView({ behavior: 'smooth', block: 'start' })` 已被使用

**缺失能力**：没有"跳转到指定消息 ID"的函数。`navigateUserMessages` 是**顺序遍历**所有 `[data-role="user"]` 元素，不支持按 ID 定位。

### 消息 DOM 标识

- `data-role` 属性：所有消息都有（`"user"`, `"assistant"` 等）
- Tool result 有 `id="tool-result-${toolId}"`
- **消息没有稳定的 DOM id**：key 是 `message.id || msg-${index}`，但未作为 DOM attribute

### 跳转到未加载消息的可行性

分页机制：前端通过 `offset` 控制加载位置（`useMessageLoader.ts` Line 86）。当前只支持**向上加载更多**（滚动到顶部触发），不支持**跳转到任意 offset**。

要实现跳转到未加载消息，需要：

1. 知道目标消息在完整消息列表中的 index
2. 计算对应的 offset
3. 加载该 offset 附近的消息块
4. 渲染后滚动到目标消息

这需要修改 `useMessageLoader` 支持"跳转式加载"（指定 offset 加载，而不是从当前 offset 追加）。

### 推荐交互方案

**Phase 1（已加载消息内导航）**：

1. 给每个消息 DOM 添加 `id="msg-${message.id}"` 属性
2. 在 `useChatScroll` 中新增 `scrollToMessage(messageId)` 函数
3. Outline 面板点击条目 → 调用 `scrollToMessage` → `element.scrollIntoView({ behavior: 'smooth', block: 'start' })`
4. 如果目标消息未加载，显示"该消息在更早的历史中"提示

**Phase 1b（跳转到未加载消息）**：

1. 后端 outline API 返回每条消息的 `globalIndex`
2. 前端 `loadSessionMessages` 新增 `jumpToOffset` 模式
3. 加载目标 offset 附近的消息，替换当前消息列表
4. 渲染后定位到目标消息

**实时更新**：

- 新消息通过 WebSocket 到达时，`useMessageProcessor` 已将其追加到 `sessionMessages`
- Outline 从 `convertedMessages` 派生（`useMemo`），自然响应变化
- 无需额外机制

---

## 4. 现有代码基础

### 消息数据流

```
JSONL 文件
  → server/projects/claude-sessions.ts (parseJsonlSessions)
  → API Response (SessionMessageDto[])
  → src/utils/api.ts (fetch)
  → useMessageLoader (分页控制)
  → useSessionMessages.sessionMessages (RawMessage[])
  → convertSessionMessages() (useMemo)
  → useSessionMessages.convertedMessages (ConvertedMessage[])
  → ChatInterface (渲染)
  → MessageComponent (单条消息)
```

### 关键文件清单

| 文件                                                | 作用         | Outline 需修改                               |
| --------------------------------------------------- | ------------ | -------------------------------------------- |
| `src/utils/messageConverter.ts`                     | 消息转换     | 不需要（数据已足够）                         |
| `src/features/chat/hooks/useChatScroll.ts`          | 滚动控制     | **需要**：新增 `scrollToMessage`             |
| `src/features/chat/hooks/useSessionMessages.ts`     | 消息状态管理 | 可能需要：暴露 outline 派生数据              |
| `src/features/chat/hooks/useMessageLoader.ts`       | 分页加载     | Phase 1b：支持 jump-to-offset                |
| `src/features/chat/components/ChatInterface.tsx`    | 主聊天界面   | **需要**：添加 outline 面板入口、消息 DOM id |
| `src/features/chat/components/MessageComponent.tsx` | 消息渲染     | **需要**：添加 `id` DOM 属性                 |
| `server/routes/internal/projects.ts`                | 后端路由     | Phase 1b：新增 outline 端点                  |
| `server/projects/claude-sessions.ts`                | JSONL 解析   | Phase 1b：新增 outline 数据提取              |
| `shared/models/api/messages.ts`                     | DTO 类型     | Phase 1b：新增 OutlineEntryDto               |

### 可复用的现有模式

1. **用户消息过滤逻辑**：`messageConverter.ts` 的 `isSkippedUserMessage()` 可复用
2. **键盘导航**：`useChatScroll.ts` 的 `navigateUserMessages` 使用 `[data-role="user"]` 查询，可参考
3. **浮动面板**：`FloatingTerminal` 组件的显示/隐藏、定位模式
4. **移动端适配**：`MobileSidebarOverlay` 的 overlay 模式

---

## 5. 数据结构设计

### 验证和完善 OutlineEntry 接口

基于代码调研，对 feature 文档中的接口做如下调整：

```typescript
interface OutlineEntry {
  // === 核心字段 ===
  id: string; // 消息 ID（对应 ConvertedMessage.id）
  userMessage: string; // 用户消息原文截断（建议 80 字符）
  timestamp: string; // ISO 时间戳

  // === 导航字段 ===
  messageIndex: number; // 在 convertedMessages 数组中的 index
  globalIndex?: number; // 在完整消息列表中的全局 index（后端提供）
  isLoaded: boolean; // 该消息是否已在前端加载

  // === 可选摘要 ===
  assistantSummary?: string; // assistant 回复摘要（Phase 2 可由 LLM 生成）

  // === 树状扩展预留 ===
  parentId?: string; // 父节点（rewind 分支起点）
  branchId?: string; // 分支标识
  depth?: number; // 树深度（线状时始终为 0）
}
```

### 变更说明

| 字段           | 变更     | 原因                                                |
| -------------- | -------- | --------------------------------------------------- |
| `isLoaded`     | **新增** | 区分已加载/未加载消息，UI 可显示不同样式            |
| `globalIndex`  | **新增** | 后端提供，用于 jump-to-offset 计算                  |
| `depth`        | **新增** | 为树状渲染预留，线状阶段固定为 0                    |
| `messageIndex` | 语义调整 | 明确为 `convertedMessages` 中的 index，非 DOM index |

### 前端 Outline 生成函数

```typescript
function buildOutline(
  convertedMessages: ConvertedMessage[],
  totalMessages: number,
  loadedOffset: number
): OutlineEntry[] {
  return convertedMessages
    .map((msg, index) => ({ msg, index }))
    .filter(({ msg }) => msg.type === 'user')
    .map(({ msg, index }) => ({
      id: msg.id || `msg-${index}`,
      userMessage: truncate(msg.content, 80),
      timestamp: msg.timestamp || '',
      messageIndex: index,
      globalIndex: undefined, // 前端方案不可知
      isLoaded: true,
    }));
}
```

### 后端 Outline API 响应

```typescript
interface OutlineResponse {
  entries: OutlineEntry[]; // 完整的 outline 条目列表
  totalUserMessages: number; // 总用户消息数
  sessionId: string;
}
```

### 树状扩展兼容性评估

**现有基础**：

- JSONL 中的 `parentUuid` / `leafUuid` 字段为树状结构提供了数据基础
- `convertSessionMessages` 的 `childMessages` 机制（agent sidechain 分组）是树状的雏形
- `isSidechain` 标记已用于标识非主干消息

**预留字段的使用场景**：

- `parentId`: 当用户执行 rewind 时，新分支的第一条消息的 `parentId` 指向 rewind 前的最后一条用户消息
- `branchId`: 同一 parentId 下的不同分支用不同 branchId 区分
- `depth`: 用于缩进渲染，支持多级分支

**兼容性风险**：低。线状 outline 是树状的退化形式（所有节点 `depth=0`，无 `parentId`），数据结构天然兼容。

---

## 6. 推荐实现方案总结

### Phase 1: 线状 Outline（前端方案）

**范围**：从已加载消息中提取 outline，右侧浮动面板展示，点击跳转到已加载消息。

**关键步骤**：

1. 创建 `useSessionOutline` hook，从 `convertedMessages` 派生 outline 数据
2. 给 `MessageComponent` 添加 `id="msg-${message.id}"` DOM 属性
3. 在 `useChatScroll` 中新增 `scrollToMessage(messageId)` 函数
4. 创建 `SessionOutlinePanel` 浮动面板组件
5. 在 `ChatInterface` 中添加 outline toggle 按钮和面板
6. 添加键盘快捷键 `Cmd+Shift+O`

**预计改动**：~4-5 个文件，新增 2 个文件（hook + 面板组件）

### Phase 1b: 长会话支持（后端 API）

**范围**：新增后端端点返回完整 outline，支持跳转到未加载消息。

**关键步骤**：

1. 在 `claude-sessions.ts` 新增 `getSessionOutline()` 函数
2. 在 `projects.ts` 路由中注册 `/sessions/:sessionId/outline` 端点
3. 前端 `useSessionOutline` 在会话加载时调用后端 API
4. `useMessageLoader` 支持 `jumpToOffset` 模式
5. Outline 面板对未加载条目显示不同样式，点击触发加载+跳转

### Phase 2: 树状 Outline（未来）

依赖 rewind/checkpoint 功能实现后，利用预留的 `parentId`/`branchId`/`depth` 字段，将线状列表渲染为可折叠的树形结构。数据结构已兼容，UI 需要改为 tree view 组件。
