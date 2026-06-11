---
kind: plan
status: done
owner: dingfei
created: 2026-03-19
updated: 2026-03-20
archived_from: docs/plans/2026-03-19-outline-tree-design.md
---

# Outline 树状审计视图设计

> 方案 B: Fork-Point 树。忠实反映 JSONL 的森林结构，支持完整审计和分支切换。

**日期**: 2026-03-19
**分支**: feature/outline-tree
**前置文档**: `docs/explorations/claude-msg-structure.md`, `docs/session-outline/session-outline-feature.md`

---

## 1. 设计目标

- **完整审计**：展示会话的全部消息，包括废弃分支、compact 段、系统消息
- **分支切换**：点击废弃分支节点 → 消息面板切换到该分支的线性视图（只读）
- **文件树形态**：折叠/展开式，segment 和 branch 为可折叠容器

---

## 2. 数据模型

### 2.1 会话的真实拓扑

一个会话的 JSONL 形成**森林**（forest）：

```
森林 = [Segment₁, Segment₂, ..., Segmentₙ]

每个 Segment 由一个 compact_boundary 开始（第一个 Segment 除外），
Segment 内部是一棵多叉树（可能因 rewind 产生多个分支）。
```

compact_boundary 的 `parentUuid=null` 造成物理断裂，`logicalParentUuid` 提供跨段逻辑引用（可能是孤儿引用）。

### 2.2 节点类型

```typescript
type OutlineNodeType =
  | 'user' // 用户消息
  | 'assistant' // 助手回复（含 text/tool_use/thinking）
  | 'system' // 系统消息（local_command 等）
  | 'compact_boundary' // compact 分界
  | 'compact_summary' // compact 摘要 (isCompactSummary)
  | 'fork_point' // 分叉点标记（虚拟节点）
  | 'branch' // 分支容器（虚拟节点，可折叠）
  | 'segment'; // 段容器（compact 分隔的物理段）

type ForkType =
  | 'rewind' // 用户主动 rewind
  | 'parallel_tools' // 并行工具调用
  | 'auto_continue' // 自动续接 (output limit)
  | 'multi_turn' // 多轮次续接
  | 'background_task' // 后台任务延迟回连
  | 'compact'; // compact 分叉
```

### 2.3 树节点 DTO

```typescript
interface OutlineTreeNode {
  id: string; // uuid（真实节点）或生成的 id（虚拟节点）
  type: OutlineNodeType;
  content: string; // 截断摘要
  timestamp?: string;

  // 树结构
  children: OutlineTreeNode[];
  depth: number;

  // 分支信息
  forkType?: ForkType;
  isActiveBranch?: boolean;
  isCollapsed?: boolean; // 默认：废弃分支折叠

  // 消息元数据（真实消息节点有）
  role?: 'user' | 'assistant';
  messageType?: 'text' | 'tool_use' | 'tool_result' | 'thinking';
  toolName?: string;
  globalIndex?: number; // JSONL 行号

  // compact 元数据
  compactMetadata?: {
    trigger: 'manual' | 'auto';
    preTokens?: number;
    logicalParentUuid?: string;
  };

  // 分支统计（branch 容器节点有）
  branchStats?: {
    messageCount: number;
    timeSpan?: string;
  };
}

interface OutlineForestResponse {
  segments: OutlineTreeNode[]; // 顶层是 segment 数组
  totalMessages: number;
  totalBranches: number;
  totalForks: number;
  sessionId: string;
  detail: OutlineDetail;
}
```

---

## 3. 后端构建算法

### 输入

原始 JSONL 文件。直接解析，不依赖 `filterActiveBranch()`（需要全量数据）。

### 5 步算法

**Step 1 — 切分 Segments**

扫描所有条目，按 `compact_boundary` 切分。第一个 Segment 没有 compact_boundary 头部。每个 Segment 记录其 compact_boundary 的元数据。

**Step 2 — 每个 Segment 内建树**

1. 过滤出有 uuid 的条目（跳过 queue-operation、last-prompt、result、file-history-snapshot）
2. 构建 `Map<uuid, entry>` 和 `Map<parentUuid, children[]>`
3. 找根节点：`parentUuid` 为 null/空/"" 的条目
4. 递归构建树

