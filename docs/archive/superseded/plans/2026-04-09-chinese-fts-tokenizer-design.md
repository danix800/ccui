---
kind: plan
status: done
owner: dingfei
created: 2026-04-07
updated: 2026-04-07
archived_from: docs/plans/2026-04-09-chinese-fts-tokenizer-design.md
---

# 中文 FTS5 分词器设计

## 概述

CKS 的三张 FTS5 全文索引表均无法正确检索中文内容。需要引入中文分词扩展，在所有 FTS 表上启用中文搜索能力。

## 问题分析

### 现状

| FTS 表 | 当前 tokenizer | 问题 |
|--------|---------------|------|
| `knowledge_fts` | 默认 `unicode61` | 中文按单字拆分，"管理状态" → `管 OR 理 OR 状 OR 态`，匹配大量无关条目 |
| `messages_fts` | `porter` | 英文词干分析器，完全忽略中文 token |
| `archived_messages_fts` | `porter` | 同上 |

### 根因

FTS5 默认 tokenizer（`unicode61`）和 `porter` 都不理解中文词边界。中文没有空格分隔词语，需要专门的分词器。

## 方案：`wangfenjin/simple` 扩展 + trigram 回退

### 架构

```
启动时检测
    ├─ simple 扩展可用 → 使用 simple tokenizer（中文分词 + 拼音）
    └─ simple 不可用 → 使用 trigram tokenizer（3字符滑窗，内置）
```

### 为什么选这个方案

- **simple**：专为 SQLite FTS5 设计的中文分词扩展，支持中文分词 + 拼音搜索，有 macOS/Linux 预编译二进制
- **trigram**：FTS5 内置 tokenizer，按 3 字符滑动窗口索引，无需外部依赖，中文搜索可用（≥3 字符查询）
- **回退机制**：simple 扩展需要加载 `.dylib/.so`，某些环境可能不可用；trigram 作为保底方案确保基本可用

## 详细设计

### 1. 扩展加载与检测

在 `server/database/connection.ts` 的 `initializeDatabase()` 中，建表前执行：

```typescript
// --- FTS5 中文分词扩展检测 ---
let ftsTokenizer: 'simple' | 'trigram' | 'porter' = 'porter'; // 当前默认

function detectFtsTokenizer(db: Database): 'simple' | 'trigram' {
  const extPath = getSimpleExtensionPath();
  if (extPath) {
    try {
      db.loadExtension(extPath);
      log.info(`FTS5 simple extension loaded from ${extPath}`);
      return 'simple';
    } catch (e) {
      log.warn(`Failed to load FTS5 simple extension: ${e}`);
    }
  }
  log.info('Using FTS5 trigram tokenizer (fallback)');
  return 'trigram';
}

function getSimpleExtensionPath(): string | null {
  // 1. 环境变量覆盖
  if (process.env.FTS5_SIMPLE_PATH) return process.env.FTS5_SIMPLE_PATH;

  // 2. 项目内置路径
  const platform = `${process.platform}-${process.arch}`;
  const builtIn = path.join(__dirname, '..', 'extensions', 'fts5-simple', platform, 'simple');
  if (fs.existsSync(builtIn)) return builtIn;
  if (fs.existsSync(builtIn + '.dylib')) return builtIn;
  if (fs.existsSync(builtIn + '.so')) return builtIn;

  // 3. 不可用
  return null;
}
```

检测结果存为模块级变量 `ftsTokenizer`，供查询层使用。

### 2. FTS 表迁移策略

FTS5 的 tokenizer 在 `CREATE VIRTUAL TABLE` 时固定，无法 ALTER。切换 tokenizer 需要 DROP → CREATE → 重新填充。

#### 迁移检测

启动时检查现有 FTS 表的 tokenizer 是否与目标一致：

```sql
SELECT sql FROM sqlite_master WHERE name = 'knowledge_fts';
-- 返回 CREATE 语句，检查是否包含目标 tokenizer
```

如果不一致，执行迁移。

#### 迁移流程（事务内）

```sql
-- 1. 删除旧触发器
DROP TRIGGER IF EXISTS knowledge_fts_insert;
DROP TRIGGER IF EXISTS knowledge_fts_delete;
DROP TRIGGER IF EXISTS knowledge_fts_update;

-- 2. 删除旧 FTS 表
DROP TABLE IF EXISTS knowledge_fts;

-- 3. 创建新 FTS 表（以 simple 为例）
CREATE VIRTUAL TABLE knowledge_fts USING fts5(
    content, tags, category,
    content='knowledge_entries',
    content_rowid='rowid',
    tokenize='simple'
);

-- 4. 从源表填充
INSERT INTO knowledge_fts(rowid, content, tags, category)
  SELECT rowid, content, tags, category FROM knowledge_entries;

-- 5. 重建触发器（与现有逻辑相同）
CREATE TRIGGER knowledge_fts_insert AFTER INSERT ON knowledge_entries BEGIN ... END;
CREATE TRIGGER knowledge_fts_delete BEFORE DELETE ON knowledge_entries BEGIN ... END;
CREATE TRIGGER knowledge_fts_update AFTER UPDATE ON knowledge_entries BEGIN ... END;
```

