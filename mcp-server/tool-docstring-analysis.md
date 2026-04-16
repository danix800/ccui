# MCP Tool Docstring Token Analysis

Token 计数方法：以字符数 ÷ 4 估算（英文 ~4 chars/token 的行业惯例）。
"精简估计"：在不丢失信息的前提下，删除冗余说明、合并重复短语、缩短示例。

**汇总：当前总计 ~6 533 tokens → 精简后 ~2 089 tokens（节省约 68%）**

---

## 会话管理

| 工具 | 说明 | 当前 tokens | 精简估计 | 已废弃 | 优化后 tokens | 状态 |
|------|------|:-----------:|:--------:|:------:|:-------------:|------|
| `list_projects` | 列出所有项目（名称、路径、会话数） | 25 | 12 | 否 | | |
| `add_project` | 注册新项目路径 | 38 | 18 | 否 | | |
| `delete_project` | 删除项目（可选 force） | 47 | 22 | 否 | | |
| `list_sessions` | 列出指定项目的所有会话 | 28 | 15 | 否 | | |
| `get_active_sessions` | 获取所有活跃会话 | 28 | 12 | 否 | | |
| `create_session` | 创建新会话并发送初始消息 | 578 | 100 | 否 | **215** | 已优化 |
| `send_message` | 向已有会话发送消息 | 106 | 40 | 否 | | |
| `get_session_messages` | 获取会话的最近消息 | 55 | 25 | 否 | | |
| `get_session_by_request` | 通过 request_id 查询会话状态 | 44 | 20 | 否 | | |
| `abort_session` | 中止正在运行的会话 | 23 | 12 | 否 | | |
| `delete_session` | 删除会话 | 37 | 18 | 否 | | |
| `set_session_summary` | 为会话设置摘要 | 88 | 35 | 否 | | 已删除 |

**说明：**
- `create_session` 是最大的开销（578 tokens），原因是内嵌了完整的 parent session callback 代码示例和详细的 Example 块。精简后保留 callback 模式的一句话说明 + 参数表，可压缩至 ~100 tokens。

---

## 权限管理

| 工具 | 说明 | 当前 tokens | 精简估计 | 已废弃 | 优化后 tokens | 状态 |
|------|------|:-----------:|:--------:|:------:|:-------------:|------|
| `get_pending_permissions` | 获取待审批的权限请求 | 100 | 45 | 否 | | 已删除 |
| `respond_to_permission` | 批准或拒绝权限请求 | 71 | 35 | 否 | | 已删除 |

**说明：**
- `get_pending_permissions` 在 docstring 中逐字段列举返回值结构（request_id / session_id / tool_name / tool_input / timestamp），这部分可改为"返回权限请求列表，含 request_id、session_id、tool_name、tool_input、timestamp"一行。

---

## 已废弃工具

| 工具 | 说明 | 当前 tokens | 精简估计 | 已废弃 | 优化后 tokens | 状态 |
|------|------|:-----------:|:--------:|:------:|:-------------:|------|
| `report_to_master` | 向 AI Master 上报问题/进度（callback 模式已替代） | 387 | 60 | **是** | | 已删除 |
| `send_to_ai_master` | 向 AI Master 发消息（callback 模式已替代） | 288 | 50 | **是** | | 已删除 |
| `get_pending_reports` | 轮询子会话消息（callback 模式已替代） | 116 | 40 | **是** | | 已删除 |
| `mark_report_handled` | 标记消息已处理（callback 模式已替代） | 103 | 40 | **是** | | 已删除 |
| `get_message_stats` | 消息队列统计（callback 模式已替代） | 58 | 30 | **是** | | 已删除 |

**说明：**
- 所有废弃工具的 docstring 都包含一段完整的"**[DEPRECATED]**"说明块，解释了替代方案和原因（约占每个工具 50–70% 的 tokens）。
- 这 5 个工具当前共占 **952 tokens**；若直接移除废弃工具，则节省全部；若保留但精简 docstring，可降至 ~220 tokens。

