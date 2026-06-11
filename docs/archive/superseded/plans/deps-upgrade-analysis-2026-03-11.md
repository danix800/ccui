---
kind: plan
status: done
owner: dingfei
created: 2026-03-11
updated: 2026-03-11
archived_from: docs/deps-upgrade/analysis-2026-03-11.md
---

# 依赖升级分析报告

**项目**: Claude Code UI (fork from siteboon/claudecodeui)
**分析时间**: 2026-03-11
**Node.js 版本**: v22.x
**npm 版本**: v10.x

---

## 背景

本项目派生自上游 `https://github.com/siteboon/claudecodeui/`，经过大量重构后已完全脱离上游维护基础，依赖管理需自主负责。本报告为首次全面依赖审查。

---

## 现状总览

| 指标                             | 数值   |
| -------------------------------- | ------ |
| 直接依赖（dependencies）         | 41 个  |
| 开发依赖（devDependencies）      | 29 个  |
| 有新版本可用                     | 59 个  |
| 在 semver 范围内可升级（Wanted） | ~35 个 |
| 需要 major 升级才能到最新        | ~20 个 |
| 安全漏洞总数                     | 30 个  |
| 其中 critical                    | 1 个   |
| 其中 high                        | 14 个  |
| 其中 moderate                    | 11 个  |
| 其中 low                         | 4 个   |

---

## 安全漏洞详情

### Critical

| 包                  | 漏洞                            | 影响     | 修复方式        |
| ------------------- | ------------------------------- | -------- | --------------- |
| `basic-ftp` < 5.2.0 | 路径遍历（GHSA-5rq4-664w-9x2c） | 传递依赖 | `npm audit fix` |

### High（14 个）

| 包                        | 漏洞                                      | 来源                        | 修复方式                            |
| ------------------------- | ----------------------------------------- | --------------------------- | ----------------------------------- |
| `react-router-dom` 6.30.1 | XSS via Open Redirects                    | 直接依赖                    | `npm update`（→ 6.30.3）            |
| `multer` ≤ 2.1.0          | DoS（3 个漏洞：资源耗尽 / 未清理 / 递归） | 直接依赖                    | `npm update`（→ 2.1.1）             |
| `jws` < 3.2.3             | HMAC 签名验证绕过                         | `jsonwebtoken` 传递         | `npm audit fix`                     |
| `rollup` 4.0.0-4.58.0     | 路径遍历任意文件写入                      | `vite` 传递                 | `npm update`（vite → 7.3.1）        |
| `tar` ≤ 7.5.10            | 多个路径遍历/符号链接漏洞（6 个 CVE）     | `node-gyp` / `sqlite3` 传递 | `npm audit fix --force`（breaking） |
| `tar-fs` 2.0.0-2.1.3      | 符号链接验证绕过                          | 传递依赖                    | `npm audit fix`                     |
| `minimatch` ≤ 3.1.3       | ReDoS（3 个变种）                         | 多个包传递                  | `npm audit fix`                     |
| `glob` 10.2.0-10.4.5      | 命令注入                                  | 传递依赖                    | `npm audit fix`                     |

### Moderate（11 个）

| 包                                 | 漏洞                           | 来源                            |
| ---------------------------------- | ------------------------------ | ------------------------------- |
| `qs` ≤ 6.14.1                      | DoS（arrayLimit 绕过，2 个）   | `express` / `body-parser` 传递  |
| `vite` 7.1.0-7.1.10                | server.fs.deny 绕过（Windows） | 直接依赖                        |
| `undici` < 6.23.0                  | HTTP 解压缩链 DoS              | `release-it` 传递               |
| `ajv` < 6.14.0                     | ReDoS（$data 选项）            | 传递依赖                        |
| `lodash` 4.x                       | 原型污染（unset/omit）         | 传递依赖                        |
| `mdast-util-to-hast` 13.0.0-13.2.0 | 未清理 class 属性              | `react-markdown` 传递           |
| `prismjs` < 1.30.0                 | DOM Clobbering                 | `react-syntax-highlighter` 传递 |
| `js-yaml` < 3.14.2                 | 原型污染（merge）              | 传递依赖                        |