三张 FTS 表的迁移：

| FTS 表 | 源表 | 内容同步方式 | 填充 SQL |
|--------|------|------------|----------|
| `knowledge_fts` | `knowledge_entries` | `content=` 模式 + 触发器 | `SELECT rowid, content, tags, category FROM knowledge_entries` |
| `messages_fts` | `message_index` | 独立表 + 触发器 | `SELECT rowid, session_id, project_path, message_id, role, content FROM message_index` |
| `archived_messages_fts` | `archived_messages` | 独立表 + 触发器 | `SELECT rowid, session_id, message_id, role, COALESCE(content,'') FROM archived_messages` |

**注意**：`messages_fts` 和 `archived_messages_fts` 不使用 `content=` 同步模式，它们是独立的 FTS 表，通过触发器从源表同步。迁移时需要保留这种模式。

#### tokenize 参数

- **simple**：`tokenize='simple'`
- **trigram**：`tokenize='trigram'`

simple tokenizer 同时支持中文分词和英文分词，替代 porter 不会导致英文搜索退化（simple 内置英文 tokenize 能力）。trigram 对中英文都有效（3字符窗口不区分语言）。

### 3. 查询适配

当前 `knowledge.ts` 的 `search()` 方法手动拆分 token：

```typescript
// 现有逻辑（有问题）
const tokens = sanitized.split(/\s+/).filter(Boolean);
const ftsQuery = tokens.length > 1 ? tokens.join(' OR ') : sanitized;
```

需要按 tokenizer 类型适配查询构造：

```typescript
import { getFtsTokenizer } from '../database/connection.js';

function buildFtsQuery(input: string): string | null {
  const tokenizer = getFtsTokenizer();
  const escaped = input.replace(/"/g, '""');

  if (tokenizer === 'simple') {
    // simple 提供 simple_query() 函数，自动处理中英文分词
    return `simple_query('${escaped}')`;
  }

  if (tokenizer === 'trigram') {
    // trigram 要求最少 3 字符
    if (escaped.length < 3) return null; // 信号：用 LIKE fallback
    return `"${escaped}"`;
  }

  // unicode61/porter fallback（原逻辑）
  const tokens = escaped.split(/\s+/).filter(Boolean);
  return tokens.length > 1 ? tokens.join(' OR ') : escaped;
}
```

当 `buildFtsQuery()` 返回 `null`（trigram 短查询），退化为 LIKE 查询：

```sql
SELECT * FROM knowledge_entries WHERE content LIKE '%查询%'
```

同样需要修改 `sessions.ts` 的 `messageIndexDb.search()` 和 `archive.ts` 的 `archiveDb.searchArchives()`。

### 4. 扩展分发

#### 目录结构

```
server/extensions/fts5-simple/
├── darwin-arm64/simple.dylib
├── darwin-x64/simple.dylib
├── linux-x64/simple.so
└── linux-arm64/simple.so
```

#### 获取方式

提供下载脚本 `scripts/download-fts5-simple.sh`：

```bash
#!/bin/bash
# 从 GitHub releases 下载预编译的 simple 扩展
VERSION="v0.4.0"
PLATFORM="$(uname -s)-$(uname -m)"
# ... 下载到 server/extensions/fts5-simple/$PLATFORM/
```

#### .gitignore

二进制文件不进 git：

```
server/extensions/fts5-simple/*/simple.*
```

#### 环境变量覆盖

`FTS5_SIMPLE_PATH` 环境变量允许用户指定自定义路径，适用于：
- 系统级安装的扩展
- Docker 镜像中预装的扩展
- CI/CD 环境

## 实现范围

| 层 | 改动 | 文件 |
|---|------|------|
| 数据库初始化 | 扩展检测 + FTS 表迁移 | `server/database/connection.ts` |
| 查询层 | 按 tokenizer 适配 FTS 查询 | `server/database/knowledge.ts` |
| 查询层 | 消息搜索查询适配 | `server/database/sessions.ts` |
| 查询层 | 归档搜索查询适配 | `server/database/archive.ts` |
| 扩展分发 | 下载脚本 + 目录结构 | `scripts/download-fts5-simple.sh` |
| 配置 | .gitignore + 环境变量 | `.gitignore` |

## 不在范围内

- 拼音搜索支持（simple 扩展内置，但前端 UI 无需改动）
- FTS5 高亮/摘要优化（现有 snippet() 用法不变）
- 自定义词典（simple 扩展支持，但初期不需要）
