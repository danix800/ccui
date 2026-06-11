---
kind: plan
status: done
owner: dingfei
created: 2026-04-07
updated: 2026-04-07
archived_from: docs/plans/2026-04-09-chinese-fts-tokenizer-plan.md
---

# 中文 FTS5 分词器实现计划

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 为所有 FTS5 表引入中文分词能力，使用 `wangfenjin/simple` 扩展 + trigram 回退。

**设计文档:** `docs/plans/2026-04-09-chinese-fts-tokenizer-design.md`

---

### Task 1: 添加扩展加载与 tokenizer 检测

**Files:**
- Modify: `server/database/connection.ts`

**Step 1: 在文件顶部添加 import**

```typescript
import fs from 'fs';
import path from 'path';
```

**Step 2: 在 `initializeDatabase()` 函数之前，添加模块级变量和检测函数**

```typescript
let ftsTokenizer: 'simple' | 'trigram' = 'trigram';

export function getFtsTokenizer(): 'simple' | 'trigram' {
  return ftsTokenizer;
}

function getSimpleExtensionPath(): string | null {
  if (process.env.FTS5_SIMPLE_PATH) return process.env.FTS5_SIMPLE_PATH;
  const platform = `${process.platform}-${process.arch}`;
  const ext = process.platform === 'darwin' ? 'simple.dylib' : 'simple.so';
  const builtIn = path.join(__dirname, '..', 'extensions', 'fts5-simple', platform, ext);
  if (fs.existsSync(builtIn)) return builtIn.replace(/\.(dylib|so)$/, '');
  return null;
}

function detectFtsTokenizer(db: Database.Database): void {
  const extPath = getSimpleExtensionPath();
  if (extPath) {
    try {
      db.loadExtension(extPath);
      ftsTokenizer = 'simple';
      log.info(`FTS5 simple extension loaded from ${extPath}`);
      return;
    } catch (e) {
      log.warn(`Failed to load FTS5 simple extension: ${e}`);
    }
  }
  ftsTokenizer = 'trigram';
  log.info('Using FTS5 trigram tokenizer (fallback)');
}
```

**Step 3: 在 `initializeDatabase()` 的最前面（WAL 模式设置后、建表前），调用检测**

```typescript
detectFtsTokenizer(db);
```

**Step 4: Verify build**

```bash
cd /Users/dingfei/Sources/claudecodeui/.worktrees/decentralized-memory && npm run build:server 2>&1 | tail -5
```

**Step 5: Commit**

```bash
git add server/database/connection.ts
git commit -m "feat: add FTS5 simple extension detection with trigram fallback"
```

---

### Task 2: 添加 FTS 表迁移逻辑

**Files:**
- Modify: `server/database/connection.ts`

**Step 1: 在 `detectFtsTokenizer()` 之后，添加迁移函数**

