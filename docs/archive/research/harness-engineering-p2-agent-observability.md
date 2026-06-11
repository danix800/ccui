---
kind: spec
status: accepted
owner: dingfei
created: 2026-04-14
updated: 2026-04-30
archived_from: docs/harness-engineering/p2-agent-observability.md
---

# P2: Agent 可观测性 (Agent Observability) 实现方案

> **来源**: Harness Engineering 调研 - Gap 5 分析
> **优先级**: P2 (Phase 1: Adapter Mode)
> **状态**: Design Approved

---

## 问题陈述

**现状**: CCUI 自身已有结构化日志 (`.claude-code-ui/server.log`)，但 Agent 无法主动查询它正在开发的目标应用的运行时状态。

**目标**: 为 Agent 提供结构化可观测性查询能力，使其能够：

1. 查询第三方 SaaS/API 的日志、指标和追踪数据（Adapter Mode）
2. 使用 LogQL/PromQL/TraceQL 编写查询
3. 基于查询结果进行调试和自反馈

---

## 架构设计

### 核心组件

```
┌─────────────────────────────────────────────────────────────┐
│                    CCUI MCP Server                           │
│  ┌────────────────────────────────────────────────────────┐ │
│  │  query_observability(worktree, query_type, query)     │ │
│  │    - query_type: "logs" | "metrics" | "traces"        │ │
│  │    - query: LogQL/PromQL/TraceQL                      │ │
│  └────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────┘
           ↓
┌─────────────────────────────────────────────────────────────┐
│              Adapter Registry (配置文件驱动)                  │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐     │
│  │ stripe.yaml  │  │ github.yaml  │  │ custom.yaml  │     │
│  │ api: stripe  │  │ api: github  │  │ user-defined │     │
│  └──────────────┘  └──────────────┘  └──────────────┘     │
└─────────────────────────────────────────────────────────────┘
           ↓
┌─────────────────────────────────────────────────────────────┐
│           Central Storage (VictoriaLogs)                     │
│  - 集中存储所有 worktree 的可观测性数据                          │
│  - 通过 worktree_id 标签隔离                                  │
└─────────────────────────────────────────────────────────────┘
```

### 数据流

```
1. Agent 调用 MCP tool: query_observability(...)
        ↓
2. MCP Server 读取 Adapter Registry 配置
        ↓
3. Query Router 路由到对应 adapter
        ↓
4. 执行 HTTP 请求到第三方 API (Stripe/GitHub 等)
        ↓
5. 解析响应并标准化为统一 Schema
        ↓
6. (可选) 写入 VictoriaLogs 集中存储
        ↓
7. 返回结果给 Agent
```

---

## Phase 1 Scope: Adapter Mode

**覆盖场景**: 第三方 SaaS/API（Stripe、GitHub、Slack 等）

**不覆盖**（Phase 2+）:

- 遗留系统 Sidecar 采集
- 自研应用自动注入可观测栈

---

## 实现计划

### Task 1: 定义 MCP Tool 接口

**Files:**

- Create: `mcp-server/observability/tools.py`
- Modify: `mcp-server/server.py`

**Tool 签名**:

```python
@mcp.tool()
async def query_observability(
    worktree: str,
    query_type: Literal["logs", "metrics", "traces"],
    query: str,
    source: Optional[str] = None,
) -> dict:
    """Query observability data for a worktree.

    Supports:
    - logs: LogQL syntax (VictoriaLogs/Loki)
    - metrics: PromQL syntax (Prometheus)
    - traces: TraceQL syntax (Tempo/Jaeger)

    Sources:
    - adapter: Pre-configured third-party adapters
    - sidecar: Local collector (Phase 2)
    """
```

---

### Task 2: 实现 Adapter Registry

**配置 Schema**:

```yaml
# .ccui/observability/adapters/stripe.yaml
name: stripe
type: saas
authentication:
  type: api_key
  env: STRIPE_API_KEY
endpoints:
  logs:
    url: https://api.stripe.com/v1/events
    method: GET
    parser: json
  metrics:
    url: https://api.stripe.com/v1/balance
    method: GET
    parser: json
```

**注册器实现**:

