# PGE Harness 遗留缺口修复

> **Date**: 2026-04-17
> **Status**: Draft
> **Scope**: H4（回调重试）+ M3（周期指标聚合）+ M4（输入验证）
> **Depends on**: P1-P6（harness_events、harness_sessions、FloatingHarness 均已实现）
> **Out of scope**: M1（外部 observability 适配器）——接入 Sentry/Stripe 等外部系统成本高，独立排期

---

## 1. 背景

来自《PGE 工作流实现完整度审计报告》（Notebook #25，2026-04-16）的 4 项遗留缺口，其中 3 项在本 spec 范围内：

| 级别      | 编号 | 问题                                 | 本 spec 覆盖 |
| --------- | ---- | ------------------------------------ | ------------ |
| 🟠 High   | H4   | `send_message` 回调失败无重试        | ✅           |
| 🟡 Medium | M3   | 无 PGE 周期指标聚合                  | ✅           |
| 🟡 Medium | M4   | POST /reports 输入验证薄弱           | ✅           |
| 🟡 Medium | M1   | observability 只有 server-log 适配器 | ❌ 独立排期  |

---

## 2. H4：send_message 回调重试

### 2.1 现状

`mcp-server/harness_tools.py` 中的 `submit_completion` 和 `submit_evaluation` 在完成后调用 `send_message` 通知 Planner：

```python
# 当前：单次 POST，无重试
await client.post(f"{url}/api/internal/sessions/{parent_session_id}/messages", ...)
```

失败场景：

- 网络瞬时抖动（60s timeout）
- CCUI server 重启中（短暂不可达）
- Planner session 刚完成压缩（短暂不可用）

失败后果：Planner 永远不知道任务完成，只能靠 `get_report` 轮询。

### 2.2 设计决定

| 决定     | 选项                                                                   | 理由                                                                                  |
| -------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| 重试策略 | 指数退避，最多 3 次                                                    | 网络抖动通常在几秒内恢复；超过 3 次说明是持久性故障，重试无意义                       |
| 重试间隔 | 2s → 4s → 8s                                                           | 总等待 ≤14s，不显著延迟 Generator/Evaluator 结束                                      |
| 失败处理 | 记录到 completion/evaluation report 的 payload `_callbackFailure` 字段 | Evaluator 可在 FloatingHarness Reports tab 看到，Planner 也可事后用 `get_report` 确认 |
| 实现位置 | `mcp-server/harness_tools.py` 新增 `_send_with_retry` 辅助函数         | 不引入外部依赖，保持 MCP server 轻量                                                  |

### 2.3 实现

**新增辅助函数**：

```python
async def _send_with_retry(
    client: httpx.AsyncClient,
    url: str,
    json_body: dict,
    headers: dict,
    max_attempts: int = 3,
    base_delay: float = 2.0,
) -> tuple[bool, str | None]:
    """
    POST with exponential backoff retry.
    Returns (success: bool, error_message: str | None).
    """
    for attempt in range(max_attempts):
        try:
            resp = await client.post(url, json=json_body, headers=headers, timeout=30.0)
            if resp.status_code < 500:  # 2xx/3xx/4xx — don't retry
                return True, None
            # 5xx server error — retry
        except (httpx.TimeoutException, httpx.ConnectError) as e:
            if attempt == max_attempts - 1:
                return False, str(e)
        if attempt < max_attempts - 1:
            await asyncio.sleep(base_delay * (2 ** attempt))
    return False, f"failed after {max_attempts} attempts"
```

**在 `submit_completion` 和 `submit_evaluation` 中替换现有 `send_message` 调用**：

```python
# 替换前
await client.post(callback_url, json={"message": msg}, headers=..., timeout=30.0)

# 替换后
success, err = await _send_with_retry(client, callback_url, {"message": msg}, get_headers())
if not err:
    callback_result = "Callback sent to Planner."
else:
    callback_result = f"Warning: callback to Planner failed ({err}). Planner can use get_report() to check status."
```

**submit_completion 返回信息中附加 callback 状态**（已有 `_featureVerification` 字段的先例）。

### 2.4 验收标准

- [ ] `_send_with_retry` 函数存在于 `harness_tools.py`
- [ ] `submit_completion` 和 `submit_evaluation` 均使用重试版本
- [ ] 回调失败时返回给 Generator/Evaluator 的消息含明确说明（而非静默忽略）
- [ ] 回调失败时提交本身不受影响（report 已写入 DB）

