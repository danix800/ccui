---
kind: plan
status: done
owner: dingfei
created: 2026-03-20
updated: 2026-03-20
archived_from: docs/plans/2026-03-19-raw-message-viewer-design.md
---

# Raw Message Viewer 设计

> 调试辅助功能：在界面上直接查看原始 JSONL 消息，与 Outline 树和消息面板对照分析。

**日期**: 2026-03-19
**分支**: feature/outline-tree（后续独立分支实现）
**优先级**: 低（调试辅助，非核心功能）
**前置**: Outline 树状视图基本稳定后再实施

---

## 1. 动机

开发 Outline 树和消息面板时，需要对比原始 JSONL 数据来验证：

- Segment 切分是否正确
- Fork 分类是否准确
- 活跃链标记是否正确
- 分支切换后消息过滤是否完整

目前只能手动用文本编辑器打开 JSONL 文件格式化后对比，效率低且无法联动。

## 2. 核心设计

### 2.1 入口

Outline 面板顶部增加 `Raw` 按钮（与 `List` / `Tree` 同级），点击后左侧消息区切换为原始消息查看器。

```
目录  [List] [Tree] [Raw]
```

### 2.2 多文件 Tab

一个会话可能涉及多个 JSONL 文件：

```
[ main-agent.jsonl ] [ subagent-explore-abc.jsonl ] [ subagent-plan-def.jsonl ]
```

- 主 agent 的 JSONL 始终为第一个 tab
- Subagent 的 JSONL 按启动时间排序
- Tab 标签显示：agent 类型 + 短 ID（如 `Explore-a3f8`）

### 2.3 消息渲染

每条 JSONL 条目渲染为一个卡片：

```
┌─────────────────────────────────────────────────┐
│ #42  assistant  tool_use         14:23:05       │
│ uuid: abc-123  parentUuid: def-456              │
│─────────────────────────────────────────────────│
│ {                                               │
│   "role": "assistant",                          │
│   "content": [                                  │
│     { "type": "tool_use", "name": "Bash", ... } │
│   ]                                             │
│ }                                               │
└─────────────────────────────────────────────────┘
```

- 头部：全局行号、type、subtype/messageType、时间戳
- 元数据行：uuid、parentUuid（可点击跳转到父消息）
- 正文：格式化 JSON，语法高亮
- 折叠：默认折叠 content，点击展开

### 2.4 跨文件联动

主 agent 中的 `Agent tool_use`（`toolName: "Agent"`）条目：

- 解析 `agentId` 字段
- 渲染为可点击链接："→ subagent: Explore-a3f8"
- 点击后切换到对应 subagent tab 并滚动到顶部

### 2.5 与 Outline 联动

- Outline 树中点击节点 → Raw 视图中对应条目高亮并滚动到可见区
- Raw 视图中点击条目 → Outline 树中对应节点高亮
- 通过 `globalIndex` 或 `uuid` 关联

## 3. 后端 API

```
GET /api/projects/:projectName/sessions/:sessionId/raw-messages
  ?file=main           # 或 subagent-{agentId}
  &offset=0
  &limit=100

Response:
{
  files: [
    { id: "main", label: "main-agent", entryCount: 1005 },
    { id: "sub-abc123", label: "Explore-a3f8", entryCount: 230 }
  ],
  entries: [
    { globalIndex: 0, raw: "{ ... }", type: "user", uuid: "...", parentUuid: "...", timestamp: "..." }
  ],
  total: 1005,
  offset: 0
}
```

分页加载：JSONL 文件可能很大（数千行），需要虚拟滚动或分页。

## 4. 前端组件

| 组件               | 职责                                    |
| ------------------ | --------------------------------------- |
| `RawMessageViewer` | 顶层容器，管理 tab 切换和文件列表       |
| `RawMessageTab`    | 单个文件的消息列表（虚拟滚动）          |
| `RawMessageCard`   | 单条 JSONL 条目的渲染卡片               |
| `JsonBlock`        | 格式化 JSON 展示（折叠/展开、语法高亮） |

## 5. 实现优先级

1. **P0**: 单文件查看（当前会话的主 JSONL，无 tab）
2. **P1**: 多文件 tab（主 agent + subagent）
3. **P2**: Outline ↔ Raw 双向联动高亮
4. **P3**: 跨文件 subagent 跳转

P0 即可满足基本调试需求，后续按需推进。
