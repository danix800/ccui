---
kind: spec
status: accepted
owner: dingfei
created: 2026-04-16
updated: 2026-04-16
archived_from: mcp-server/tool-docstring-analysis.md
---

# MCP Tool Docstring Token Analysis

Token 计数方法：以字符数 ÷ 4 估算（英文 ~4 chars/token 的行业惯例）。

---

## 会话管理

| 工具 | 说明 | 原始 tokens | 优化后 tokens | 已废弃 | 状态 |
|------|------|:-----------:|:-------------:|:------:|------|
| `list_projects` | 列出所有项目（名称、路径、会话数） | 25 | 27 | 否 | 已优化 |
| `add_project` | 注册新项目路径 | 38 | 40 | 否 | 已优化 |
| `delete_project` | 删除项目（可选 force） | 47 | 49 | 否 | 已优化 |
| `list_sessions` | 列出指定项目的所有会话 | 28 | 30 | 否 | 已优化 |
| `get_active_sessions` | 获取所有活跃会话 | 28 | 30 | 否 | 已优化 |
| `create_session` | 创建新会话并发送初始消息 | 578 | **215** | 否 | 已优化 |
| `send_message` | 向已有会话发送消息 | 106 | **66** | 否 | 已优化 |
| `get_session_messages` | 获取会话的最近消息 | 55 | 57 | 否 | 已优化 |
| `get_session_by_request` | 通过 request_id 查询会话状态 | 44 | 46 | 否 | 已优化 |
| `abort_session` | 中止正在运行的会话 | 23 | 25 | 否 | 已优化 |
| `delete_session` | 删除会话 | 37 | 39 | 否 | 已优化 |
| `set_session_summary` | 为会话设置摘要 | 88 | — | 否 | 已删除 |

---

## 权限管理

| 工具 | 说明 | 原始 tokens | 优化后 tokens | 已废弃 | 状态 |
|------|------|:-----------:|:-------------:|:------:|------|
| `get_pending_permissions` | 获取待审批的权限请求 | 100 | — | 否 | 已删除 |
| `respond_to_permission` | 批准或拒绝权限请求 | 71 | — | 否 | 已删除 |

---

## 已废弃工具

| 工具 | 说明 | 原始 tokens | 优化后 tokens | 已废弃 | 状态 |
|------|------|:-----------:|:-------------:|:------:|------|
| `report_to_master` | 向 AI Master 上报问题/进度 | 387 | — | **是** | 已删除 |
| `send_to_ai_master` | 向 AI Master 发消息 | 288 | — | **是** | 已删除 |
| `get_pending_reports` | 轮询子会话消息 | 116 | — | **是** | 已删除 |
| `mark_report_handled` | 标记消息已处理 | 103 | — | **是** | 已删除 |
| `get_message_stats` | 消息队列统计 | 58 | — | **是** | 已删除 |

---

## 编排任务

| 工具 | 说明 | 原始 tokens | 优化后 tokens | 已废弃 | 状态 |
|------|------|:-----------:|:-------------:|:------:|------|
| `create_orchestration_task` | 创建编排任务 | 131 | — | 否 | 已删除 |
| `update_orchestration_task` | 更新任务状态 | 81 | — | 否 | 已删除 |
| `list_orchestration_tasks` | 列出编排任务 | 60 | — | 否 | 已删除 |
| `get_ready_tasks` | 获取可执行的任务 | 33 | — | 否 | 已删除 |
| `get_orchestration_stats` | 获取编排任务统计 | 10 | — | 否 | 已删除 |

---

## 归档会话

| 工具 | 说明 | 原始 tokens | 优化后 tokens | 已废弃 | 状态 |
|------|------|:-----------:|:-------------:|:------:|------|
| `list_archived_sessions` | 列出已归档会话 | 50 | — | 否 | 已删除 |
| `get_archived_session` | 获取归档会话详情 | 46 | — | 否 | 已删除 |
| `search_archives` | 全文搜索归档消息 | 44 | — | 否 | 已删除 |
| `delete_archived_session` | 永久删除归档会话 | 35 | — | 否 | 已删除 |

---

## 笔记本

| 工具 | 说明 | 原始 tokens | 优化后 tokens | 已废弃 | 状态 |
|------|------|:-----------:|:-------------:|:------:|------|
| `list_notebooks` | 列出所有笔记本 | 28 | 28 | 否 | 无变化 |
| `get_notebook` | 获取笔记本完整内容 | 27 | 27 | 否 | 无变化 |
| `create_notebook` | 创建新笔记本 | 40 | 40 | 否 | 无变化 |
| `update_notebook` | 更新笔记本标题/内容 | 62 | 62 | 否 | 无变化 |
| `delete_notebook` | 删除笔记本 | 24 | 24 | 否 | 无变化 |