---

## 3. M3：PGE 周期指标聚合

### 3.1 现状

数据已在三张表：`feature_lists`、`harness_reports`、`harness_events`。但没有聚合层：

- 无法一眼看出"这个 PGE 周期总共用了多久"
- 无法查询历史 PGE 的成功率/require_fix 率
- FloatingHarness 的 Reports tab 只是罗列原始报告，无摘要

### 3.2 设计决定

| 决定         | 选项                                                                                     | 理由                                   |
| ------------ | ---------------------------------------------------------------------------------------- | -------------------------------------- |
| 聚合位置     | 新 REST 端点 `GET /harness/feature-lists/:id/summary`                                    | 不修改现有数据结构，前端可按需调用     |
| 周期时长计算 | `feature_list_created` 事件时间戳到最后一个 `approved`/`evaluation_submitted` 事件时间戳 | 已有可靠事件作为起止点                 |
| 前端展示     | FloatingHarness Reports tab 顶部加 summary 卡片                                          | 不影响现有 report 列表展示             |
| MCP 工具     | 新增 `get_pge_summary(feature_list_id)`                                                  | Planner 可在流程结束后获取摘要写入回报 |

### 3.3 后端接口

**新端点**：`GET /api/internal/harness/feature-lists/:id/summary`

Response:

```json
{
  "success": true,
  "data": {
    "featureListId": "fl-abc123",
    "cycleStartedAt": "2026-04-17T08:27:13Z", // feature_list_created 事件
    "cycleEndedAt": "2026-04-17T08:40:57Z", // 最后 approved/evaluation_submitted
    "cycleDurationMs": 824000,
    "iterationCount": 1, // evaluation_submitted 事件数
    "outcome": "approved", // 最后一个 evaluation 的 recommendation
    "featureStats": {
      "total": 2,
      "completed": 2,
      "blocked": 0,
      "skipped": 0
    },
    "evaluatorIssues": {
      "high": 0,
      "medium": 0,
      "low": 1 // 从 evaluation report payload 提取
    }
  }
}
```

**DB 查询逻辑**（`harness-db.ts` 新增 `getFeatureListSummary(id)`）：

1. 查 `harness_events WHERE feature_list_id = ? ORDER BY created_at`
2. 从事件序列提取 cycleStartedAt / cycleEndedAt / iterationCount / outcome
3. 查最新 evaluation report 提取 evaluatorIssues（遍历 payload.issues）
4. 合并 featureStats

### 3.4 前端展示

FloatingHarness Reports tab 顶部，在现有 report 列表之前：

```
┌─────────────────────────────────┐
│ PGE 周期摘要                     │
│ 总耗时: 13分44秒   迭代: 1次      │
│ 结果: ✅ approved               │
│ 功能: 2/2 completed             │
│ 评审发现: 0 high / 0 med / 1 low │
└─────────────────────────────────┘
```

仅在 `cycleEndedAt` 不为 null 时显示（流程已完成）。运行中的 PGE 不显示摘要卡片。

### 3.5 MCP 工具

```python
@mcp.tool()
async def get_pge_summary(feature_list_id: str) -> str:
    """
    Get PGE cycle summary: duration, iteration count, outcome, issue distribution.
    Call after evaluation is complete to get a full picture of the PGE cycle.

    Args:
        feature_list_id: The feature list ID (e.g. fl-abc123)
    """
```

### 3.6 验收标准

- [ ] `GET /harness/feature-lists/:id/summary` 端点存在且返回正确结构
- [ ] `cycleDurationMs` 计算正确（从 `feature_list_created` 到 `approved`/最后 `evaluation_submitted`）
- [ ] `iterationCount` 等于 `evaluation_submitted` 事件数
- [ ] `evaluatorIssues` 从最新 evaluation report 的 `payload.issues` 中提取
- [ ] FloatingHarness Reports tab 顶部显示摘要卡片（仅流程完成后）
- [ ] `get_pge_summary` MCP 工具可调用并返回人类可读摘要

---

## 4. M4：POST /reports 输入验证

### 4.1 现状

`POST /harness/reports` 只检查 `id/sessionId/type/payload` 非空，不校验枚举值：

```typescript
// 现状：type='banana', recommendation='whatever' 均被接受
if (!id || !sessionId || !type || !payload) {
  return res.status(400).json({ error: '...' });
}
```

