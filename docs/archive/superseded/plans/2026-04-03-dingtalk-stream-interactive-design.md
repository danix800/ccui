---
kind: plan
status: done
owner: dingfei
created: 2026-04-03
updated: 2026-04-03
archived_from: docs/plans/2026-04-03-dingtalk-stream-interactive-design.md
---

# DingTalk Stream 双向交互设计

**日期**: 2026-04-03
**状态**: 已批准
**范围**: MVP — 权限审批 + AskUserQuestion 双向交互

## 背景

现有 DingTalk 集成是单向 Webhook 推送（通知权限请求、会话完成/出错、IP 变更）。用户收到通知后必须切换到 CCUI 网页操作。本设计将权限审批和 AskUserQuestion 升级为双向交互——用户直接在钉钉群内完成操作。

## 技术选型

- **DingTalk Stream 模式**: 通过 WebSocket 反向连接钉钉平台，无需公网 IP
- **npm 包**: `dingtalk-stream` (MIT, 基于 ws + axios)
- **互动卡片**: 钉钉原生支持的交互式消息，支持按钮、单选等组件

## 整体架构

```
CCUI Server
├── notifications/events.ts      (现有事件触发层, 扩展)
├── notifications/dingtalk.ts     (现有Webhook推送, 保留)
├── notifications/stream-client.ts    (新增: Stream客户端管理)
├── notifications/stream-handlers.ts  (新增: Stream回调处理)
└── notifications/card-templates.ts   (新增: 互动卡片数据构造)
```

关键设计决策:

- 现有 Webhook 保留，继续处理通知类事件
- Stream 新增，处理需要双向交互的事件
- 两条通道共存，用户可在设置中选择启用
- Stream 回调通过已有的 `resolveToolApproval()` 完成闭环

## 交互流程

### 权限审批

1. Claude SDK 触发工具审批 → `canUseTool()` 阻塞
2. Server 同时发送: WebSocket → 前端 UI + Stream → 钉钉互动卡片
3. 卡片展示工具信息 + [允许] / [拒绝] 按钮
4. 用户点击按钮 → Stream 回调到 Server
5. Server 调用 `resolveToolApproval(requestId, {allow: true/false})`
6. 卡片原地更新为"已允许 ✅"或"已拒绝 ❌"
7. Claude SDK 继续执行

### AskUserQuestion

1. Claude 调用 AskUserQuestion → 同样阻塞
2. 卡片展示问题 + 选项（单选按钮组）
3. 用户选择后提交 → Stream 回调
4. Server 调用 `resolveToolApproval(requestId, {allow: true, updatedInput: {answers}})`
5. 自由文本输入场景: 卡片提示用户回到 CCUI 或 @机器人回复

## 模块设计

### stream-client.ts

- 管理 DWClient 生命周期（连接/断开/重连）
- 接口: `startStream()`, `stopStream()`, `isStreamConnected()`
- 服务器启动时检查配置，有效则自动连接
- 连接失败不影响其他功能（非阻塞）

### stream-handlers.ts

- 处理机器人消息回调（@机器人指令）
- 处理互动卡片回调（按钮点击）
- 验证 requestId 有效性后调用 `resolveToolApproval()`

### card-templates.ts

- `buildPermissionCard(requestId, sessionTitle, toolName, toolInput)` → 卡片 JSON
- `buildAskUserCard(requestId, sessionTitle, questions)` → 卡片 JSON

## 数据库变更

`users` 表新增字段:

| 字段                      | 类型          | 说明                   |
| ------------------------- | ------------- | ---------------------- |
| `dingtalk_app_key`        | TEXT          | 企业内部应用 AppKey    |
| `dingtalk_app_secret`     | TEXT          | 企业内部应用 AppSecret |
| `dingtalk_stream_enabled` | INTEGER (0/1) | 是否启用 Stream        |

## API 变更

| 端点                             | 方法  | 变更                                             |
| -------------------------------- | ----- | ------------------------------------------------ |
| `/settings/dingtalk`             | GET   | 增加返回 app_key, has_app_secret, stream_enabled |
| `/settings/dingtalk`             | POST  | 增加接收 app_key, app_secret                     |
| `/settings/dingtalk/stream`      | PATCH | 新增: 切换 Stream 启用状态                       |
| `/settings/dingtalk/stream/test` | POST  | 新增: 测试 Stream 连接                           |

## 边界情况

| 场景                             | 处理方式                             |
| -------------------------------- | ------------------------------------ |
| 前端和钉钉同时操作同一 requestId | 先到先得, resolveToolApproval 防重入 |
| 回调到达但 requestId 已过期      | 更新卡片为"已过期", 不做其他操作     |
| Stream 断开时产生审批请求        | 回退到仅前端审批                     |
| 多用户点击同一卡片               | 第一个生效, 卡片更新后显示已操作     |

## 安全

- app_key/app_secret 与现有 webhook_url/secret 同级保护
- API 不返回明文 secret
- Stream 连接 TLS 加密（SDK 内置）
- 卡片回调验证 requestId 有效性

## 前端设置 UI

现有钉钉设置区域下方增加"双向交互"板块:

- AppKey 输入框
- AppSecret 输入框（密码类型）
- Stream 启用开关
- 连接状态指示器
- 测试连接按钮