---

## 媒体生成

| 工具 | 说明 | 原始 tokens | 优化后 tokens | 已废弃 | 状态 |
|------|------|:-----------:|:-------------:|:------:|------|
| `generate_image` | 生成图片 | 111 | 111 | 否 | 无变化 |
| `generate_video` | 生成视频 | 135 | 135 | 否 | 无变化 |

---

## Harness（PGE 工作流）

| 工具 | 说明 | 原始 tokens | 优化后 tokens | 已废弃 | 状态 |
|------|------|:-----------:|:-------------:|:------:|------|
| `create_feature_list` | 创建功能清单 | 177 | **100** | 否 | 已优化 |
| `update_feature` | 更新功能条目状态 | 107 | **76** | 否 | 已优化 |
| `get_feature_list` | 获取会话的功能清单 | 74 | **56** | 否 | 已优化 |
| `get_feature_stats` | 获取功能清单统计 | 62 | **40** | 否 | 已优化 |
| `submit_completion` | Generator 提交完成报告 | 107 | **70** | 否 | 已优化 |
| `submit_evaluation` | Evaluator 提交评估报告 | 106 | **100** | 否 | 已优化 |
| `get_report` | 获取 completion/evaluation 报告 | 50 | **40** | 否 | 已优化 |
| `query_observability` | 查询外部可观测数据 | 116 | **72** | 否 | 已优化 |

---

## 知识库

| 工具 | 说明 | 原始 tokens | 优化后 tokens | 已废弃 | 状态 |
|------|------|:-----------:|:-------------:|:------:|------|
| `save_knowledge` | 保存知识条目 | **1 080** | **412** | 否 | 已优化 |
| `query_knowledge` | 全文搜索知识库 | 289 | **168** | 否 | 已优化 |
| `get_knowledge` | 按 ID 获取知识条目 | 76 | 79 | 否 | 已优化 |
| `list_knowledge` | 分页浏览知识条目 | 135 | **89** | 否 | 已优化 |
| `link_knowledge` | 管理知识生命周期 | 213 | **122** | 否 | 已优化 |
| `reinforce_knowledge` | 提升知识条目置信度 | 107 | **63** | 否 | 已优化 |
| `cleanup_knowledge` | 清理陈旧/低置信度条目 | 137 | **73** | 否 | 已优化 |
| `delete_knowledge` | 软删除知识条目 | 110 | **65** | 否 | 已优化 |
| `knowledge_metrics` | 获取知识库统计指标 | 86 | **37** | 否 | 已优化 |

---

## 考古（Knowledge Archaeology）

| 工具 | 说明 | 原始 tokens | 优化后 tokens | 已废弃 | 状态 |
|------|------|:-----------:|:-------------:|:------:|------|
| `archaeology_get_pending_sessions` | 获取待处理的会话 | 92 | **48** | 否 | 已优化 |
| `archaeology_get_unprocessed_messages` | 获取未处理的消息 | 132 | **93** | 否 | 已优化 |
| `archaeology_mark_processed` | 标记消息已处理 | 140 | **95** | 否 | 已优化 |

---

## 汇总统计

| 分类 | 存活工具数 | 原始 tokens | 优化后 tokens | 节省 |
|------|:----------:|:-----------:|:-------------:|:----:|
| 会话管理 | 11 | 1 097 | 624 | 43% |
| 权限管理 | ~~2~~ 0 | 171 | 0 | 100% |
| 已废弃工具 | ~~5~~ 0 | 952 | 0 | 100% |
| 编排任务 | ~~5~~ 0 | 315 | 0 | 100% |
| 归档会话 | ~~4~~ 0 | 175 | 0 | 100% |
| 笔记本 | 5 | 181 | 181 | 0% |
| 媒体生成 | 2 | 246 | 246 | 0% |
| Harness | 8 | 799 | 554 | 31% |
| 知识库 | 9 | 2 233 | 1 108 | 50% |
| 考古 | 3 | 364 | 236 | 35% |
| **合计** | **26** | **6 533** | **2 949** | **55%** |

**总节省：~3 584 tokens（55%），其中删除工具节省 ~1 613 tokens，docstring 精简节省 ~1 971 tokens。**