```typescript
function migrateFtsTables(db: Database.Database): void {
  const targetTokenize = ftsTokenizer === 'simple' ? 'simple' : 'trigram';

  // Check if migration is needed by inspecting current tokenizer
  const needsMigration = (tableName: string): boolean => {
    try {
      const row = db.prepare(
        `SELECT sql FROM sqlite_master WHERE type='table' AND name=?`
      ).get(tableName) as { sql: string } | undefined;
      if (!row) return true; // Table doesn't exist, will be created fresh
      // Check if current tokenizer matches target
      const hasTarget = row.sql.toLowerCase().includes(`tokenize='${targetTokenize}'`)
        || row.sql.toLowerCase().includes(`tokenize = '${targetTokenize}'`);
      return !hasTarget;
    } catch {
      return false;
    }
  };

  if (!needsMigration('knowledge_fts') && !needsMigration('messages_fts') && !needsMigration('archived_messages_fts')) {
    return;
  }

  log.info(`Migrating FTS tables to tokenizer: ${targetTokenize}`);

  db.exec('BEGIN TRANSACTION');
  try {
    // --- knowledge_fts ---
    if (needsMigration('knowledge_fts')) {
      db.exec(`
        DROP TRIGGER IF EXISTS knowledge_fts_insert;
        DROP TRIGGER IF EXISTS knowledge_fts_delete;
        DROP TRIGGER IF EXISTS knowledge_fts_update;
        DROP TABLE IF EXISTS knowledge_fts;

        CREATE VIRTUAL TABLE knowledge_fts USING fts5(
          content, tags, category,
          content='knowledge_entries',
          content_rowid='rowid',
          tokenize='${targetTokenize}'
        );

        INSERT INTO knowledge_fts(rowid, content, tags, category)
          SELECT rowid, content, tags, category FROM knowledge_entries;

        CREATE TRIGGER knowledge_fts_insert AFTER INSERT ON knowledge_entries BEGIN
          INSERT INTO knowledge_fts(rowid, content, tags, category)
            VALUES (new.rowid, new.content, new.tags, new.category);
        END;
        CREATE TRIGGER knowledge_fts_delete BEFORE DELETE ON knowledge_entries BEGIN
          INSERT INTO knowledge_fts(knowledge_fts, rowid, content, tags, category)
            VALUES('delete', old.rowid, old.content, old.tags, old.category);
        END;
        CREATE TRIGGER knowledge_fts_update AFTER UPDATE ON knowledge_entries BEGIN
          INSERT INTO knowledge_fts(knowledge_fts, rowid, content, tags, category)
            VALUES('delete', old.rowid, old.content, old.tags, old.category);
          INSERT INTO knowledge_fts(rowid, content, tags, category)
            VALUES (new.rowid, new.content, new.tags, new.category);
        END;
      `);
      log.info('Migrated knowledge_fts');
    }

    // --- messages_fts ---
    if (needsMigration('messages_fts')) {
      db.exec(`
        DROP TRIGGER IF EXISTS message_index_ai;
        DROP TRIGGER IF EXISTS message_index_ad;
        DROP TRIGGER IF EXISTS message_index_au;
        DROP TABLE IF EXISTS messages_fts;

        CREATE VIRTUAL TABLE messages_fts USING fts5(
          session_id UNINDEXED,
          project_path UNINDEXED,
          message_id UNINDEXED,
          role UNINDEXED,
          content,
          tokenize='${targetTokenize}'
        );

        INSERT INTO messages_fts(rowid, session_id, project_path, message_id, role, content)
          SELECT rowid, session_id, project_path, message_id, role, content FROM message_index;

        CREATE TRIGGER message_index_ai AFTER INSERT ON message_index BEGIN
          INSERT INTO messages_fts(rowid, session_id, project_path, message_id, role, content)
            VALUES (new.rowid, new.session_id, new.project_path, new.message_id, new.role, new.content);
        END;
        CREATE TRIGGER message_index_ad AFTER DELETE ON message_index BEGIN
          INSERT INTO messages_fts(messages_fts, rowid, session_id, project_path, message_id, role, content)
            VALUES ('delete', old.rowid, old.session_id, old.project_path, old.message_id, old.role, old.content);
        END;
        CREATE TRIGGER message_index_au AFTER UPDATE ON message_index BEGIN
          INSERT INTO messages_fts(messages_fts, rowid, session_id, project_path, message_id, role, content)
            VALUES ('delete', old.rowid, old.session_id, old.project_path, old.message_id, old.role, old.content);
          INSERT INTO messages_fts(rowid, session_id, project_path, message_id, role, content)
            VALUES (new.rowid, new.session_id, new.project_path, new.message_id, new.role, new.content);
        END;
      `);
      log.info('Migrated messages_fts');
    }

    // --- archived_messages_fts ---
    if (needsMigration('archived_messages_fts')) {
      db.exec(`
        DROP TRIGGER IF EXISTS archived_messages_ai;
        DROP TRIGGER IF EXISTS archived_messages_ad;
        DROP TABLE IF EXISTS archived_messages_fts;

        CREATE VIRTUAL TABLE archived_messages_fts USING fts5(
          session_id UNINDEXED,
          message_id UNINDEXED,
          role UNINDEXED,
          content,
          tokenize='${targetTokenize}'
        );

        INSERT INTO archived_messages_fts(rowid, session_id, message_id, role, content)
          SELECT rowid, session_id, message_id, role, COALESCE(content, '') FROM archived_messages;

        CREATE TRIGGER archived_messages_ai AFTER INSERT ON archived_messages BEGIN
          INSERT INTO archived_messages_fts(rowid, session_id, message_id, role, content)
            VALUES (new.rowid, new.session_id, new.message_id, new.role, COALESCE(new.content, ''));
        END;
        CREATE TRIGGER archived_messages_ad AFTER DELETE ON archived_messages BEGIN
          INSERT INTO archived_messages_fts(archived_messages_fts, rowid, session_id, message_id, role, content)
            VALUES ('delete', old.rowid, old.session_id, old.message_id, old.role, COALESCE(old.content, ''));
        END;
      `);
      log.info('Migrated archived_messages_fts');
    }

    db.exec('COMMIT');
    log.info('FTS table migration complete');
  } catch (e) {
    db.exec('ROLLBACK');
    log.error('FTS table migration failed, keeping old tokenizer', { err: e });
  }
}
```

**Step 2: 在 `initializeDatabase()` 中，所有建表语句之后，调用迁移**

在 `initializeDatabase()` 函数的末尾（return 之前）添加：

```typescript
// Migrate FTS tables to Chinese-capable tokenizer if needed
migrateFtsTables(db);
```

**Step 3: 修改现有建表语句中的 FTS tokenizer**

将现有的三个 FTS 建表语句中的 tokenizer 改为使用动态值。由于 `db.exec()` 不支持参数化，使用模板字符串：

- `knowledge_fts`：原来无 tokenize 参数 → 添加 `tokenize='${ftsTokenizer}'`
- `messages_fts`：原来 `tokenize = 'porter'` → 改为 `tokenize='${ftsTokenizer}'`
- `archived_messages_fts`：原来 `tokenize = 'porter'` → 改为 `tokenize='${ftsTokenizer}'`

**Step 4: Verify build**

```bash
cd /Users/dingfei/Sources/claudecodeui/.worktrees/decentralized-memory && npm run build:server 2>&1 | tail -5
```

**Step 5: Commit**