---

## 编排任务

| 工具 | 说明 | 当前 tokens | 精简估计 | 已废弃 | 优化后 tokens | 状态 |
|------|------|:-----------:|:--------:|:------:|:-------------:|------|
| `create_orchestration_task` | 创建编排任务（支持父子任务、依赖、优先级） | 131 | 55 | 否 | | 已删除 |
| `update_orchestration_task` | 更新任务状态 | 81 | 40 | 否 | | 已删除 |
| `list_orchestration_tasks` | 列出编排任务（可按状态、阶段过滤） | 60 | 30 | 否 | | 已删除 |
| `get_ready_tasks` | 获取依赖已满足、可执行的任务 | 33 | 18 | 否 | | 已删除 |
| `get_orchestration_stats` | 获取编排任务统计信息 | 10 | 8 | 否 | | 已删除 |

---

## 归档会话

| 工具 | 说明 | 当前 tokens | 精简估计 | 已废弃 | 优化后 tokens | 状态 |
|------|------|:-----------:|:--------:|:------:|:-------------:|------|
| `list_archived_sessions` | 列出已归档会话 | 50 | 25 | 否 | | 已删除 |
| `get_archived_session` | 获取归档会话详情和消息 | 46 | 25 | 否 | | 已删除 |
| `search_archives` | 全文搜索归档会话消息 | 44 | 22 | 否 | | 已删除 |
| `delete_archived_session` | 永久删除归档会话 | 35 | 18 | 否 | | 已删除 |

---

## 笔记本

| 工具 | 说明 | 当前 tokens | 精简估计 | 已废弃 | 优化后 tokens | 状态 |
|------|------|:-----------:|:--------:|:------:|:-------------:|------|
| `list_notebooks` | 列出所有笔记本 | 28 | 14 | 否 | | |
| `get_notebook` | 获取笔记本完整内容 | 27 | 15 | 否 | | |
| `create_notebook` | 创建新笔记本 | 40 | 20 | 否 | | |
| `update_notebook` | 更新笔记本标题/内容 | 62 | 28 | 否 | | |
| `delete_notebook` | 删除笔记本 | 24 | 12 | 否 | | |

---

## 媒体生成

| 工具 | 说明 | 当前 tokens | 精简估计 | 已废弃 | 优化后 tokens | 状态 |
|------|------|:-----------:|:--------:|:------:|:-------------:|------|
| `generate_image` | 生成图片（支持 wan2.6-t2i、wan2.1-t2i、flux-schnell） | 111 | 50 | 否 | | |
| `generate_video` | 生成视频（支持 wan2.6-t2v、wan2.6-i2v、kling-v3-t2v） | 135 | 55 | 否 | | |

---

## Harness（PGE 工作流）

| 工具 | 说明 | 当前 tokens | 精简估计 | 已废弃 | 优化后 tokens | 状态 |
|------|------|:-----------:|:--------:|:------:|:-------------:|------|
| `create_feature_list` | 创建功能清单（Planner 用，追踪实现进度） | 177 | 60 | 否 | | |
| `update_feature` | 更新功能条目状态 | 107 | 40 | 否 | | |
| `get_feature_list` | 获取会话的功能清单 | 74 | 30 | 否 | | |
| `get_feature_stats` | 获取功能清单统计（各状态数量） | 62 | 25 | 否 | | |
| `submit_completion` | Generator 提交完成报告 | 107 | 40 | 否 | | |
| `submit_evaluation` | Evaluator 提交评估报告 | 106 | 40 | 否 | | |
| `get_report` | 获取会话的 completion/evaluation 报告 | 50 | 25 | 否 | | |
| `query_observability` | 查询外部可观测数据（logs/metrics/events） | 116 | 45 | 否 | | |