同样，`PUT /harness/feature-items/:id` 只检查 `status` 非空：

```typescript
if (!status) return res.status(400).json({ error: 'status is required' });
// 'banana' 也会被写入 DB
```

### 4.2 设计决定

| 决定     | 选项                                                                     | 理由                                                  |
| -------- | ------------------------------------------------------------------------ | ----------------------------------------------------- |
| 校验方式 | 显式枚举 Set 检查                                                        | 不引入 zod/joi 等额外依赖，与 server 其他代码风格一致 |
| 校验位置 | 路由层（harness.ts），不在 DB 层                                         | 快速返回 400，不污染 DB                               |
| 错误格式 | `{ error: "invalid type: 'X'. must be one of: completion, evaluation" }` | 明确告知合法值                                        |

### 4.3 需要校验的字段

| 路由                             | 字段                                          | 合法值                                                      |
| -------------------------------- | --------------------------------------------- | ----------------------------------------------------------- |
| `POST /harness/reports`          | `type`                                        | `completion`, `evaluation`                                  |
| `POST /harness/reports`          | `recommendation`（当 type=evaluation 时必填） | `approve`, `require_fix`, `human_review`                    |
| `PUT /harness/feature-items/:id` | `status`                                      | `pending`, `in_progress`, `completed`, `blocked`, `skipped` |

### 4.4 实现

```typescript
// harness.ts 顶部常量
const VALID_REPORT_TYPES = new Set(['completion', 'evaluation']);
const VALID_RECOMMENDATIONS = new Set(['approve', 'require_fix', 'human_review']);
const VALID_FEATURE_STATUSES = new Set([
  'pending',
  'in_progress',
  'completed',
  'blocked',
  'skipped',
]);

// POST /harness/reports
if (!VALID_REPORT_TYPES.has(type)) {
  return res.status(400).json({
    error: `invalid type: '${type}'. must be one of: ${[...VALID_REPORT_TYPES].join(', ')}`,
  });
}
if (type === 'evaluation' && !recommendation) {
  return res.status(400).json({ error: 'recommendation is required for evaluation reports' });
}
if (recommendation && !VALID_RECOMMENDATIONS.has(recommendation)) {
  return res.status(400).json({
    error: `invalid recommendation: '${recommendation}'. must be one of: ${[...VALID_RECOMMENDATIONS].join(', ')}`,
  });
}

// PUT /harness/feature-items/:id
if (!VALID_FEATURE_STATUSES.has(status)) {
  return res.status(400).json({
    error: `invalid status: '${status}'. must be one of: ${[...VALID_FEATURE_STATUSES].join(', ')}`,
  });
}
```

### 4.5 验收标准

- [ ] `POST /harness/reports` 传入非法 `type` 返回 400 含错误说明
- [ ] `POST /harness/reports` type=evaluation 时不传 `recommendation` 返回 400
- [ ] `POST /harness/reports` 传入非法 `recommendation` 返回 400 含错误说明
- [ ] `PUT /harness/feature-items/:id` 传入非法 `status` 返回 400 含错误说明
- [ ] 合法输入不受影响

---

## 5. 实现顺序建议

| 顺序 | 任务        | 文件                                                                 | 复杂度                   |
| ---- | ----------- | -------------------------------------------------------------------- | ------------------------ |
| 1    | M4 输入验证 | `server/harness/routes/harness.ts`                                   | 低（~20 行）             |
| 2    | H4 回调重试 | `mcp-server/harness_tools.py`                                        | 中（新增辅助函数）       |
| 3    | M3 后端聚合 | `server/harness/database/harness-db.ts` + `harness.ts`               | 中（DB 查询 + 新端点）   |
| 4    | M3 前端摘要 | `src/components/FloatingHarness.tsx` + `src/hooks/useHarnessData.ts` | 中（新 hook + 摘要卡片） |
| 5    | M3 MCP 工具 | `mcp-server/harness_tools.py`                                        | 低（调用新端点）         |

---

## 6. 未覆盖：M1 外部 observability 适配器

**不在本 spec 范围**。当前 `query-router.ts` 的适配器模式架构已就绪，添加新适配器只需：

1. 实现适配器模块（`server/harness/observability/<name>-adapter.ts`）
2. 在 `query-router.ts` 注册

具体接入哪些外部系统（Sentry / Stripe / GitHub Actions）需要根据实际业务需求独立设计，不与本次 gap-fix 捆绑。
