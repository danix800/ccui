---
kind: spec
status: accepted
owner: dingfei
created: 2026-04-24
updated: 2026-04-24
archived_from: docs/code-intelligence/design.md
---

# Code Intelligence — 详细技术方案

## 1. 架构概览

```
┌──────────────────────────────────────────────────────┐
│                 MCP Tools（全部按需调用）               │
│                                                      │
│  code_intelligence_skeleton    (Layer 0: 项目骨架)    │
│  code_intelligence_outline     (Layer 1: 文件大纲)    │
│  code_intelligence_references  (Layer 2: 引用关系)    │
│  code_intelligence_dependencies(Layer 2: 依赖图)      │
│  code_intelligence_search      (跨层: symbol 搜索)    │
│                                                      │
│  Read / Grep                   (Layer 3: 源码原文)    │
└──────────────────────┬───────────────────────────────┘
                       │
                       ▼
┌──────────────────────────────────────────────────────┐
│              Code Intelligence Service               │
│                                                      │
│  ┌─────────────┐  ┌──────────────┐  ┌─────────────┐ │
│  │ AST Parser  │  │ Index Store  │  │ Query Engine │ │
│  │ (tree-sitter│  │ (SQLite)     │  │             │  │
│  │  多语言)     │  │ 统一单 DB    │  │ fail-safe   │  │
│  └──────┬──────┘  └──────┬───────┘  └─────┬───────┘ │
│         │                │                 │         │
│  ┌──────▼──────────────────────────────────┘         │
│  │     File Watcher (chokidar)                       │
│  │     后台增量更新 · 不阻塞启动                       │
│  │     worktree: copy-on-write 独立索引               │
│  └───────────────────────────────────────────────────┘
└──────────────────────────────────────────────────────┘
```

## 2. 核心决策

| 决策点        | 选择                                         | 理由                                                        |
| ------------- | -------------------------------------------- | ----------------------------------------------------------- |
| 消费模式      | 全部 MCP tool，不自动注入                    | agent 主动决定何时需要代码结构信息，避免不必要的 token 消耗 |
| 索引时机      | 后台 file-watcher 即时增量更新               | 不阻塞启动流程；即时性优于 git hook                         |
| Fail-safe     | 索引不可用时透明回退到 read/grep             | 索引是加速层，不是必需层                                    |
| 语言支持      | 多语言架构，TS/JS 先行                       | tree-sitter 天然多语言，架构不锁死                          |
| AST 引擎      | web-tree-sitter (WASM)，预留 native fallback | 零编译依赖、更活跃维护；性能不足时可切 native               |
| 索引粒度      | 全部（含函数体内部调用和局部变量）           | 最完整的信息，支持深度 call graph 分析                      |
| Token 预算    | 可配置，默认 2K tokens                       | 用户可按项目规模调整                                        |
| 存储          | 统一单 SQLite DB (复用 better-sqlite3)       | 管理简单，跨项目查询方便                                    |
| Worktree      | copy-on-write                                | 创建时复制 main 索引，独立修改，查询逻辑简洁                |
| Skeleton 排序 | 多信号加权                                   | 引用次数 + exported 标记 + 文件中心度 + kind 权重           |
| 文件监听      | chokidar (复用现有依赖)                      | 项目已有 chokidar + projects-watcher 模式                   |

## 3. 数据模型

### 3.1 SQLite Schema