**Step 3 — 标记分叉类型**

对每个 `children.length > 1` 的节点，按 `claude-msg-structure.md` §9 的判定规则标记 ForkType：

```typescript
function classifyFork(parent, children): ForkType {
  if (children.some(c => c.subtype === 'compact_boundary'))
    return 'compact';
  if (parent is assistant tool_use
      && children has assistant && children has user tool_result)
    return 'parallel_tools';
  if (children.some(c => c.content === 'Continue from where you left off.'))
    return 'auto_continue';
  if (children.some(c => c.type === 'progress' && isLargeGap(parent, c)))
    return 'background_task';
  if (children.some(c => c.type === 'progress' && isSessionStart(c)))
    return 'multi_turn';
  return 'rewind';  // 默认
}
```

**Step 4 — 标记活跃链**

从最新叶子（时间戳最大的 user/assistant）向上回溯 parentUuid，标记路径上所有节点 `isActiveBranch = true`。

**Step 5 — 按 detail 级别过滤**

结构节点（segment、branch、compact_boundary、fork_point）始终保留。消息节点按 detail 过滤：

| detail          | 保留的消息节点                            |
| --------------- | ----------------------------------------- |
| `user_only`     | 仅 user                                   |
| `with_reply`    | user + 每轮最后一条 assistant text        |
| `with_all_text` | user + 所有 assistant text                |
| `full`          | 所有消息（含 tool_use、thinking、system） |

### 并行工具简化

`detail` < `full` 时：合并并行工具为单个 "N tools in parallel" 摘要节点。
`detail` = `full` 时：完整展示分叉结构。

### API

```
GET /api/projects/:projectName/sessions/:sessionId/outline/tree?detail=full
```

返回 `OutlineForestResponse`。保留原有线性 `/outline` 端点向后兼容。

---

## 4. Outline 面板 UI

### 4.1 渲染结构

文件树式折叠/展开，每种节点类型有对应视觉表示：

```
▼ 📦 Segment 1 (350 条)
  👤 [1] "Execute remaining tasks"
  👤 [5] "Fix the React key warning"
    ⑂ 废弃 (1 条)                                 ← 默认折叠，灰色
    ⑂ 活跃 ✓                                      ← 默认展开，绿色竖线
  👤 "Now fix the CommandMenu bug"
  ━━ compact (自动, 42k tokens) ━━

▶ 📦 Segment 2 (275 条)                            ← 旧段，默认折叠
  ━━ compact (自动, 38k tokens) ━━

▼ 📦 Segment 5 (563 条)                            ← 最新段，默认展开
  📝 "用户在开发 Claude Code UI..."
  👤 "继续实现 outline 功能"
  ...
```

### 4.2 节点渲染规则

| 节点类型           | 可折叠 | 默认状态             | 样式                   |
| ------------------ | ------ | -------------------- | ---------------------- |
| `segment`          | 是     | 最新段展开，旧段折叠 | 粗体标题               |
| `branch` (活跃)    | 是     | 展开                 | 正常颜色，左侧绿色竖线 |
| `branch` (废弃)    | 是     | 折叠                 | 灰色文字，左侧灰色竖线 |
| `compact_boundary` | 否     | —                    | 水平分隔线 + 摘要      |
| `compact_summary`  | 否     | —                    | 斜体                   |
| `user`             | 否     | —                    | 蓝色角标               |
| `assistant` (text) | 否     | —                    | 绿色角标               |
| `assistant` (tool) | 否     | —                    | 紫色 badge + 工具名    |
| `system`           | 否     | —                    | 浅灰色                 |

### 4.3 折叠策略

默认：旧 Segment 折叠，废弃分支折叠，活跃分支展开，最新 Segment 展开。提供"全部展开 / 全部折叠"按钮。

### 4.4 并行工具简化

`detail` < `full`：`🔧 3 tools in parallel (Bash, Read, Glob)` 单行摘要。
`detail` = `full`：完整展示，紫色竖线区分于用户 rewind 分叉（灰色竖线）。

---

## 5. 分支切换与消息面板联动

### 5.1 核心概念: viewingBranch

```typescript
interface ViewingBranch {
  path: string[]; // 从根到叶的 uuid 路径
  segmentIndex: number;
  isActive: boolean;
  label?: string; // e.g. "废弃分支 @14:23"
}
```

