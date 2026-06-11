---
kind: spec
status: accepted
owner: dingfei
created: 2026-04-10
updated: 2026-04-10
archived_from: docs/knowledge-store/README.md
---

# Knowledge Store — Documentation Index

> CCUI 记忆系统完整文档入口。
>
> 本文件汇总系统的初始设计愿景、渐进式实现文档，以及当前实现状态，作为理解整个记忆系统的唯一入口。

---

## 1. 设计愿景文档（本目录）

以下三篇文档是知识存储系统的**原始设计愿景**，提出了整体架构和长期目标：

| 文档                                                           | 定位                                                                                                                                                                                                          |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [ccui-knowledge-store.md](ccui-knowledge-store.md)             | **总体设计文档**。定义了问题、架构、数据模型、MCP 工具、项目身份解析、注入策略、记忆优先级、知识生命周期、跨工具桥接、AI Master 角色。附录深入分析了 Claude Code 原生记忆系统的机制并给出了 CCUI 的对应策略。 |
| [knowledge-injection-design.md](knowledge-injection-design.md) | **注入改进设计**。三层渐进式改进方案：Layer A (FTS 语义匹配)、Layer B (LLM 辅助精选)、Layer C (Prompt 驱动 MCP 召回)。                                                                                        |
| [knowledge-store-test-plan.md](knowledge-store-test-plan.md)   | **测试计划**。四层测试覆盖：单元测试、REST API 集成测试、MCP 工具集成测试、E2E 场景测试。                                                                                                                     |

---

## 2. 实现阶段总览

系统按 P0 → P1 → P2 → P3 四个阶段渐进实现，形成一个**闭环**：

```mermaid
graph LR
    P0["P0: 基础<br/>CRUD + 搜索 + 注入"]
    P1["P1: 反馈闭环<br/>人类反馈 + 可观测性 + 自校准"]
    P2["P2: 知识提取<br/>考古 Agent 离线提取"]
    P3["P3: 提取度量<br/>提取质量可观测"]

    P0 --> P1 --> P2 --> P3
    P3 -.->|度量反馈| P2
    P1 -.->|自校准| P0
```

### P0: Foundation — 知识存储基础设施

> 对应原始设计 Phase 1 (Foundation) + Phase 2 (Injection) + 部分 Phase 3 (Lifecycle)

**状态**: 已完成

**实现内容**:

- `knowledge_entries` 表 + FTS5 全文搜索
- `KnowledgeRepository` 数据访问层 (CRUD + search + scope 过滤)
- REST API 路由 (`/api/internal/knowledge/*`)
- MCP 工具 (save_knowledge, query_knowledge, list_knowledge, link_knowledge)
- 项目身份解析 (git remote-based)
- 会话启动注入 (FTS 匹配 + scope 过滤 + confidence 阈值)
- 知识上下文格式化 (`<shared-knowledge>` XML 块)
- 置信度衰减 / 强化 / 自动清理
- **注入质量优化**: jieba 中文分词、废弃 fallback 查询、精准 FTS 匹配
- **记忆面板**: 替换 MEMORY.md 浮窗，提供 CKS 知识浏览器 (搜索、创建、编辑、效率监控)

**设计/计划文档**:

| 文档                                                                                                               | 类型                 |
| ------------------------------------------------------------------------------------------------------------------ | -------------------- |
| [本目录/ccui-knowledge-store.md](ccui-knowledge-store.md)                                                          | 总体设计             |
| [本目录/knowledge-injection-design.md](knowledge-injection-design.md)                                              | 注入改进设计         |
| [本目录/knowledge-store-test-plan.md](knowledge-store-test-plan.md)                                                | 测试计划             |
| [../plans/2026-04-09-knowledge-injection-quality-plan.md](../plans/2026-04-09-knowledge-injection-quality-plan.md) | 注入质量优化实现计划 |
| [../plans/2026-04-09-knowledge-memory-panel-design.md](../plans/2026-04-09-knowledge-memory-panel-design.md)       | 记忆面板设计         |
| [../plans/2026-04-09-knowledge-memory-panel-plan.md](../plans/2026-04-09-knowledge-memory-panel-plan.md)           | 记忆面板实现计划     |

---

### P1: Feedback Loop — 反馈闭环与可观测性

> 知识写入后需要反馈来校准质量。P1 建立了完整的反馈-度量-自校准闭环。

**状态**: 已完成

**实现内容**:

- **事件表** (`knowledge_events`): 结构化记录注入、反馈、校准等事件
- **配置表** (`knowledge_config`): 可调参数 (注入阈值、衰减系数等)
- **人类反馈**: 注入可见性标记、内联 tool-call 评分、`#` 提及引用
- **Agent 反馈**: 双维度评价 (relevance + quality)
- **自适应校准**: 基于反馈数据自动调整注入阈值
- **可观测性 API**: `/api/internal/knowledge/observability` (注入统计、反馈分布、阈值状态、校准历史)
- **效率监控 Tab**: `EfficiencyMonitor` 组件 (注入卡片、反馈行、阈值表、校准历史、信息提示)
- **i18n**: 完整的中英文翻译