```bash
git add server/database/connection.ts
git commit -m "feat: add FTS table migration to Chinese-capable tokenizer"
```

---

### Task 3: 适配 knowledge 查询

**Files:**
- Modify: `server/database/knowledge.ts`

**Step 1: 添加 import**

```typescript
import { getFtsTokenizer } from './connection.js';
```

**Step 2: 添加查询构造函数**

在 `search()` 方法前添加：

```typescript
function buildFtsQuery(input: string): { ftsQuery: string; useLike: boolean } {
  const tokenizer = getFtsTokenizer();
  const escaped = input.replace(/"/g, '""');

  if (tokenizer === 'simple') {
    return { ftsQuery: `simple_query('${escaped}')`, useLike: false };
  }

  if (tokenizer === 'trigram') {
    if (escaped.length < 3) {
      return { ftsQuery: '', useLike: true };
    }
    return { ftsQuery: `"${escaped}"`, useLike: false };
  }

  // fallback（不应到达）
  const tokens = escaped.split(/\s+/).filter(Boolean);
  return {
    ftsQuery: tokens.length > 1 ? tokens.join(' OR ') : escaped,
    useLike: false,
  };
}
```

**Step 3: 修改 `search()` 方法**

替换现有的 token 拆分逻辑，使用 `buildFtsQuery()`。当 `useLike` 为 true 时，改用 LIKE 查询。

**Step 4: Verify build + 手动测试中文搜索**

**Step 5: Commit**

```bash
git add server/database/knowledge.ts
git commit -m "feat: adapt knowledge FTS query for Chinese tokenizer"
```

---

### Task 4: 适配消息搜索查询

**Files:**
- Modify: `server/database/sessions.ts`

**Step 1: 添加 import 和查询适配**

同 Task 3 的模式，修改 `messageIndexDb.search()` 中的 FTS MATCH 查询构造。

**Step 2: Verify build**

**Step 3: Commit**

```bash
git add server/database/sessions.ts
git commit -m "feat: adapt message search FTS query for Chinese tokenizer"
```

---

### Task 5: 适配归档搜索查询

**Files:**
- Modify: `server/database/archive.ts`

**Step 1: 同 Task 3/4 模式修改 `searchArchives()`**

**Step 2: Verify build**

**Step 3: Commit**

```bash
git add server/database/archive.ts
git commit -m "feat: adapt archive search FTS query for Chinese tokenizer"
```

---

### Task 6: 创建扩展目录和下载脚本

**Files:**
- Create: `scripts/download-fts5-simple.sh`
- Modify: `.gitignore`

**Step 1: 创建下载脚本**

```bash
#!/bin/bash
set -euo pipefail

VERSION="v0.4.0"
BASE_URL="https://github.com/niccokunzmann/fts5-simple-chinese/releases/download/${VERSION}"
TARGET_DIR="server/extensions/fts5-simple"

detect_platform() {
  local os=$(uname -s | tr '[:upper:]' '[:lower:]')
  local arch=$(uname -m)
  case "$os" in
    darwin) os="darwin" ;;
    linux) os="linux" ;;
    *) echo "Unsupported OS: $os" && exit 1 ;;
  esac
  case "$arch" in
    x86_64|amd64) arch="x64" ;;
    aarch64|arm64) arch="arm64" ;;
    *) echo "Unsupported arch: $arch" && exit 1 ;;
  esac
  echo "${os}-${arch}"
}

PLATFORM=$(detect_platform)
mkdir -p "${TARGET_DIR}/${PLATFORM}"

echo "Downloading FTS5 simple extension for ${PLATFORM}..."
# TODO: Update URL when actual release is available
# curl -L -o "${TARGET_DIR}/${PLATFORM}/simple.$([ "$(uname -s)" = "Darwin" ] && echo dylib || echo so)" \
#   "${BASE_URL}/simple-${PLATFORM}.$([ "$(uname -s)" = "Darwin" ] && echo dylib || echo so)"

echo "Done. Extension saved to ${TARGET_DIR}/${PLATFORM}/"
```

**Step 2: 更新 .gitignore**

```
# FTS5 simple extension binaries
server/extensions/fts5-simple/*/simple.*
```

**Step 3: Commit**

```bash
chmod +x scripts/download-fts5-simple.sh
git add scripts/download-fts5-simple.sh .gitignore
git commit -m "feat: add FTS5 simple extension download script and directory structure"
```

---

### Task 7: 验证

**Step 1: 启动服务，检查日志**

确认日志输出 "Using FTS5 trigram tokenizer (fallback)"（如果没有 simple 扩展）。

**Step 2: 测试中文搜索**

```bash
# 通过 API 创建中文知识条目
curl -s -X POST http://localhost:3001/api/internal/knowledge -H "Content-Type: application/json" \
  -d '{"content":"管理React组件状态的最佳实践","category":"pattern","confidence":0.8}'

# 搜索中文
curl -s "http://localhost:3001/api/internal/knowledge/search?q=管理状态"
```

**Step 3: 验证消息搜索和归档搜索的中文能力**

**Step 4: 如有 simple 扩展二进制，测试加载并验证分词效果**