**说明：**
- `create_feature_list` 的 session_id 参数说明特别长（解释"这是 Planner 自己的 ID，不是 Generator 的 ID"），占 ~50 tokens，但这个注意事项对正确使用很关键，仅能适度精简。

---

## 知识库

| 工具 | 说明 | 当前 tokens | 精简估计 | 已废弃 | 优化后 tokens | 状态 |
|------|------|:-----------:|:--------:|:------:|:-------------:|------|
| `save_knowledge` | 保存知识条目（pattern/decision/gotcha/preference/fact） | **1 080** | **200** | 否 | **412** | 已优化 |
| `query_knowledge` | 全文搜索知识库 | 289 | 70 | 否 | | |
| `get_knowledge` | 按 ID 获取知识条目完整内容 | 76 | 30 | 否 | | |
| `list_knowledge` | 分页浏览知识条目 | 135 | 50 | 否 | | |
| `link_knowledge` | 管理知识生命周期（supersede/deprecate/contest） | 213 | 70 | 否 | | |
| `reinforce_knowledge` | 提升知识条目置信度 | 107 | 40 | 否 | | |
| `cleanup_knowledge` | 清理陈旧/低置信度条目 | 137 | 55 | 否 | | |
| `delete_knowledge` | 软删除知识条目 | 110 | 40 | 否 | | |
| `knowledge_metrics` | 获取知识库详细统计指标 | 86 | 30 | 否 | | |

**说明：**
- `save_knowledge` 是整个 MCP 服务器**最大的单个工具**（1 080 tokens），原因是对 5 个 category 各写了多行解释 + vs 对比 + 使用时机，共约 2 700 字符。
  精简方案：将每个 category 压缩为一行"名称: 何时用"，并删除 vs 对比句，可降至 ~200 tokens，节省 **81%**。
- `query_knowledge` 289 tokens 中包含冗余的使用提示，可精简为 ~70 tokens。

---

## 考古（Knowledge Archaeology）

| 工具 | 说明 | 当前 tokens | 精简估计 | 已废弃 | 优化后 tokens | 状态 |
|------|------|:-----------:|:--------:|:------:|:-------------:|------|
| `archaeology_get_pending_sessions` | 获取待处理的会话（用于知识提取） | 92 | 35 | 否 | | |
| `archaeology_get_unprocessed_messages` | 获取会话中未处理的消息 | 132 | 50 | 否 | | |
| `archaeology_mark_processed` | 标记会话消息已处理并记录进度 | 140 | 55 | 否 | | |

---

## 汇总统计

| 分类 | 工具数 | 当前 tokens | 精简后 tokens | 节省 |
|------|:------:|:-----------:|:-------------:|:----:|
| 会话管理 | 12 | 1 097 | 377 | 66% |
| 权限管理 | ~~2~~ 0 | 171 | 80 | 53% |
| 已废弃工具 | 5 | 952 | 220 | 77% |
| 编排任务 | 5 | 315 | 151 | 52% |
| 归档会话 | ~~4~~ 0 | 175 | 90 | 49% |
| 笔记本 | 5 | 181 | 89 | 51% |
| 媒体生成 | 2 | 246 | 105 | 57% |
| Harness | 8 | 799 | 305 | 62% |
| 知识库 | 9 | 2 233 | 585 | 74% |
| 考古 | 3 | 364 | 140 | 62% |
| **合计** | **55** | **6 533** | **2 142** | **~67%** |

### 最高优先级精简目标

1. **`save_knowledge`** — 1 080 → 200 tokens（节省 880 tokens，单个最大收益）
2. **`create_session`** — 578 → 100 tokens（节省 478 tokens）
3. **已废弃工具组** — 952 → 220 tokens（节省 732 tokens；若直接移除则节省全部）
4. **`query_knowledge`** — 289 → 70 tokens（节省 219 tokens）
5. **`report_to_master`** — 387 → 60 tokens（节省 327 tokens）