```python
# mcp-server/observability/adapter_registry.py
class AdapterRegistry:
    def __init__(self, config_dir: Path):
        self.config_dir = config_dir
        self.adapters: dict[str, AdapterConfig] = {}
        self._load_adapters()

    def get_adapter(self, name: str) -> Optional[AdapterConfig]:
        return self.adapters.get(name)
```

---

### Task 3: 实现 Query Router

**核心逻辑**:

```python
# mcp-server/observability/query_router.py
class QueryRouter:
    async def query_adapter(
        self,
        worktree: str,
        query_type: str,
        query: str,
    ) -> dict:
        # 1. 提取 adapter 名称
        adapter_name = await self._extract_adapter_name(worktree)
        adapter = self.registry.get_adapter(adapter_name)

        # 2. 构建请求
        endpoint = adapter.endpoints.get(query_type)

        # 3. 认证
        headers = self._build_auth_headers(adapter)

        # 4. 执行请求
        response = await self.http.get(
            endpoint["url"],
            headers=headers,
            params=self._build_query_params(endpoint, query),
        )

        # 5. 解析响应
        return self._parse_response(endpoint["parser"], response.text)
```

---

### Task 4: 配置集中存储 (VictoriaLogs)

**Docker Compose**:

```yaml
# docker-compose.victorialogs.yml
version: '3.8'
services:
  victorialogs:
    image: victorialogs/victorialogs:latest
    ports:
      - '9428:9428'
    volumes:
      - ccui-vl-data:/victoria-logs-data
```

**Storage 层**:

```python
# mcp-server/observability/storage.py
class VictoriaLogsStorage:
    async def ingest_logs(self, worktree: str, logs: list[dict]) -> bool:
        # 写入时自动添加 worktree 标签
        payload = [{"_stream": f'{{worktree="{worktree}"}}', **log} for log in logs]
        ...

    async def query_logs(self, worktree: str, query: str) -> list[dict]:
        # 自动添加 worktree 过滤
        full_query = f'{query} AND worktree="{worktree}"'
        ...
```

---

### Task 5: 集成到 CCUI MCP Server

**入口注册**:

```python
# mcp-server/server.py
registry = AdapterRegistry(Path.home() / ".ccui")
router = QueryRouter(registry)
storage = VictoriaLogsStorage()

query_observability.register(app)
```

---

### Task 6: 文档与示例

**使用文档**:

````markdown
# CCUI Observability Adapter 使用指南

## 配置 Adapter

1. 创建配置文件：`.ccui/observability/adapters/stripe.yaml`
2. 设置环境变量：`export STRIPE_API_KEY=sk_test_xxx`

## Agent 调用示例

```python
result = await mcp.query_observability(
    worktree="my-worktree",
    query_type="logs",
    query='{level="error"} |~ "connection failed"',
)
```
````

```

---

## 验收标准

- [ ] MCP tool `query_observability` 可调用
- [ ] Stripe adapter 可查询 events
- [ ] GitHub adapter 可查询 actions logs
- [ ] VictoriaLogs 启动并可存储/查询
- [ ] Agent 能用 LogQL 语法查询
- [ ] 文档完整，示例可运行

---

## 依赖与假设

**依赖**:
- VictoriaLogs (集中存储)
- HTTPX (异步 HTTP 客户端)
- PyYAML (配置解析)

**假设**:
- 第三方 API 提供可观测性数据端点
- Agent 已掌握 LogQL/PromQL 语法

---

## 未来扩展 (Phase 2+)

1. **Sidecar Mode**: 为遗留系统/自研应用部署 Fluent Bit / Vector 采集器
2. **自然语言查询**: Agent 用自然语言提问 → LLM 转换为 LogQL
3. **更多 Adapter**: 社区贡献模式（Slack、AWS、Salesforce 等）

---

## 参考资料

- [Harness Engineering 深度调研报告](../../notebooks/Harness%20Engineering%20深度调研报告%20(2026).md)
- [OpenAI Harness Engineering 实验](https://openai.com/index/harness-engineering/)
- [VictoriaLogs 文档](https://docs.victoriametrics.com/victorialogs/)
```
