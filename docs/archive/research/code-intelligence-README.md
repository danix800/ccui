---
kind: spec
status: accepted
owner: dingfei
created: 2026-04-24
updated: 2026-04-24
archived_from: docs/code-intelligence/README.md
---

# Code Intelligence — 静态分析知识库

## 背景与动机

CCUI 的核心场景是多 session 并行开发。每个 session（主 session 或子 session）都需要理解代码库才能有效工作。当前的探索方式完全依赖 LLM 原生工具（grep/read），存在以下问题：

1. **大文件探索成本高** — 一个 500 行文件 read 进来 ~2K tokens，但 agent 可能只需要知道它导出了什么
2. **重复探索严重** — 10 个并行子 session 各自独立 grep/read 同样的文件
3. **探索误入歧途** — 没有全局视图，agent 经常花多轮 grep 才找到目标函数的定义位置
4. **上下文窗口浪费** — 大量 tokens 消耗在"理解代码结构"而非"解决问题"

## 核心思路

利用静态分析（tree-sitter AST 解析）预先提取代码结构信息，构建分层知识库，作为 agent 的**导航层**——帮助 agent 快速定位到需要阅读的代码，而不是替代阅读本身。

## 分层知识架构

全部通过 MCP tool 按需提供，不自动注入 system prompt。Agent 主动决定何时需要结构信息。

```
Layer 0: Project Skeleton   (~500-2K tokens, 可配置)
         code_intelligence_skeleton
         整个项目的 top-level symbol 骨架，PageRank 排序

Layer 1: File Outlines       (每文件 ~50-200 tokens)
         code_intelligence_outline
         class/function/type 定义 + 行号 + 签名

Layer 2: Symbol Relations     (按需查询，~100-500 tokens/次)
         code_intelligence_references / code_intelligence_dependencies
         call graph、import/export graph、type hierarchy

Layer 3: Source Code          (现有 Read/Grep，不变)
         只在确认需要时才读原文
```

### 设计原则

- **渐进式深入** — 知识库帮 LLM 决定 read 什么，不替代 read 本身
- **Fail-safe** — 索引不可用时透明回退，tool 返回降级提示，agent 改用 Read/Grep
- **后台增量更新** — file-watcher 即时感知变更，不阻塞启动流程
- **多语言** — tree-sitter 天然支持多语言，架构不锁死

## 关键技术决策

| 决策点        | 选择                                                     |
| ------------- | -------------------------------------------------------- |
| 消费模式      | 全部 MCP tool，不自动注入                                |
| 索引触发      | 后台 file-watcher (chokidar)，即时增量                   |
| 存储          | 统一单 SQLite DB                                         |
| Worktree      | copy-on-write（创建时复制，独立修改）                    |
| Token 预算    | 可配置，默认 2K                                          |
| AST 引擎      | web-tree-sitter (WASM)，预留 native fallback             |
| 索引粒度      | 全部（含函数体内部调用和局部变量）                       |
| Skeleton 排序 | 多信号加权（引用数 + exported + 文件中心度 + kind 权重） |

## 业界参考

| 工具                 | 方案                                 | 我们可以借鉴的              |
| -------------------- | ------------------------------------ | --------------------------- |
| **Aider**            | tree-sitter repo map + PageRank 排序 | Layer 0 的实现方式          |
| **Sourcegraph Cody** | SCIP 协议全语义索引                  | Symbol relations 的数据模型 |
| **Cursor**           | Embeddings + 代码图                  | 语义检索作为补充            |
| **Continue.dev**     | Embeddings-based codebase context    | RAG 检索模式                |

## 预期收益

- 子 session 启动探索阶段：从 ~10K-30K tokens → ~2K-5K tokens（5-10x 压缩）
- 减少探索轮次：有 outline + 关系图，agent 不需要 3 轮 grep 找一个函数定义
- 跨 session 知识共享：静态分析结果对所有 session 可用，不需要每个 session 重建理解

## 文档索引

- `README.md` — 本文件，项目方向与愿景
- `design.md` — 详细技术方案（数据模型、组件设计、MCP API）