```sql
-- 项目注册表
CREATE TABLE ci_projects (
  id          INTEGER PRIMARY KEY,
  path        TEXT NOT NULL UNIQUE,       -- 项目根路径
  name        TEXT,                       -- 项目名
  created_at  TEXT DEFAULT (datetime('now')),
  updated_at  TEXT DEFAULT (datetime('now'))
);

-- 文件索引
CREATE TABLE ci_files (
  id          INTEGER PRIMARY KEY,
  project_id  INTEGER NOT NULL REFERENCES ci_projects(id),
  path        TEXT NOT NULL,              -- 相对于项目根的路径
  language    TEXT,                       -- tree-sitter 语言标识
  hash        TEXT,                       -- 文件内容 SHA-256，用于变更检测
  indexed_at  TEXT DEFAULT (datetime('now')),
  UNIQUE(project_id, path)
);

-- Symbol 定义（函数、类、类型、变量等）
CREATE TABLE ci_symbols (
  id          INTEGER PRIMARY KEY,
  file_id     INTEGER NOT NULL REFERENCES ci_files(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,              -- symbol 名称
  kind        TEXT NOT NULL,              -- function | class | interface | type | variable | method | property
  signature   TEXT,                       -- 完整签名（含参数和返回类型）
  line_start  INTEGER NOT NULL,           -- 起始行
  line_end    INTEGER NOT NULL,           -- 结束行
  exported    BOOLEAN DEFAULT 0,          -- 是否导出
  parent_id   INTEGER REFERENCES ci_symbols(id), -- 嵌套关系（method -> class）
  doc_comment TEXT                        -- JSDoc/docstring
);

CREATE INDEX idx_symbols_file ON ci_symbols(file_id);
CREATE INDEX idx_symbols_name ON ci_symbols(name);
CREATE INDEX idx_symbols_kind ON ci_symbols(kind);

-- Symbol 引用关系
CREATE TABLE ci_references (
  id          INTEGER PRIMARY KEY,
  symbol_id   INTEGER NOT NULL REFERENCES ci_symbols(id) ON DELETE CASCADE,  -- 被引用的 symbol
  from_file_id INTEGER NOT NULL REFERENCES ci_files(id) ON DELETE CASCADE,   -- 引用发生的文件
  from_line   INTEGER NOT NULL,           -- 引用所在行
  ref_kind    TEXT DEFAULT 'usage'        -- usage | import | call | type_ref | extends
);

CREATE INDEX idx_refs_symbol ON ci_references(symbol_id);
CREATE INDEX idx_refs_from_file ON ci_references(from_file_id);

-- 文件依赖图（import graph）
CREATE TABLE ci_file_deps (
  id          INTEGER PRIMARY KEY,
  from_file_id INTEGER NOT NULL REFERENCES ci_files(id) ON DELETE CASCADE,
  to_file_id  INTEGER NOT NULL REFERENCES ci_files(id) ON DELETE CASCADE,
  UNIQUE(from_file_id, to_file_id)
);

-- 项目 skeleton 缓存（Layer 0 预计算结果）
CREATE TABLE ci_skeleton_cache (
  id          INTEGER PRIMARY KEY,
  project_id  INTEGER NOT NULL REFERENCES ci_projects(id) UNIQUE,
  content     TEXT NOT NULL,              -- 预渲染的 skeleton 文本
  token_count INTEGER,                    -- 估算 token 数
  generated_at TEXT DEFAULT (datetime('now'))
);
```

### 3.2 Symbol Kind 枚举

```typescript
type SymbolKind =
  // 顶层声明
  | 'function' // 顶层函数
  | 'class' // 类
  | 'interface' // 接口（TS）
  | 'type' // 类型别名（TS）
  | 'enum' // 枚举
  | 'variable' // 顶层常量/变量
  | 'namespace' // 命名空间/模块
  // 类成员
  | 'method' // 类方法
  | 'property' // 类属性
  | 'constructor' // 构造函数
  | 'getter' // getter
  | 'setter' // setter
  // 函数体内部（全量索引）
  | 'local_var' // 局部变量/常量
  | 'parameter' // 函数参数
  | 'call' // 函数调用（记录调用目标）
  | 'assignment'; // 赋值表达式（记录目标）

type ReferenceKind =
  | 'usage' // 一般使用
  | 'import' // import 引入
  | 'call' // 函数调用
  | 'type_ref' // 类型引用
  | 'extends' // 继承/实现
  | 'instantiate' // new 实例化
  | 'write'; // 写入/赋值
```

## 4. 组件设计

### 4.1 AST Parser — 多语言适配器

```typescript
// server/code-intelligence/parsers/base.ts
interface LanguageParser {
  /** 该 parser 支持的文件扩展名 */
  extensions: string[];

  /** tree-sitter 语言标识 */
  languageId: string;

  /** 从 AST 提取 symbols */
  extractSymbols(tree: Tree, sourceCode: string): ExtractedSymbol[];

  /** 从 AST 提取引用 */
  extractReferences(tree: Tree, sourceCode: string): ExtractedReference[];

  /** 渲染 symbol 的 outline 行（用于 Layer 1 输出） */
  renderOutlineLine(symbol: ExtractedSymbol): string;
}
```

每种语言一个实现：