**设计/计划文档**:

| 文档                                                                                                             | 类型             |
| ---------------------------------------------------------------------------------------------------------------- | ---------------- |
| [../plans/2026-04-09-knowledge-human-feedback-design.md](../plans/2026-04-09-knowledge-human-feedback-design.md) | 人类反馈设计     |
| [../plans/2026-04-09-knowledge-human-feedback-plan.md](../plans/2026-04-09-knowledge-human-feedback-plan.md)     | 人类反馈实现计划 |
| [../plans/2026-04-10-knowledge-observability-design.md](../plans/2026-04-10-knowledge-observability-design.md)   | 可观测性设计     |
| [../plans/2026-04-10-knowledge-observability-plan.md](../plans/2026-04-10-knowledge-observability-plan.md)       | 可观测性实现计划 |

---

### P2: Knowledge Archaeology — 知识考古提取

> 实时提取依赖 Agent 在上下文中的主动意识。考古提取则系统性地回顾已完成的会话，深度分析并提取。

**状态**: 已完成 (P2a-d)，P2e (UI 触发按钮) 暂缓

**实现内容**:

- **P2a**: `extraction_progress` 表 + 数据访问层 (进度跟踪，按消息索引增量提取)
- **P2b**: REST API (`/archaeology/pending`, `/archaeology/sessions/:id/unprocessed`, `/archaeology/sessions/:id/mark-processed`)
- **P2c**: MCP 工具 (`archaeology_get_pending_sessions`, `archaeology_get_unprocessed_messages`, `archaeology_mark_processed`)
- **P2d**: Agent 提示词模板 (提取指南、去重策略、冲突处理、质量标准)
- **P2e**: UI 触发按钮 — 暂缓，可通过手动创建会话并输入提示词模板替代

**关键设计决策**:

- **低置信度共存**: 新提取知识与已有冲突时，以低置信度 (0.3-0.5) 写入，不修改已有条目，由反馈循环自然裁决
- **消息索引跟踪**: `processed_up_to` 是简单的消息索引，支持会话恢复后的增量提取
- **Turn Review 信号**: good → 提高置信度 (0.6-0.7)，poor → 作为 gotcha 提取 (0.4-0.5)

**设计/计划文档**:

| 文档                                                                                               | 类型                |
| -------------------------------------------------------------------------------------------------- | ------------------- |
| [../plans/2026-04-10-archaeology-agent-design.md](../plans/2026-04-10-archaeology-agent-design.md) | 考古 Agent 设计     |
| [../plans/2026-04-10-archaeology-agent-plan.md](../plans/2026-04-10-archaeology-agent-plan.md)     | 考古 Agent 实现计划 |

---

### P3: Extraction Quality Metrics — 提取质量度量

> 提取完成后需要度量提取质量，回答"考古做得好不好"。

**状态**: 已完成

**实现内容**:

- 7 项提取指标扩展到 `getObservabilityStats()`:
  - `totalExtracted` — 提取总量
  - `sessionsProcessed` / `pendingSessions` — 处理进度
  - `survivalRate` — 30 天存活率 (提取知识的价值指标)
  - `citationRate` — 注入引用率 (提取知识的实用性指标)
  - `avgCurrentConfidence` — 平均置信度 (反馈循环的健康度)
  - `dedupSkipRate` — 去重跳过率 (提取效率指标)
- 前端 `ExtractionSection` 组件 (4 卡片 + 摘要行)
- `source_type` 索引迁移
- i18n + 单元测试

**设计/计划文档**:

| 文档                                                                                                                 | 类型             |
| -------------------------------------------------------------------------------------------------------------------- | ---------------- |
| [../plans/2026-04-10-extraction-quality-metrics-design.md](../plans/2026-04-10-extraction-quality-metrics-design.md) | 提取度量设计     |
| [../plans/2026-04-10-extraction-quality-metrics-plan.md](../plans/2026-04-10-extraction-quality-metrics-plan.md)     | 提取度量实现计划 |

---

## 3. 系统闭环

完整的知识生命周期，每个环节对应实现阶段：

```mermaid
graph LR
    Write["写入<br/>(P0: MCP 工具)"]
    Search["搜索<br/>(P0: FTS5)"]
    Inject["注入<br/>(P0: 启动注入)"]
    Feedback["反馈<br/>(P1: 人类/Agent)"]
    Calibrate["校准<br/>(P1: 自适应)"]
    Extract["提取<br/>(P2: 考古 Agent)"]
    Measure["度量<br/>(P3: 提取指标)"]

    Write --> Search --> Inject --> Feedback --> Calibrate
    Calibrate -->|调整阈值| Inject
    Extract -->|新知识| Write
    Measure -->|质量评估| Extract
```

