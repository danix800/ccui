---
kind: spec
status: accepted
owner: dingfei
created: 2026-04-14
updated: 2026-04-14
archived_from: docs/harness-engineering/p3-harness-audit.md
---

# P3 Harness 简化审计 — 设计文档

## 概述

Harness 简化审计是一个**按需触发的全面审计机制**，扫描 CCUI 编排层的各个配置面（Knowledge Store、AGENT.md、prompt 模板、evaluator 配置），识别过时、冗余和矛盾的内容，生成审计报告供人工决策。

**不自动删除任何内容** — 只提建议。

### 问题背景

Anthropic 和 Philschmid 的实证指出：

- Agent 的指令/假设会随项目演进过时
- 累积的过时指令降低 agent 性能（注意力被无关内容稀释）
- 需要主动审视和清理（"Build to Delete"原则）

当前 CCUI 的 Knowledge Store 已有 `cleanup_knowledge` 功能（衰减 + 弃用 + 清理），但它只覆盖 Knowledge entries，不覆盖其他配置层。

---

## 审计目标

| 目标                      | 位置                                           | 说明                  |
| ------------------------- | ---------------------------------------------- | --------------------- |
| **Knowledge Store**       | SQLite（knowledge 表）                         | 跨 session 的知识条目 |
| **AGENT.md / CLAUDE.md**  | 项目根目录                                     | 项目级指令和约束      |
| **AI Master prompt 模板** | `server/templates/ai-master-agent.md`          | 编排层行为指导        |
| **Evaluator prompt 模板** | `server/evaluator/prompts/evaluator-system.ts` | 评审行为指导          |
| **Evaluator 配置**        | `.ccui/evaluator/config.yaml`                  | 触发规则和阈值        |

---

## 审计维度

| 维度           | 检查内容                                | 示例                                              |
| -------------- | --------------------------------------- | ------------------------------------------------- |
| **过时性**     | 引用的文件、API、模式、路径是否仍然存在 | AGENT.md 提到了已删除的路由或组件                 |
| **冗余性**     | 多个来源重复说同一件事                  | Knowledge entry 和 AGENT.md 都说"用 createLogger" |
| **矛盾性**     | 不同来源的指令冲突                      | Knowledge 说方式 A，AGENT.md 说方式 B             |
| **使用频率**   | Knowledge entries 是否被实际使用        | 30+ 天未被引用的 entry                            |
| **复杂度膨胀** | 配置文件是否过长                        | AGENT.md 超过一定行数时建议精简                   |
| **引用完整性** | 引用的路径/文件/函数是否存在            | prompt 模板引用了已重命名的函数                   |

---

## 实现方案

### MCP Tool

新增一个 MCP tool 触发审计：

```python
@mcp.tool()
async def run_harness_audit(
    project_path: str,
    scope: str = "all"  # all | knowledge | agent_md | prompts | config
) -> str:
    """
    运行 Harness 简化审计，扫描配置层面的过时/冗余/矛盾内容。

    Args:
        project_path: 项目路径
        scope: 审计范围
            - all: 所有审计目标
            - knowledge: 仅 Knowledge Store
            - agent_md: 仅 AGENT.md / CLAUDE.md
            - prompts: 仅 prompt 模板
            - config: 仅 evaluator 配置

    返回审计报告（JSON），包含发现的问题和建议操作。
    不自动执行任何修改。
    """
```

### 审计流程

```
1. 收集阶段
   - 读取目标范围内的所有配置
   - 解析引用关系（哪些文件/路径/函数被引用）

2. 检查阶段
   - 过时性：验证引用的路径是否存在（git ls-files）
   - 冗余性：跨来源文本相似度检测
   - 矛盾性：检查同一主题在不同来源的描述是否一致
   - 使用频率：查询 Knowledge Store 的 use_count 和 updated_at
   - 复杂度：统计行数和 section 数

3. 报告阶段
   - 按严重程度分类（high / medium / low）
   - 每个发现包含：位置、问题描述、建议操作
   - 输出 audit-report.json
```

### 审计报告 Schema

```typescript
interface HarnessAuditReport {
  timestamp: string; // ISO 8601
  project_path: string;
  scope: string;

  summary: {
    total_findings: number;
    high: number;
    medium: number;
    low: number;
  };

  findings: Array<{
    id: string; // UUID
    severity: 'high' | 'medium' | 'low';
    dimension: 'stale' | 'redundant' | 'contradictory' | 'unused' | 'bloat';
    source: string; // 来源文件或 knowledge entry ID
    location: string; // 具体位置（行号或 section 名）
    description: string; // 问题描述
    suggestion: string; // 建议操作
    evidence?: string; // 支持证据（如引用的不存在文件）
  }>;
}
```

### 实现方式

审计逻辑通过**创建一个专门的 Auditor session** 来执行，而非在服务端硬编码检查规则：

1. AI Master 调用 `run_harness_audit`
2. 后端创建一个 Auditor session（类似 Evaluator session 的模式）
3. Auditor session 带着审计 prompt + 项目文件读取权限
4. Auditor session 完成审计后写入 `audit-report.json`
5. AI Master 读取报告，呈现给用户

**为什么用 session 而非硬编码**：

- 审计规则需要理解自然语言（如判断"矛盾性"）
- 复用已有的 session 编排基础设施
- 审计 prompt 可以随时更新而不需要改代码

---

## 触发方式

- **手动触发**：用户或 AI Master 通过 MCP tool 调用
- **不做定时触发**：YAGNI — 按需审计足够

---

## 需要新增/修改的文件

### 新增

| 文件                                         | 说明             | 预估行数 |
| -------------------------------------------- | ---------------- | -------- |
| `server/evaluator/prompts/auditor-system.ts` | 审计 prompt 模板 | ~100     |
| `server/evaluator/auditor.ts`                | 审计编排逻辑     | ~80      |
| `shared/types/harness-audit.ts`              | 审计报告类型     | ~40      |

### 修改

| 文件                                  | 改动                              |
| ------------------------------------- | --------------------------------- |
| `mcp-server/server.py`                | 1 个新 tool (`run_harness_audit`) |
| `server/routes/internal/index.ts`     | 挂载审计路由（如需要）            |
| `server/claude-sdk/tool-executor.ts`  | 审计 tool 加入 auto-allow         |
| `server/templates/ai-master-agent.md` | 增加审计使用指南                  |

### 不做什么（YAGNI）

- 不自动删除或修改任何配置 — 只提建议
- 不做定时调度 — 按需触发
- 不做前端 UI — 报告以 JSON 输出，AI Master 解读
- 不做历史对比 — 每次审计独立运行
- 不做审计结果持久化 — 每次审计输出新报告

### 预估总代码量：~300 行（含 prompt 模板）