- `typescript-parser.ts` — 处理 .ts/.tsx/.js/.jsx
- `python-parser.ts` — 处理 .py（未来）
- `go-parser.ts` — 处理 .go（未来）
- ... 通过注册表机制扩展

### 4.2 File Watcher — 增量索引触发

复用项目现有的 chokidar 模式：

```typescript
// server/code-intelligence/watcher.ts
class CodeIntelligenceWatcher {
  private watcher: FSWatcher;
  private indexQueue: Set<string>; // 待索引文件路径
  private debounceTimer: NodeJS.Timeout;

  watch(projectPath: string): void {
    this.watcher = chokidar.watch(projectPath, {
      ignored: [
        '**/node_modules/**',
        '**/.git/**',
        '**/dist/**',
        '**/build/**',
        '**/*.min.*',
        '**/package-lock.json',
        '**/yarn.lock',
      ],
      persistent: true,
      ignoreInitial: false, // 首次扫描也触发
    });

    this.watcher
      .on('add', (path) => this.enqueue(path))
      .on('change', (path) => this.enqueue(path))
      .on('unlink', (path) => this.handleDelete(path));
  }

  /** 防抖：文件变更后 500ms 批量索引 */
  private enqueue(path: string): void {
    this.indexQueue.add(path);
    clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => this.flush(), 500);
  }

  /** 批量索引排队的文件 */
  private async flush(): Promise<void> {
    const files = [...this.indexQueue];
    this.indexQueue.clear();
    await this.indexer.indexFiles(files);
    // skeleton 可能需要重新生成
    await this.indexer.invalidateSkeleton();
  }
}
```

### 4.3 Index Store — SQLite 操作层

```typescript
// server/code-intelligence/store.ts
class CodeIntelligenceStore {
  constructor(private db: Database) {}

  /** 保存或更新文件的 symbols（先删旧的再插入） */
  upsertFileSymbols(fileId: number, symbols: ExtractedSymbol[]): void;

  /** 保存引用关系 */
  upsertReferences(fileId: number, refs: ExtractedReference[]): void;

  /** 查询：文件 outline */
  getFileOutline(projectId: number, filePath: string): SymbolOutline[];

  /** 查询：symbol 的所有引用者 */
  getCallers(projectId: number, symbolName: string): CallerInfo[];

  /** 查询：symbol 的定义位置 */
  getDefinition(projectId: number, symbolName: string): DefinitionInfo[];

  /** 查询：文件依赖图 */
  getFileDeps(projectId: number, filePath: string, direction: 'imports' | 'imported_by'): string[];

  /** 生成 project skeleton（Layer 0） */
  generateSkeleton(projectId: number, tokenBudget: number): string;

  /** 检查文件是否需要重新索引（对比 hash） */
  isStale(projectId: number, filePath: string, currentHash: string): boolean;
}
```

### 4.4 Skeleton 生成算法（Layer 0）— 多信号加权排序

```
1. 从 ci_references 表构建 symbol 引用图
2. 计算每个 symbol 的重要度评分（多信号加权）：

   score(s) = w1 × ref_count(s)          -- 被引用次数（跨文件）
            + w2 × exported(s)            -- 是否导出 (1.0 / 0.0)
            + w3 × file_centrality(s)     -- 所在文件在 import graph 中的 PageRank
            + w4 × kind_weight(s)         -- kind 权重 (class:1.0 > interface:0.8 > function:0.6 > type:0.5 > variable:0.3)

   推荐初始权重：w1=0.4, w2=0.25, w3=0.25, w4=0.1
   （可后续根据实际效果调优）

3. 只选取 exported 或被跨文件引用的 symbol 进入 skeleton（函数体内部不进入）
4. 按评分排序，在 token 预算内选取 top-K symbols
5. 按文件分组输出，格式：

   server/routes/session.ts:
   │ export function createSessionRoutes(app: Express): void
   │ async function handleCreateSession(req, res): Promise<void>
   │ async function handleSendMessage(req, res): Promise<void>

   server/services/session-service.ts:
   │ export class SessionService
   │   async create(projectPath, options): Promise<Session>
   │   async sendMessage(sessionId, message): Promise<void>
   │   async getMessages(sessionId, options): Promise<Message[]>

6. 缓存到 ci_skeleton_cache，文件变更时 invalidate
```