---

## 过期依赖完整清单

### 可直接升级（Wanted 范围内，无 breaking change）

| 包                                 | Current | Wanted   | 类型 |
| ---------------------------------- | ------- | -------- | ---- |
| `@codemirror/lang-html`            | 6.4.9   | 6.4.11   | dep  |
| `@codemirror/lang-javascript`      | 6.2.4   | 6.2.5    | dep  |
| `@codemirror/lang-markdown`        | 6.3.3   | 6.5.0    | dep  |
| `@codemirror/merge`                | 6.11.1  | 6.12.0   | dep  |
| `@octokit/rest`                    | 22.0.0  | 22.0.1   | dep  |
| `@tailwindcss/typography`          | 0.5.16  | 0.5.19   | dep  |
| `@uiw/react-codemirror`            | 4.24.1  | 4.25.8   | dep  |
| `better-sqlite3`                   | 12.2.0  | 12.6.2   | dep  |
| `cors`                             | 2.8.5   | 2.8.6    | dep  |
| `i18next`                          | 25.7.4  | 25.8.17  | dep  |
| `i18next-browser-languagedetector` | 8.2.0   | 8.2.1    | dep  |
| `jsonwebtoken`                     | 9.0.2   | 9.0.3    | dep  |
| `katex`                            | 0.16.25 | 0.16.38  | dep  |
| `mime-types`                       | 3.0.1   | 3.0.2    | dep  |
| `multer`                           | 2.0.2   | 2.1.1    | dep  |
| `postcss`                          | 8.5.6   | 8.5.8    | dev  |
| `react-dropzone`                   | 14.3.8  | 14.4.1   | dep  |
| `react-i18next`                    | 16.5.3  | 16.5.6   | dep  |
| `react-router-dom`                 | 6.30.1  | 6.30.3   | dep  |
| `sharp`                            | 0.34.3  | 0.34.5   | dev  |
| `tailwind-merge`                   | 3.3.1   | 3.5.0    | dep  |
| `autoprefixer`                     | 10.4.21 | 10.4.27  | dev  |
| `@eslint/js`                       | 9.39.2  | 9.39.4   | dev  |
| `eslint`                           | 9.39.2  | 9.39.4   | dev  |
| `jest`                             | 30.2.0  | 30.3.0   | dev  |
| `lint-staged`                      | 16.2.7  | 16.3.3   | dev  |
| `release-it`                       | 19.0.5  | 19.2.4   | dev  |
| `typescript-eslint`                | 8.55.0  | 8.57.0   | dev  |
| `vite`                             | 7.1.8   | 7.3.1    | dev  |
| `@types/node`                      | 22.19.7 | 22.19.15 | dev  |
| `@types/react`                     | 18.3.23 | 18.3.28  | dev  |
| `@anthropic-ai/claude-agent-sdk`   | 0.1.29  | 0.1.77   | dep  |
| `express`                          | 4.21.2  | 4.22.1   | dep  |

### 需要 Major 升级