---

## 4. 与原始设计的对照

| 原始设计章节                      | 对应实现     | 偏差说明                                                                                |
| --------------------------------- | ------------ | --------------------------------------------------------------------------------------- |
| §2 架构: 共享 MCP Server          | P0 ✅        | 完全一致。MCP 工具通过 REST API 代理，所有会话共享同一 SQLite 数据库                    |
| §3 MCP 工具: save/query/list/link | P0 ✅        | `link_knowledge` 简化为 `deprecate_knowledge`，足够覆盖生命周期管理                     |
| §4 项目身份解析: git remote       | P0 ✅        | 完全一致                                                                                |
| §5 知识注入: 启动注入             | P0 ✅        | 实现了 FTS 匹配 (Layer A)。Layer B (LLM 精选) 和 Layer C (Prompt MCP 召回) 留作未来优化 |
| §6 记忆优先级: 5 级优先级         | P0 ✅        | 注入格式使用 `priority="supplementary"` 标记，符合设计                                  |
| §7 知识生命周期: 置信度动态       | P0+P1 ✅     | 衰减/强化通过事件驱动实现，超出原始设计的手动规则                                       |
| §8 跨工具桥接: 文件导出           | 未实现       | Phase 4 (Cross-Tool Bridge) 暂未排期。当前只有 CCUI 内部会话使用                        |
| §9 AI Master 角色: 知识园丁       | 部分         | AI Master 可通过创建考古会话充当园丁，但尚无自动化调度                                  |
| §10 实现计划: 4 阶段              | P0-P3 ✅     | Phase 1-3 对应 P0-P1，Phase 2 Injection 归入 P0，Phase 4 未实现                         |
| §11 Claude Code 机制分析          | 参考         | 多项机制已采纳：FTS 检索、增量提取、去重策略、证据验证                                  |
| 注入改进三层方案                  | Layer A ✅   | Layer A (FTS) 已实现并优化 (jieba 分词)。Layer B/C 留作未来                             |
| 测试四层计划                      | Layer 1-2 ✅ | 单元测试和 API 集成测试已覆盖。Layer 3-4 (MCP/E2E) 待补充                               |

### 未实现部分

| 原始设计内容                     | 状态   | 说明                                                             |
| -------------------------------- | ------ | ---------------------------------------------------------------- |
| 跨工具文件桥接 (`~/.ai-memory/`) | 未排期 | 当前单用户场景下优先级低，等有 Codex/OpenCode 实际使用需求再实现 |
| LLM 辅助精选 (Layer B)           | 未排期 | FTS + jieba 分词已足够精准，等注入命中率数据积累后再评估         |
| Prompt 驱动 MCP 召回 (Layer C)   | 未排期 | 需要修改注入格式嵌入行为指令，属于侵入性变更                     |
| P2e: 考古 UI 触发按钮            | 暂缓   | 可通过手动创建会话替代，非阻塞                                   |
| AI Master 自动调度考古           | 未排期 | 等 P3 度量数据验证考古效果后再决定                               |

---

## 5. 关键文件索引

### 后端

| 文件                                    | 职责                                                           |
| --------------------------------------- | -------------------------------------------------------------- |
| `server/database/connection.ts`         | 数据库连接、表创建、索引迁移                                   |
| `server/database/knowledge.ts`          | 数据访问层 (CRUD, search, events, config, extraction_progress) |
| `server/repositories/knowledge.ts`      | 业务逻辑层 (注入、反馈、校准、可观测性)                        |
| `server/routes/internal/knowledge.ts`   | REST API 路由                                                  |
| `server/utils/knowledge-injection.ts`   | 注入引擎 (FTS 查询、格式化、事件记录)                          |
| `server/utils/knowledge-formatter.ts`   | 知识条目格式化为 XML 上下文                                    |
| `server/utils/project-identity.ts`      | 项目身份解析 (git remote)                                      |
| `server/templates/archaeology-agent.md` | 考古 Agent 提示词模板                                          |

### 前端

| 文件                                    | 职责                                        |
| --------------------------------------- | ------------------------------------------- |
| `src/components/FloatingMemory.tsx`     | 记忆浮窗容器 (Tab 系统)                     |
| `src/components/EfficiencyMonitor.tsx`  | 效率监控 Tab (注入/反馈/阈值/校准/提取指标) |
| `src/hooks/useObservability.ts`         | 可观测性数据 Hook (60s 自动刷新)            |
| `src/i18n/locales/{en,zh-CN}/chat.json` | 国际化翻译                                  |

### 测试

| 文件                                 | 覆盖范围                                |
| ------------------------------------ | --------------------------------------- |
| `server/__tests__/knowledge.test.ts` | 数据库层 + 仓库层 + 可观测性 + 提取进度 |