默认：活跃链路径（当前 `filterActiveBranch()` 返回的那条链）。

### 5.2 切换流程

```
用户点击 Outline 废弃分支的消息节点
  → OutlinePanel 调用 onSwitchBranch(branchPath, segmentIndex)
  → ChatInterface 更新 viewingBranch state
  → 从 sessionMessages 中按 branchPath 过滤出线性消息链
  → 消息面板渲染新链，滚动到目标消息
```

### 5.3 从 path 构建线性视图

```typescript
function buildLinearView(allMessages: RawMessage[], branchPath: string[]): RawMessage[] {
  const pathSet = new Set(branchPath);
  return allMessages.filter((msg) => {
    if (msg.id && pathSet.has(msg.id)) return true;
    if (!msg.id && msg.parentUuid && pathSet.has(msg.parentUuid)) return true;
    return false;
  });
}
```

### 5.4 跨 Segment 按需加载

新增 API：

```
GET /api/.../messages/branch?path=uuid1,uuid2,...&segmentIndex=0
```

Outline/tree API 只返回树结构和摘要，点击废弃分支时才加载该分支的完整消息。

### 5.5 分支视图 UI 指示

消息面板顶部横幅：

```
⑂ 正在查看废弃分支 (Segment 1, 分支 A)
  此分支已在 14:23 被 rewind 废弃
                                [返回活跃链]
```

非活跃分支输入框禁用，提示"切换回活跃链以继续对话"。

### 5.6 点击行为

| 点击目标              | 消息面板行为                  |
| --------------------- | ----------------------------- |
| 活跃链上的消息节点    | 滚动到该消息                  |
| 废弃分支中的消息节点  | 切换到该分支的线性视图        |
| compact_summary       | 滚动到 compact 后的第一条消息 |
| segment / branch 容器 | 展开/折叠                     |

---

## 6. 实时更新与性能

### 6.1 实时追加

新消息到达 → 检查 parentUuid → 找到树中父节点 → 追加或新增分支。compact_boundary 到达时创建新 Segment。

### 6.2 性能策略

| 场景           | 策略                                           |
| -------------- | ---------------------------------------------- |
| Outline 节点多 | 旧段折叠后节点数骤降                           |
| 树构建耗时     | 后端构建，前端只渲染                           |
| 废弃分支消息   | 按需加载（点击时请求）                         |
| detail 切换    | 后端返回 `full` 级别，前端本地过滤，无网络延迟 |

### 6.3 缓存

- 树结构按 sessionId 缓存，切换会话时清除
- 折叠状态持久化到 localStorage
- viewingBranch 不持久化（刷新回活跃链）

---

## 7. 边界情况

| 场景                          | 处理方式                                                                     |
| ----------------------------- | ---------------------------------------------------------------------------- |
| 空会话                        | "No entries"                                                                 |
| 纯线性（无分叉/compact）      | 森林退化为单 Segment 单树，与 Phase 1 视觉一致                               |
| logicalParentUuid 孤儿引用    | 分隔线显示 "来自更早的历史"                                                  |
| 同一节点被多次 rewind（N 叉） | N 个平行分支容器，按时间排序，活跃分支最后                                   |
| 并行工具调用                  | `detail` < `full` 合并，`detail` = `full` 展开（紫色竖线）                   |
| 压缩式 Rewind                 | 分隔线标注 "rewind + compact"，显示回退目标摘要                              |
| 自动续接分叉                  | `detail` < `full` 合并到线性链，`detail` = `full` 以 `⚙️ auto-continue` 显示 |
| 后台任务延迟回连              | 特殊分支类型 "后台任务回连"，可折叠                                          |
| Subagent / Sidechain          | 主树中 Agent tool_use 标注 "subagent: Explore"，不展开内部消息               |

---

## 8. 系统集成变更清单

### 后端

| 文件                                 | 变更                                                                                       |
| ------------------------------------ | ------------------------------------------------------------------------------------------ |
| `shared/models/api/messages.ts`      | 新增 `OutlineTreeNodeSchema`, `OutlineForestResponseSchema`, `OutlineNodeType`, `ForkType` |
| `server/projects/claude-sessions.ts` | 新增 `getSessionOutlineTree()`                                                             |
| `server/routes/internal/projects.ts` | 注册 `/outline/tree` 路由                                                                  |
| `server/routes/internal/projects.ts` | 注册 `/messages/branch` 路由                                                               |