## 5. MCP Tool API 设计

### 5.1 Layer 1 — File Outline

```typescript
// tool: code_intelligence_outline
{
  name: "code_intelligence_outline",
  description: "Get the structural outline of a file: exported symbols, classes, functions, types with signatures and line numbers. Much cheaper than reading the full file.",
  inputSchema: {
    type: "object",
    properties: {
      path: { type: "string", description: "File path (relative or absolute)" },
      include_private: { type: "boolean", default: false, description: "Include non-exported symbols" },
      include_body_preview: { type: "boolean", default: false, description: "Include first 3 lines of function bodies" }
    },
    required: ["path"]
  }
}

// 输出示例：
// server/services/session-service.ts (42 symbols, indexed 2s ago)
//
// export class SessionService {                          // L15-L380
//   private db: Database                                 // L16
//   constructor(db: Database)                            // L18
//   async create(projectPath: string, options?: CreateSessionOptions): Promise<Session>  // L25-L89
//   async sendMessage(sessionId: string, message: string): Promise<void>                // L91-L145
//   async getMessages(sessionId: string, opts?: GetMessagesOptions): Promise<Message[]>  // L147-L210
//   ...
// }
// export function createSessionService(db: Database): SessionService  // L382-L385
```

### 5.2 Layer 2 — Symbol Relations

```typescript
// tool: code_intelligence_references
{
  name: "code_intelligence_references",
  description: "Find all references to a symbol: who calls this function, who imports this type, who extends this class.",
  inputSchema: {
    type: "object",
    properties: {
      symbol: { type: "string", description: "Symbol name to find references for" },
      kind: { type: "string", enum: ["all", "call", "import", "type_ref", "extends"], default: "all" },
      limit: { type: "number", default: 20 }
    },
    required: ["symbol"]
  }
}

// tool: code_intelligence_dependencies
{
  name: "code_intelligence_dependencies",
  description: "Get the import/dependency graph for a file: what it imports and what imports it.",
  inputSchema: {
    type: "object",
    properties: {
      path: { type: "string", description: "File path" },
      direction: { type: "string", enum: ["imports", "imported_by", "both"], default: "both" },
      depth: { type: "number", default: 1, description: "Graph traversal depth" }
    },
    required: ["path"]
  }
}

// tool: code_intelligence_search
{
  name: "code_intelligence_search",
  description: "Search symbols by name pattern. Faster than grep for finding function/class definitions.",
  inputSchema: {
    type: "object",
    properties: {
      query: { type: "string", description: "Symbol name or pattern (supports * wildcard)" },
      kind: { type: "string", enum: ["all", "function", "class", "interface", "type", "method"], default: "all" },
      exported_only: { type: "boolean", default: false }
    },
    required: ["query"]
  }
}
```

### 5.3 Layer 0 — Project Skeleton

```typescript
// tool: code_intelligence_skeleton
{
  name: "code_intelligence_skeleton",
  description: "Get a high-level structural overview of the entire project: top-level symbols ranked by importance (PageRank over reference graph). Use this FIRST when exploring an unfamiliar codebase — much cheaper than reading files one by one.",
  inputSchema: {
    type: "object",
    properties: {
      project_path: { type: "string", description: "Project root path (defaults to current project)" },
      token_budget: { type: "number", default: 2000, description: "Max tokens for the skeleton output" },
      format: { type: "string", enum: ["compact", "detailed"], default: "compact" }
    }
  }
}

// 输出示例（compact 格式，~800 tokens）：
// Project: claude-code-ui (187 files, 42K LOC, indexed 5s ago)
//
// server/services/session-service.ts:
// │ export class SessionService
// │   async create(projectPath, options): Promise<Session>
// │   async sendMessage(sessionId, message): Promise<void>
// │   async getMessages(sessionId, opts): Promise<Message[]>
//
// server/routes/session.ts:
// │ export function createSessionRoutes(app: Express): void
//
// src/components/ChatPanel.tsx:
// │ export function ChatPanel({ sessionId }): JSX.Element
// │ function MessageList({ messages }): JSX.Element
// ...
```

## 6. Fail-safe 机制

核心原则：**索引是加速层，不是必需层。任何时候索引不可用，都应该透明回退。**

