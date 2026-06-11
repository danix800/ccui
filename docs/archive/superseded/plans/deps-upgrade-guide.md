---
kind: plan
status: done
owner: dingfei
created: 2026-03-11
updated: 2026-03-11
archived_from: docs/deps-upgrade/guide.md
---

# Node.js 依赖管理指南

本文档为 Claude Code UI 项目的依赖管理提供标准化流程和最佳实践。

## 目录

- [基本原则](#基本原则)
- [日常检查命令](#日常检查命令)
- [升级流程](#升级流程)
- [安全审计](#安全审计)
- [关键依赖清单](#关键依赖清单)
- [Major 版本升级检查表](#major-版本升级检查表)
- [依赖分类规范](#依赖分类规范)
- [锁文件管理](#锁文件管理)
- [自动化建议](#自动化建议)

---

## 基本原则

1. **锁文件必须提交** — `package-lock.json` 始终纳入版本控制
2. **CI 使用 `npm ci`** — 严格遵循锁文件，不做隐式升级
3. **升级分层推进** — patch → minor → major，逐层验证
4. **安全优先** — 有已知漏洞的依赖优先处理
5. **每次升级可回滚** — 在独立分支/worktree 中操作，验证通过后合并

---

## 日常检查命令

### 查看过期依赖

```bash
npm outdated
```

输出列说明：

| 列      | 含义                                   |
| ------- | -------------------------------------- |
| Current | 当前安装版本                           |
| Wanted  | 在 `package.json` 声明范围内的最新版本 |
| Latest  | npm registry 上的最新版本              |

- `Current < Wanted`：可通过 `npm update` 安全升级
- `Wanted < Latest`：需要修改 `package.json` 中的版本范围（通常是 major 升级）

### 安全审计

```bash
npm audit                    # 查看已知漏洞
npm audit --json             # JSON 格式（适合 CI 解析）
npm audit fix                # 自动修复 semver 兼容的漏洞
npm audit fix --dry-run      # 预览修复结果，不实际执行
```

### 依赖树分析

```bash
npm ls <package>             # 查看某个包在依赖树中的位置
npm ls --depth=0             # 只看直接依赖
npm explain <package>        # 解释为什么安装了某个包
```

---

## 升级流程

### Phase 1：Semver 兼容升级（低风险）

适用于 `Current < Wanted` 的依赖，即在 `package.json` 声明的版本范围内。

```bash
# 1. 创建独立分支
git checkout -b deps/patch-minor-upgrade

# 2. 升级所有 Wanted 范围内的依赖
npm update

# 3. 同时修复安全漏洞
npm audit fix

# 4. 验证
npm run check                # typecheck + lint + format
npm test                     # 单元测试
npm run build                # 构建验证

# 5. 提交
git add package.json package-lock.json
git commit -m "deps: upgrade patch/minor dependencies"
```

### Phase 2：指定依赖升级（中风险）

适用于单个或少量依赖的 minor/major 升级。

```bash
# 1. 查看目标包的 changelog
# 通常在 GitHub releases 页面或 CHANGELOG.md

# 2. 升级指定包
npm install <package>@<version>

# 3. 如果是 major 升级，检查 breaking changes 并修改代码

# 4. 验证（同 Phase 1 步骤 4）

# 5. 单独提交，commit message 说明升级原因
git commit -m "deps: upgrade <package> to v<version>

BREAKING: <简述 breaking change 及适配方式>"
```

### Phase 3：大型框架迁移（高风险）

适用于 React、Express、TailwindCSS 等核心框架的大版本升级。

```bash
# 1. 在独立 worktree 中操作
npm run worktree:create deps-react-19

# 2. 详细阅读官方迁移指南

# 3. 分步骤迁移，每步验证

# 4. 完成后通过 E2E 测试验证核心功能

# 5. rebase 合并回主分支
```

---

## 安全审计

### 漏洞严重度

| 级别     | 处理时效           | 说明                       |
| -------- | ------------------ | -------------------------- |
| critical | 立即               | 可被远程利用，影响生产环境 |
| high     | 1-3 天             | 有明确攻击路径             |
| moderate | 1-2 周             | 需特定条件才能触发         |
| low      | 下次常规升级时处理 | 理论风险，实际利用难度大   |

### 传递依赖漏洞

当漏洞出现在传递依赖（非直接依赖）中：

1. 先检查直接依赖是否有新版本修复了此问题：
   ```bash
   npm ls <vulnerable-package>
   ```
2. 如果直接依赖未更新，考虑使用 `overrides` 强制指定传递依赖版本：
   ```json
   // package.json
   {
     "overrides": {
       "<vulnerable-package>": ">=<fixed-version>"
     }
   }
   ```
3. `overrides` 是临时方案，待上游修复后应移除

### 误报处理

某些漏洞在本项目的使用场景下不构成实际威胁。此时可以：

1. 在升级分析文档中记录判断理由
2. 不要为了消除审计警告而引入不稳定的升级

---

## 关键依赖清单

以下依赖对项目核心功能有直接影响，升级时需额外谨慎：

### 运行时核心

| 包                               | 角色        | 升级注意事项                          |
| -------------------------------- | ----------- | ------------------------------------- |
| `@anthropic-ai/claude-agent-sdk` | AI 交互核心 | API 变化直接影响 session 管理、消息流 |
| `express`                        | HTTP 服务器 | 中间件兼容性、路由 API                |
| `better-sqlite3`                 | 数据库      | 原生模块，Node.js 版本绑定            |
| `ws`（通过 express）             | WebSocket   | 实时通信                              |
| `node-pty`                       | 伪终端      | 原生模块，平台相关                    |
| `jsonwebtoken`                   | 认证        | 安全敏感                              |

### 前端核心

| 包                      | 角色       | 升级注意事项            |
| ----------------------- | ---------- | ----------------------- |
| `react` / `react-dom`   | UI 框架    | 影响所有组件            |
| `react-router-dom`      | 路由       | URL 结构、导航逻辑      |
| `tailwindcss`           | 样式       | 配置系统、class 命名    |
| `@xterm/xterm` + addons | 终端渲染   | addon 版本需联动        |
| `@uiw/react-codemirror` | 代码编辑器 | @codemirror/\* 系列联动 |

### 原生模块

以下包包含 C/C++ 原生代码，升级 Node.js 版本时需重新编译：

- `better-sqlite3`
- `bcrypt`
- `node-pty`
- `sharp`

升级 Node.js 后务必执行：

```bash
npm rebuild
```

---

## Major 版本升级检查表

升级任何依赖的 major 版本前，逐项确认：

- [ ] 阅读官方 changelog / migration guide
- [ ] 确认新版本对 Node.js 版本的要求
- [ ] 确认与其他依赖的兼容性（peer dependencies）
- [ ] 确认 `@types/*` 类型包是否需要同步升级
- [ ] 在独立分支中执行升级
- [ ] `npm run check` 通过
- [ ] `npm test` 通过
- [ ] `npm run build` 通过
- [ ] 手动测试核心功能（session 创建、消息收发、终端、代码编辑器）
- [ ] 在升级分析文档中记录变更

---

## 依赖分类规范

### dependencies vs devDependencies

严格区分：

- **dependencies** — 运行时必需（服务器启动、API 处理、前端渲染）
- **devDependencies** — 仅开发/构建/测试需要

生产部署时使用：

```bash
npm ci --omit=dev
```

### 定期清理

检查是否有依赖已不再使用：

```bash
# 使用 depcheck 工具
npx depcheck
```

对于不再需要的依赖，及时移除：

```bash
npm uninstall <package>
```

---

## 锁文件管理

### 必须做的

- `package-lock.json` 提交到 git
- 冲突时通过 `npm install` 重新生成（不要手动编辑）
- CI 环境使用 `npm ci`

### 不要做的

- 不要手动编辑 `package-lock.json`
- 不要在 `.gitignore` 中忽略它
- 不要在不同 Node.js 版本间混用（可能导致 lockfile 格式差异）

---

## 自动化建议

### GitHub Dependabot

如果项目托管在 GitHub，创建 `.github/dependabot.yml`：

```yaml
version: 2
updates:
  - package-ecosystem: 'npm'
    directory: '/'
    schedule:
      interval: 'weekly'
    open-pull-requests-limit: 10
    groups:
      minor-and-patch:
        update-types:
          - 'minor'
          - 'patch'
      major:
        update-types:
          - 'major'
```

### Renovate（功能更强）

创建 `renovate.json`：

```json
{
  "extends": ["config:recommended"],
  "schedule": ["every weekend"],
  "packageRules": [
    {
      "matchUpdateTypes": ["patch"],
      "automerge": true
    },
    {
      "matchUpdateTypes": ["minor"],
      "groupName": "minor dependencies"
    },
    {
      "matchPackageNames": ["@anthropic-ai/*"],
      "groupName": "anthropic sdk",
      "automerge": false
    },
    {
      "matchPackageNames": ["react", "react-dom", "@types/react", "@types/react-dom"],
      "groupName": "react",
      "automerge": false
    }
  ]
}
```

### 建议的定期节奏

| 频率   | 操作                             |
| ------ | -------------------------------- |
| 每周   | `npm audit`，修复 critical/high  |
| 每两周 | `npm outdated`，升级 patch/minor |
| 每月   | 评估是否有 major 升级需要规划    |
| 每季度 | 全面依赖审查，清理无用依赖       |

---

## 参考资料

- [npm 官方文档 - package-lock.json](https://docs.npmjs.com/cli/v10/configuring-npm/package-lock-json)
- [npm audit 文档](https://docs.npmjs.com/cli/v10/commands/npm-audit)
- [Semantic Versioning 规范](https://semver.org/)
- [Node.js 版本发布计划](https://nodejs.org/en/about/releases/)