### 前端

| 文件                                                   | 变更                                                   |
| ------------------------------------------------------ | ------------------------------------------------------ |
| `src/utils/api.ts`                                     | 新增 `sessionOutlineTree()`, `sessionBranchMessages()` |
| `src/features/chat/hooks/useSessionOutline.ts`         | 扩展支持树形数据、折叠状态、分支切换                   |
| `src/features/chat/components/SessionOutlinePanel.tsx` | 重构为递归树组件                                       |
| `src/features/chat/components/ChatInterface.tsx`       | 新增 `viewingBranch` state、分支横幅、输入框禁用       |
| `src/utils/messageConverter.ts`                        | 新增 `buildLinearView()`                               |

### 新增子组件

| 组件              | 职责                         |
| ----------------- | ---------------------------- |
| `OutlineTreeNode` | 递归渲染单个节点 + children  |
| `SegmentHeader`   | 段容器标题                   |
| `BranchContainer` | 分支容器（竖线、折叠、摘要） |
| `CompactDivider`  | compact 分隔线               |
| `BranchBanner`    | 非活跃分支的顶部横幅         |

### 不变

- 消息面板渲染逻辑（始终接收线性 `ConvertedMessage[]`）
- 现有线性 outline API
- `useChatScroll`
- `filterActiveBranch()`（默认活跃链场景继续使用）

---

## 实现进度与发现（2026-03-20 更新）

### 已完成

1. **后端森林构建** — `outline-tree-builder.ts`: segment 切分、树构建、fork 分类、活跃链标记
2. **API 路由** — `GET /outline/tree`，返回完整森林 + 统计
3. **前端树状组件** — `OutlineTreeNode`, `SegmentHeader`, `BranchContainer`, `CompactDivider`
4. **统计栏** — 段落/分叉点/分支/消息，固定不随滚动，i18n（en/zh-CN）
5. **分支切换** — 点击废弃分支 → 消息面板切换 + BranchBanner + 输入禁用
6. **Segment 时间戳** — SegmentHeader 显示 MM-DD HH:mm

### 修复的 Bug

1. **Segment 2 空内容** — compact 后的消息 parentUuid 指向已移除的 compact_boundary，不被视为 root。修复：parent 不在当前 segment 时视为 root
2. **Fork 过度计数** — branch 节点继承 forkType 导致重复计入。修复：排除 type=branch
3. **CompactDivider 不渲染子节点** — compact_summary 作为 root 时，其子节点（整个 segment 的消息链）丢失。修复：CompactDivider 后继续渲染 children

### 关键发现：跨 Segment 的逻辑链路

每个 `compact_boundary` 的 `logicalParentUuid` 指向上一个 segment 中的某条消息，提供跨 segment 的逻辑连接。因此：

- **活跃链可以跨 segment 一路上溯到会话最开头**
- 即使经过多次 compact，链路不会断——每次 compact_boundary 都记录了 logicalParentUuid
- **消息面板可以跨 segment 展示完整对话**：把所有 segment 的活跃链拼接，在 compact 断点处插入 `--- compact ---` 分隔线

```
Segment 1 活跃链:
  msg_001 → msg_002 → ... → msg_527 (uuid=90cdd48d)
                                ↓ logicalParentUuid
Segment 2:
  compact_boundary (logicalParentUuid=90cdd48d)
  msg_530 → msg_531 → ... → msg_613 (当前叶子)
```

这意味着"查看旧 segment 的消息"是可行的——不需要 raw message viewer，直接在消息面板中展示拼接后的完整链路即可。

### 待改进

- parallel_tools 分叉占大量空间但信息量低（后续可折叠为摘要行）
- multi_turn 分叉（progress 条目引发）也是实现细节，不是用户操作
- 消息面板跨 segment 展示完整活跃链（利用 logicalParentUuid 拼接）
- Raw Message Viewer（独立设计文档：`2026-03-19-raw-message-viewer-design.md`）