```typescript
class FailSafeWrapper {
  async getOutline(path: string): Promise<OutlineResult> {
    try {
      const result = await this.store.getFileOutline(projectId, path);
      if (!result || this.isStale(result)) {
        return {
          status: 'stale',
          data: result?.data,
          hint: `Index for ${path} may be outdated. Consider reading the file directly.`,
        };
      }
      return { status: 'fresh', data: result.data };
    } catch (err) {
      return {
        status: 'unavailable',
        hint: `Code intelligence index unavailable. Use Read tool to view the file.`,
      };
    }
  }
}
```

每个 MCP tool 的返回都包含 `status` 字段：

- `fresh` — 索引是最新的
- `stale` — 索引可能过期（文件在最近 N 秒内变更过）
- `unavailable` — 索引不存在或服务异常

## 7. 目录结构

```
server/code-intelligence/
├── index.ts                  # 主入口，初始化和导出
├── store.ts                  # SQLite 存储层
├── watcher.ts                # File watcher + 增量索引触发
├── indexer.ts                # 索引引擎（调度 parser + 存储）
├── skeleton.ts               # Layer 0 skeleton 生成
├── query.ts                  # 查询引擎（供 MCP tool 和注入使用）
├── fail-safe.ts              # 降级包装器
├── parsers/
│   ├── base.ts               # LanguageParser 接口
│   ├── registry.ts           # 语言注册表
│   └── typescript.ts         # TypeScript/JavaScript parser
├── mcp-tools/
│   ├── outline.ts            # code_intelligence_outline tool
│   ├── references.ts         # code_intelligence_references tool
│   ├── dependencies.ts       # code_intelligence_dependencies tool
│   └── search.ts             # code_intelligence_search tool
└── __tests__/                # 测试
```

## 8. 依赖

新增 npm 依赖：

- `web-tree-sitter` — AST 解析引擎（WASM 绑定，零编译依赖）
- `tree-sitter-wasms` 或各语言 `.wasm` 文件 — 语言 grammar
  - 首期：TypeScript, JavaScript, TSX, JSX
  - 后续：Python, Go, Rust, Java 等

已有可复用：

- `better-sqlite3` — 数据库
- `chokidar` — 文件监听

> **Native fallback 预留**：`LanguageParser` 接口不依赖具体绑定。
> 如果 WASM 性能不足，可以引入 `tree-sitter` (native) 作为后端，
> 只需实现一个新的 `NativeTreeSitterAdapter` 即可。

## 9. 启动流程

```
Server 启动
  ├── 正常启动流程（不阻塞）
  └── 后台启动 CodeIntelligenceService
        ├── 初始化 SQLite 表（如不存在）
        ├── 对已注册项目，启动 file watcher
        ├── 首次扫描：仅索引新/变更文件（对比 hash）
        └── 生成/更新 skeleton 缓存
```

关键：`CodeIntelligenceService` 的初始化不阻塞 server 启动。首次扫描在后台异步完成。扫描完成前，MCP tool 返回 `status: 'unavailable'`。

## 10. 已决策事项

| #   | 问题                | 决策                                                                             |
| --- | ------------------- | -------------------------------------------------------------------------------- |
| 1   | Skeleton token 预算 | 可配置，默认 2K tokens                                                           |
| 2   | 索引存储位置        | 统一单 DB                                                                        |
| 3   | Layer 0 注入时机    | 不自动注入，全部通过 MCP tool 按需获取                                           |
| 4   | tree-sitter 绑定    | web-tree-sitter (WASM)，预留 native fallback                                     |
| 5   | 索引粒度            | 全部（含函数体内部调用和局部变量）                                               |
| 6   | Skeleton 排序       | 多信号加权：引用数 × 0.4 + exported × 0.25 + 文件中心度 × 0.25 + kind 权重 × 0.1 |
| 7   | Worktree 策略       | copy-on-write：创建时复制 main 索引，独立修改                                    |

## 11. 待验证（PoC 阶段）

1. **WASM 性能基线** — web-tree-sitter 解析 CCUI 全量文件的实际耗时
2. **全量索引存储成本** — 含函数体内部信息后，DB 大小和查询速度
3. **Skeleton 质量** — 多信号加权排序输出的 skeleton 是否确实帮助 agent 导航
4. **copy-on-write 实现** — SQLite 层面高效复制项目索引的最佳方式（INSERT INTO ... SELECT？ATTACH？）
