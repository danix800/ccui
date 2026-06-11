---
kind: plan
status: done
owner: dingfei
created: 2026-03-15
updated: 2026-03-15
archived_from: docs/plans/2026-03-15-memory-debug-ui-design.md
---

# Memory Debug UI - Design Document

Date: 2026-03-15
Status: Approved
Branch: feature/memory-leak-detection

## Overview

为 Claude Code UI 的运行时内存分析基础设施（`/api/debug/memory` 系列端点）提供可视化前端界面，替代命令行脚本操作。

## Design Decisions

| 项目     | 选择                         | 理由                                           |
| -------- | ---------------------------- | ---------------------------------------------- |
| 接入方式 | 悬浮小窗口 + 右下角 FAB 按钮 | 不离开当前页面即可查看内存状态                 |
| 图表库   | Recharts                     | 轻量、React 友好、声明式 API                   |
| 功能范围 | 全部四个模块                 | 内存趋势、GC/Snapshot、Listener 统计、压力测试 |
| 设计风格 | DevTools 风格                | 深色背景、等宽字体、紧凑布局                   |
| Dev 检测 | API 探测                     | 请求 `/api/debug/memory` 失败则隐藏入口        |
| i18n     | 暂不国际化                   | debug 工具面向开发者，英文即可                 |

## UI Layout

### 入口

右下角 FAB 按钮组中新增 Debug 按钮（仅 dev 模式可见，通过 API 探测判断）。点击后弹出悬浮窗口。

### 悬浮窗口

```
┌─ Memory Debug ────────────────────────────────────┐
│  [Memory] [GC] [Listeners] [Stress]    [─][✕]    │  ← Tab 切换 + 最小化/关闭
├───────────────────────────────────────────────────┤
│                                                    │
│  [Memory] Tab:                                     │
│  - 顶部: RSS / Heap Used / Heap Total / Uptime     │
│  - 中部: Recharts 折线图 (深色主题)                  │
│    - 3 条线: RSS / heapUsed / heapTotal             │
│    - X轴: 时间  Y轴: MB                             │
│    - Hover 显示精确值                                │
│  - 底部: Auto-refresh 间隔选择 + 手动刷新            │
│                                                    │
│  [GC] Tab:                                         │
│  - [Trigger GC] 按钮 + 前后对比 (before/after/freed)│
│  - [Take Heap Snapshot] 按钮 + 文件列表 + Download   │
│                                                    │
│  [Listeners] Tab:                                  │
│  - Process listeners 数量 (超过 maxListeners 警告)   │
│  - WebSocket listeners + 已连接客户端数              │
│  - PTY 活跃 session 数                              │
│  - [Refresh] 按钮                                   │
│                                                    │
│  [Stress] Tab:                                     │
│  - 场景按钮: [Burst HTTP] [WS Churn] [Hammer]       │
│  - [Run All] 按钮                                   │
│  - 结果列表: 每个场景的 RSS/Heap 增量                 │
│  - 运行中显示 spinner                                │
└───────────────────────────────────────────────────┘
```

### 窗口行为

- **可拖拽**: 标题栏拖拽改变位置
- **可缩放**: 右下角拖拽改变大小（最小 400x300, 最大 800x600）
- **最小化**: 折叠成标题栏（只显示当前 RSS/Heap 数字）
- **记忆位置**: localStorage 保存位置和大小
- **深色主题**: 独立于全局主题，始终深色（DevTools 风格）

## Data Flow

- **Memory Tab**: 轮询 `GET /api/debug/memory` + `GET /api/debug/memory/samples`（可选 5s/10s/30s 间隔）
- **GC Tab**: 点击 → `POST /api/debug/memory/gc` / `POST /api/debug/memory/heap-snapshot`
- **Listeners Tab**: 手动刷新 `GET /api/debug/memory/event-listeners`
- **Stress Tab**: 前端直接发并发请求模拟压力测试，对比前后 `/api/debug/memory`

## File Structure

```
src/
├── components/debug/
│   ├── MemoryDebugWindow.tsx    # 悬浮窗口主容器（拖拽、缩放、tab 切换）
│   ├── MemoryTab.tsx            # 内存概览 + Recharts 趋势图
│   ├── GCTab.tsx                # GC 触发 + Heap Snapshot 管理
│   ├── ListenersTab.tsx         # EventEmitter listener 统计
│   └── StressTestTab.tsx        # 压力测试面板
├── hooks/
│   └── useMemoryDebug.ts        # 数据获取、轮询、API 调用 hook
```

### 需要修改的现有文件

- `package.json` — 添加 `recharts` 依赖
- `src/AppContent.tsx` — 渲染 MemoryDebugWindow

## API Endpoints (Already Implemented)

| 端点                                | 方法 | 用途                       |
| ----------------------------------- | ---- | -------------------------- |
| `/api/debug/memory`                 | GET  | 当前内存快照               |
| `/api/debug/memory/samples`         | GET  | 历史采样时间序列           |
| `/api/debug/memory/gc`              | POST | 手动触发 GC                |
| `/api/debug/memory/heap-snapshot`   | POST | 生成 V8 heap snapshot      |
| `/api/debug/memory/event-listeners` | GET  | EventEmitter listener 统计 |

## DevTools Style Guidelines

- 背景色: `#1e1e1e` (VS Code 深色)
- 文字色: `#d4d4d4` (主文字), `#569cd6` (数字/高亮), `#4ec9b0` (正值), `#f44747` (负值/警告)
- 字体: `monospace` / `Menlo, Monaco, Consolas`
- 边框: `1px solid #3c3c3c`
- Tab 激活色: `#007acc` 底部边框
- 按钮: 紧凑, 无圆角或小圆角, hover 变亮