| 包                                  | Current | Latest      | Breaking Change 要点                              |
| ----------------------------------- | ------- | ----------- | ------------------------------------------------- |
| `@anthropic-ai/claude-agent-sdk`    | 0.1.29  | **0.2.72**  | 0.2.x API 重构，需对照 changelog                  |
| `react` / `react-dom`               | 18.3.1  | **19.2.4**  | 并发模式默认开启、`use()` hook、Server Components |
| `@types/react` / `@types/react-dom` | 18.x    | **19.x**    | 需随 React 19 同步升级                            |
| `express`                           | 4.21.2  | **5.2.1**   | 路由、中间件 API 变化                             |
| `tailwindcss`                       | 3.4.17  | **4.2.1**   | 配置方式完全重写（CSS-first）                     |
| `react-router-dom`                  | 6.30.1  | **7.13.1**  | Loader/Action API、createBrowserRouter 变化       |
| `@xterm/xterm`                      | 5.5.0   | **6.0.0**   | API 重构，4 个 addon 需联动升级                   |
| `@xterm/addon-clipboard`            | 0.1.0   | **0.2.0**   | 随 xterm 6.x 联动                                 |
| `@xterm/addon-fit`                  | 0.10.0  | **0.11.0**  | 随 xterm 6.x 联动                                 |
| `@xterm/addon-web-links`            | 0.11.0  | **0.12.0**  | 随 xterm 6.x 联动                                 |
| `@xterm/addon-webgl`                | 0.18.0  | **0.19.0**  | 随 xterm 6.x 联动                                 |
| `@vitejs/plugin-react`              | 4.7.0   | **5.1.4**   | 需配合 Vite 版本评估                              |
| `eslint`                            | 9.39.2  | **10.0.3**  | 配置格式变化                                      |
| `@eslint/js`                        | 9.39.2  | **10.0.1**  | 随 eslint 10.x 联动                               |
| `eslint-plugin-react-hooks`         | 5.2.0   | **7.0.1**   | 规则变化                                          |
| `eslint-plugin-react-refresh`       | 0.4.26  | **0.5.2**   | 配置变化                                          |
| `globals`                           | 15.15.0 | **17.4.0**  | 导出结构变化                                      |
| `concurrently`                      | 8.2.2   | **9.2.1**   | CLI 参数变化                                      |
| `chokidar`                          | 4.0.3   | **5.0.0**   | API 简化                                          |
| `node-fetch`                        | 2.7.0   | **3.3.2**   | ESM-only，CJS 不兼容                              |
| `node-gyp`                          | 10.3.1  | **12.2.0**  | Python/编译工具链要求变化                         |
| `@types/bcrypt`                     | 5.0.2   | **6.0.0**   | 类型签名变化                                      |
| `@types/express`                    | 4.17.25 | **5.0.6**   | 随 express 5.x 联动                               |
| `@types/mime-types`                 | 2.1.4   | **3.0.1**   | 随 mime-types 联动                                |
| `@types/multer`                     | 1.4.13  | **2.1.0**   | 随 multer 联动                                    |
| `@types/supertest`                  | 6.0.3   | **7.2.0**   | 类型变化                                          |
| `@openai/codex-sdk`                 | 0.75.0  | **0.114.0** | 0.x 阶段，API 不稳定                              |
| `lucide-react`                      | 0.515.0 | **0.577.0** | 图标名/导出变化（0.x）                            |
| `react-dropzone`                    | 14.3.8  | **15.0.0**  | API 变化                                          |
| `react-syntax-highlighter`          | 15.6.6  | **16.1.1**  | 底层 refractor → prism 变化                       |

---

## 特别关注事项

### 1. `@anthropic-ai/claude-agent-sdk`（核心依赖）

**现状**: 0.1.29，Wanted 0.1.77，Latest 0.2.72

这是本项目最核心的依赖，版本落后极大。建议分两步：

1. **先升级到 0.1.77**（semver 范围内），验证功能正常
2. **再评估 0.2.x**，需要仔细阅读 breaking changes

涉及的代码范围：`server/` 目录下所有与 Claude Agent SDK 交互的模块。

### 2. `sqlite3` 残留依赖问题

`package.json` 中同时存在 `better-sqlite3`（主用）和 `sqlite3`（疑似残留）。`sqlite3` 带来了大量传递依赖漏洞链：

```
sqlite3 → node-gyp → make-fetch-happen → tar (6 个漏洞)
sqlite3 → node-gyp → make-fetch-happen → http-proxy-agent → @tootallnate/once
sqlite3 → tar (直接依赖)
sqlite3 → minimatch
```

**建议**: 确认 `sqlite3` 是否仍在使用。如果可以移除，将消除约 10 个传递漏洞。

### 3. `node-fetch` 替换建议

项目已使用 ESM（`"type": "module"`），且运行在 Node.js 22.x 上。Node 20+ 已内置稳定的 `fetch` API。

**建议**: 用内置 `fetch` 替代 `node-fetch`，移除此依赖。同时可移除 `@types/node-fetch`。

### 4. Express 4.x vs 5.x

