---
kind: plan
status: done
owner: dingfei
created: 2026-03-24
updated: 2026-03-24
archived_from: docs/plans/2026-03-23-raw-jsonl-viewer-design.md
---

# Raw JSONL Viewer 设计

> Outline 面板第三种视图模式：原始 JSONL 条目的调试展示，支持过滤、折叠展开、结构跳转。

**日期**: 2026-03-23
**分支**: feature/outline-tree
**前置设计**: `2026-03-19-raw-message-viewer-design.md`（本文档为正式实施版本）

---

## 1. 需求总结

| 需求     | 决策                                        |
| -------- | ------------------------------------------- |
| 显示范围 | 所有 JSONL 条目（含元数据），可按 type 过滤 |
| 内容展示 | 折叠式：摘要行默认折叠，点击展开完整 JSON   |
| 数据加载 | 新增 `/outline/raw` API 端点                |
| Subagent | 文件选择器切换主 JSONL / agent-\*.jsonl     |
| 跳转     | parentUuid / logicalParentUuid → 目标条目   |

## 2. 后端 API

### 2.1 新增端点

```
GET /api/projects/:projectName/sessions/:sessionId/outline/raw
```

**查询参数**：

| 参数     | 类型   | 默认值   | 说明                                        |
| -------- | ------ | -------- | ------------------------------------------- |
| `file`   | string | `'main'` | `'main'` 或 `'agent-{agentId}'`             |
| `types`  | string | (全部)   | 逗号分隔的 type 过滤，如 `'user,assistant'` |
| `offset` | number | `0`      | 分页偏移                                    |
| `limit`  | number | `200`    | 每页条数                                    |

**响应类型**：

```typescript
interface RawOutlineResponse {
  entries: RawOutlineEntry[];
  total: number; // 过滤后总条数
  totalUnfiltered: number; // 未过滤总条数
  hasMore: boolean;
  files: RawJsonlFile[]; // 可用文件列表
  currentFile: string;
  availableTypes: string[]; // 该文件中出现的所有 type 值
}

interface RawOutlineEntry {
  globalIndex: number; // JSONL 文件中的行号（0-based）
  type: string; // user, assistant, system, result, progress, etc.
  subtype?: string; // compact_boundary, etc.
  role?: string; // message.role
  uuid?: string;
  parentUuid?: string | null;
  logicalParentUuid?: string;
  timestamp?: string;
  summary: string; // 内容摘要（截断 ~120 字符）
  raw: object; // 完整原始 JSON 对象
  // 跳转辅助（后端预计算）
  parentIndex?: number; // parentUuid 对应的 globalIndex（同文件内）
  logicalParentIndex?: number; // logicalParentUuid 对应的 globalIndex
}

interface RawJsonlFile {
  id: string; // 'main' | 'agent-{agentId}'
  label: string; // '主会话' | 'Agent: {shortId}'
  entryCount: number; // 总条目数
}
```

### 2.2 实现位置

- **路由**: `server/routes/internal/projects.ts` — 在现有 `/outline` 和 `/outline/tree` 下方添加
- **业务逻辑**: `server/database/claude-sessions.ts` — 新增 `getSessionRawEntries()` 函数
- **JSONL 解析**: 复用现有 `readline` 流式解析，但不过滤元数据条目（不跳过 `queue-operation`、`result` 等）

### 2.3 摘要生成逻辑

```
type=user/assistant/system:
  → 提取 message.content 中第一个 text 块的前 120 字符
  → 若 content 为 string，直接截断
  → 若含 tool_use，显示 "[tool_use] {toolName}"
  → 若含 thinking，显示 "[thinking] {前80字符}"

type=result/progress/queue-operation 等元数据:
  → JSON.stringify 关键字段，截断到 120 字符
```

## 3. 前端组件

### 3.1 组件结构

```
src/features/chat/components/OutlineRaw/
├── RawJsonlView.tsx        # 主容器：文件选择器 + 过滤器 + 条目列表
├── RawEntryCard.tsx         # 单条目：折叠/展开卡片
├── RawFilterBar.tsx         # Type 过滤 chips
└── RawJsonViewer.tsx        # JSON 格式化展示（语法着色）
```

### 3.2 RawJsonlView（主容器）

**状态**：

- `currentFile: string` — 当前选中文件 ID
- `activeTypes: Set<string>` — 启用的 type 过滤（默认全选）
- `entries: RawOutlineEntry[]` — 当前加载的条目
- `expandedIndices: Set<number>` — 展开的条目 globalIndex 集合

**布局**：

```
┌──────────────────────────────┐
│ [main ▼] 文件选择器          │
│ [user][assistant][system]... │ ← 过滤 chips（可切换）
├──────────────────────────────┤
│ #0  user  uuid:a3f2..  10:32│ ← 折叠态摘要
│ #1  assistant  uuid:b7c..   │
│ ▼ #2  system  compact_bound │ ← 展开态
│ │ {                          │
│ │   "type": "system",        │
│ │   "subtype": "compact_..   │
│ │   ...                      │
│ │ }                          │
│ #3  assistant  ...           │
│ ... (滚动加载更多)           │
└──────────────────────────────┘
```

