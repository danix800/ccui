---
kind: convention
status: accepted
owner: dingfei
created: 2026-04-23
updated: 2026-04-23
---

# Testing Infrastructure Analysis

> **Date:** 2026-04-23 | **Scope:** Claude Code UI 全项目

## 1. Executive Summary

项目测试基础设施存在严重缺口。后端有一定的集成测试覆盖，但前端 449 个组件/hooks 没有任何单元测试；无 CI/CD 管线意味着所有测试依赖开发者手动运行；pre-commit hooks 仅检查格式和类型，不运行测试。这是频繁出现回归 bug 的根本原因。

---

## 2. Current State

### 2.1 Test Inventory

| Category            | Framework                  | Files             | Lines  | Scope                                    |
| ------------------- | -------------------------- | ----------------- | ------ | ---------------------------------------- |
| Backend Integration | Jest + ts-jest + supertest | 15                | ~5,500 | API、WebSocket、Knowledge、Auth          |
| Backend Regression  | Jest                       | 1                 | 279    | Session flow (3 suites, 8 cases)         |
| E2E                 | Playwright (Chromium)      | 5 specs + 3 pages | ~2,280 | Auth、Projects、Sessions、Chat、Settings |
| NL E2E              | Custom (agent-browser)     | 30+ baselines     | N/A    | Visual regression、self-healing locators |
| Frontend Unit       | **None**                   | **0**             | **0**  | **0 components, 0 hooks**                |

### 2.2 Source vs. Test Ratio

| Layer               | Source Files | Test Files | Ratio    |
| ------------------- | ------------ | ---------- | -------- |
| Backend (`server/`) | 206          | 16         | 7.8%     |
| Frontend (`src/`)   | 449          | 0          | 0%       |
| **Total**           | **655**      | **16**     | **2.4%** |

### 2.3 Backend Coverage Map

**Tested modules:**

- `routes/` — auth, sessions, projects, files, internal, knowledge, evaluator, archive, version
- `database/` — knowledge (via integration tests)
- WebSocket message flow

**Untested modules:**

- `services/` — business logic layer
- `hooks/` — 6 files, lifecycle hooks
- `providers/` — external service adapters
- `adapters/` — session/provider adapters
- `editor/` — code editing features
- `extensions/` — plugin system
- `jobs/` — background jobs
- `notifications/` — notification system

### 2.4 Quality Gates

| Gate               | What Runs                                        | When       | Blocks Merge?                 |
| ------------------ | ------------------------------------------------ | ---------- | ----------------------------- |
| Pre-commit (Husky) | lint-staged (ESLint + Prettier) + `tsc --noEmit` | git commit | Yes (local)                   |
| `npm run check`    | typecheck + lint + format:check                  | Manual     | No — developer must run       |
| `npm test`         | Jest backend integration                         | Manual     | No — developer must run       |
| `npm run e2e`      | Playwright E2E                                   | Manual     | No — developer must run       |
| Pre-merge (Husky)  | `npm test` (271 Jest tests)                      | git merge  | Yes (local)                   |
| CI/CD (GitHub)     | typecheck + lint + format + Jest                 | PR to main | Yes (after branch protection) |

### 2.5 Test Infrastructure Quality

**Strengths:**

- Test server isolation: auto port allocation (3001-60000), isolated `test.db`, auto cleanup
- Auth helpers: `getAuthToken()`, `authenticatedRequest()`, `createWebSocketConnection()`
- E2E Page Object Model: `LoginPage`, `MainPage`, `SettingsPage`
- NL tests: AI-powered self-healing locators, visual regression, Gherkin syntax
- Jest config supports ES modules, TypeScript aliases, coverage reporters

**Weaknesses:**

- Coverage never measured (`npm run test:coverage` never run)
- E2E only on Chromium (Firefox/Safari disabled)
- No test data factories or fixtures beyond basic auth
- No mock/stub infrastructure for external services (Claude API, GitHub)
- No contract tests for API boundaries

---

## 3. Root Cause Analysis: Why Regressions Happen

```
频繁回归
├── 1. ~~无 CI 门禁~~ ✅ 已添加 CI + pre-merge-commit hook
│   └── ~~PR 不自动跑任何测试~~ → 现在 PR 自动跑，merge 前本地也跑
├── 2. 前端零测试
│   └── 449 个组件的行为变更无任何自动检测
├── 3. 后端覆盖不足
│   └── services/hooks/providers 等被广泛调用但无测试
├── 4. Pre-commit 不含测试
│   └── 只查格式和类型，不验证行为正确性
├── 5. 无回归测试规范
│   └── Bug 修复后不强制补写测试，同一问题反复出现
└── 6. 无覆盖率追踪
    └── 无法发现覆盖率下降趋势
```

---

## 4. Improvement Recommendations (Priority Order)

### P0: CI Gate (Stop-Bleeding) — DONE (2026-04-23)

**Impact:** 高 | **Effort:** 小 | **Timeline:** 1 天

已完成：

- `.github/workflows/ci.yml` — PR 到 main 自动运行 typecheck + lint + format + Jest
- `.husky/pre-merge-commit` — 本地 `git merge` 前自动跑 `npm test`
- 修复 6 个失败测试 suite（27 tests），全部 271 tests 通过
- 待配置：GitHub Branch Protection（需要管理员手动设置）

### P1: Bug-Fix Regression Tests

**Impact:** 高 | **Effort:** 中 | **Timeline:** 持续

建立规范：每次修 bug 必须先补写一个能复现该 bug 的失败测试，再修复。

- Backend: `server/__tests__/regressions/`
- Frontend: `src/__tests__/regressions/` (待建立)

### P2: Frontend Component Testing

**Impact:** 高 | **Effort:** 大 | **Timeline:** 2-4 周

引入 Vitest + React Testing Library：

- 优先覆盖 40+ custom hooks (逻辑密集)
- 然后覆盖关键业务组件 (chat, session, knowledge)
- 目标: 核心逻辑文件达到 80% 行覆盖率

### P3: Backend Service Tests

**Impact:** 中 | **Effort:** 中 | **Timeline:** 1-2 周

对 `services/`, `hooks/`, `providers/` 补写单元测试，与现有集成测试互补。

### P4: Coverage Tracking

**Impact:** 中 | **Effort:** 小 | **Timeline:** 2 天

在 CI 中运行 `npm run test:coverage`，设定覆盖率基线，配置 coverage badge。
阻止覆盖率下降 (ratchet 策略)。

### P5: E2E in CI

**Impact:** 中 | **Effort:** 中 | **Timeline:** 1 周

在 CI 中运行 Playwright E2E (headless Chromium)，需要解决：

- 测试数据库初始化
- Dev server 启动/等待
- 截图/视频归档为 artifacts

---

## 5. Prior Quality Plan Alignment

`docs/quality/plan.md` 已规划了 Phase 3: CI/CD pipeline (标记为 in-progress)，目标包括：

- TypeScript errors: 0
- ESLint warnings: <100
- Test coverage: >80%

本分析的建议与该计划一致，是其具体实施路径。

---

## 6. Quick Reference

```bash
# 运行后端测试
npm test

# 运行后端测试 (watch mode)
npm run test:watch

# 生成覆盖率报告
npm run test:coverage

# 运行 E2E 测试
npm run e2e

# E2E (带 UI 调试)
npm run e2e:ui

# 质量检查 (不含测试)
npm run check
```