Express 4.22.1 修复了 `qs` DoS 漏洞，可以先升级到 4.22.1。Express 5.x 是大版本变更，涉及：

- 路由参数正则语法变化
- `req.query` 解析行为变化
- 部分中间件 API 调整
- `res.send()` 行为微调

**建议**: 短期升级到 4.22.1，Express 5.x 作为单独任务规划。

### 5. React 18 → 19

React 19 的主要变化：

- `use()` hook 成为正式 API
- `ref` 作为 prop（不再需要 `forwardRef`）
- Context 可直接作为 provider（`<Context>` 替代 `<Context.Provider>`）
- 废弃多个旧 API

**建议**: 作为独立大型任务规划，在 worktree 中执行。需同步升级 `@types/react`、`@types/react-dom`、`react-router-dom`（可能需要 v7）。

---

## 升级策略建议

### 第一阶段：立即执行（1-2 天）

**目标**: 消除已知安全漏洞，升级所有 semver 兼容依赖。

```bash
npm update                # 升级 Wanted 范围内的所有依赖
npm audit fix             # 修复不涉及 breaking change 的漏洞
npm run check             # 验证
```

预期效果：

- 修复 react-router-dom XSS、multer DoS、jws 签名绕过等 high 漏洞
- 升级 vite 修复路径绕过 + rollup 路径遍历
- 升级 jsonwebtoken、cors、better-sqlite3 等到 patch/minor 新版
- 漏洞数从 30 降至约 10-15

### 第二阶段：短期规划（1-2 周）

**目标**: 处理关键 major 升级和残留漏洞。

| 任务                                            | 优先级 | 预估工作量       |
| ----------------------------------------------- | ------ | ---------------- |
| `@anthropic-ai/claude-agent-sdk` 0.1.x → 0.1.77 | P0     | 0.5 天（验证）   |
| 评估移除 `sqlite3` 依赖                         | P1     | 0.5 天           |
| 用内置 fetch 替代 `node-fetch`                  | P1     | 0.5 天           |
| `@anthropic-ai/claude-agent-sdk` 0.1.77 → 0.2.x | P1     | 1-3 天（需适配） |
| `@xterm/xterm` 5 → 6（含 addon 联动）           | P2     | 1 天             |
| `express` 4.21 → 4.22（qs 漏洞修复）            | P0     | 已在第一阶段完成 |

### 第三阶段：中期规划（1-2 月）

**目标**: 大型框架迁移。

| 任务                   | 预估工作量 | 建议方式           |
| ---------------------- | ---------- | ------------------ |
| React 18 → 19          | 3-5 天     | 独立 worktree      |
| Express 4 → 5          | 2-3 天     | 独立 worktree      |
| TailwindCSS 3 → 4      | 2-3 天     | 独立 worktree      |
| react-router-dom 6 → 7 | 1-2 天     | 可与 React 19 合并 |
| ESLint 9 → 10          | 0.5 天     | 独立分支           |

### 暂不升级

| 包                            | 原因                               |
| ----------------------------- | ---------------------------------- |
| `node-pty` 1.2.0-beta → 1.1.0 | Latest 版本号更低，beta 可能更适合 |
| `@openai/codex-sdk`           | 0.x 阶段，按需升级                 |

---

## 执行建议

1. **每次升级创建独立分支**，commit message 以 `deps:` 为前缀
2. **升级后必须运行 `npm run check`**（typecheck + lint + format）
3. **涉及原生模块的升级**（better-sqlite3, bcrypt, node-pty, sharp），验证编译是否成功
4. **大框架迁移使用 worktree**，避免影响主分支开发
5. **本报告建议 2-4 周后重新生成**，跟踪升级进度和新出现的漏洞

---

## 附录：完整 `npm audit` 输出摘要

```
30 vulnerabilities (4 low, 11 moderate, 14 high, 1 critical)

可通过 npm audit fix 修复:        ~18 个
需要 npm audit fix --force:       ~8 个（涉及 breaking change）
需要手动处理:                      ~4 个（传递依赖，等待上游修复）
```