### 3.3 RawEntryCard（单条目卡片）

**折叠态**（单行）：

```
[#42] assistant  uuid:a3f2..  14:23:05  "Let me check the file..."
       ↑ type     ↑ short uuid  ↑ time    ↑ summary (truncated)
```

**可点击元素**：

- 整行点击 → 展开/折叠 JSON 详情
- `parentUuid` 值 → 跳转到父条目（`parentIndex`）
- `logicalParentUuid` 值 → 跳转到逻辑父条目
- `agentId` 值 → 切换文件选择器到对应 subagent

**展开态**：

- 完整 JSON 格式化展示
- `uuid`、`parentUuid`、`logicalParentUuid` 渲染为**高亮可点击链接**
- JSON key 使用不同颜色区分（简单语法着色）

### 3.4 RawFilterBar（过滤 chips）

- 根据 `availableTypes` 渲染 chip 按钮
- 点击 chip 切换该 type 的显示/隐藏
- 支持"全选"/"清空"快捷操作
- chip 颜色按 type 分类：
  - 消息类 (user/assistant/system): 蓝色系
  - 元数据类 (result/progress): 灰色系
  - 特殊类 (compact_boundary): 橙色

### 3.5 RawJsonViewer（JSON 展示）

- 纯 CSS 语法着色（不引入第三方库）
- key: 灰蓝色，string 值: 绿色，number: 橙色，null/boolean: 紫色
- 缩进 2 空格
- 长字符串值截断 + 展开按钮（>500 字符时）
- `uuid` / `parentUuid` / `logicalParentUuid` 字段值渲染为可点击链接

## 4. 跳转/导航

### 4.1 同文件内跳转

当用户点击 `parentUuid` 或 `logicalParentUuid` 链接：

1. 查找目标条目的 `globalIndex`（后端预计算在 `parentIndex` / `logicalParentIndex`）
2. 如果目标在当前已加载的条目中 → `scrollIntoView` + 高亮闪烁（黄色 flash 动画 1s）
3. 如果目标不在当前加载范围 → 重新加载包含目标的页面范围，然后滚动
4. 如果目标被 type 过滤隐藏 → 临时显示该条目（或提示用户调整过滤器）

### 4.2 跨文件跳转

当用户点击 `agentId` 相关链接：

1. 切换 `currentFile` 到 `'agent-{agentId}'`
2. 重新加载条目
3. 滚动到文件顶部

### 4.3 与消息面板联动（P2，后续实现）

- Raw 视图中点击带 `uuid` 的消息条目 → 在右侧消息面板中定位并高亮对应消息
- 通过 `uuid` → `convertedMessage.id` 映射实现

## 5. Hook 集成

在 `useSessionOutline` hook 中新增：

```typescript
// Raw 模式状态
const [rawData, setRawData] = useState<RawOutlineResponse | null>(null);
const [rawFile, setRawFile] = useState<string>('main');
const [rawTypes, setRawTypes] = useState<Set<string> | null>(null); // null = 全部
const [isRawLoading, setIsRawLoading] = useState(false);

// 获取 raw 数据
const fetchRawEntries = useCallback(
  async (file, types, offset, limit) => {
    // GET /outline/raw?file=...&types=...&offset=...&limit=...
  },
  [projectName, sessionId]
);
```

### ViewMode 扩展

```typescript
type OutlineViewMode = 'linear' | 'tree' | 'raw';
```

`SessionOutlinePanel` Tab 栏新增第三个按钮 "Raw"。

## 6. 实现优先级

| 阶段 | 内容                                           | 优先级 |
| ---- | ---------------------------------------------- | ------ |
| P0   | 单文件查看（主 JSONL）+ 折叠展开 + JSON 格式化 | 必须   |
| P0   | Type 过滤 chips                                | 必须   |
| P0   | parentUuid / logicalParentUuid 同文件跳转      | 必须   |
| P1   | 多文件选择器（subagent 切换）                  | 重要   |
| P1   | agentId 跨文件跳转                             | 重要   |
| P2   | Raw ↔ 消息面板双向联动                         | 后续   |
| P2   | 虚拟滚动优化（大文件性能）                     | 后续   |

## 7. 技术决策

| 决策                       | 理由                                |
| -------------------------- | ----------------------------------- |
| 纯 CSS JSON 着色           | 避免引入 react-json-view 等重型依赖 |
| 后端预计算 parentIndex     | 避免前端全量扫描查找跳转目标        |
| 分页加载（非虚拟滚动）     | P0 阶段简单可靠，P2 再优化          |
| raw 字段返回完整对象       | 前端无需二次请求获取详情            |
| 复用现有 readline 流式解析 | 内存高效，适配大文件                |
