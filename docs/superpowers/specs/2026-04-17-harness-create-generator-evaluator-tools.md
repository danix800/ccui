# PGE: create_generator / create_evaluator MCP Tools

> **Date**: 2026-04-17
> **Status**: Planned (未实现)
> **Scope**: Harness MCP tool 层改进
> **Depends on**: P1-P3 (role-injector, harness_sessions)

## 1. 背景与动机

### 1.1 问题

当前 Planner 创建 Generator/Evaluator 子会话时，需要：

1. 调用 `create_session` 并手写 `initial_message`
2. 在 message 中手动包含 `<role>generator</role>` 或 `<role>evaluator</role>` 标签
3. 在 message 中手动包含 `<feature-list>fl-xxx</feature-list>` 标签
4. 手动传入 `parent_session_id` 和 `parent_project_path`

任何一步遗漏，role-injector 不触发，Generator/Evaluator 收到的只是裸 prompt，缺少：

- 完整角色模板（commit 规范、状态追踪、delivery report 等）
- Feature List 绑定
- Parent identity（无法回调 Planner）

**实际结果**：多次迭代中 Planner 始终用裸 `create_session` 调用，Generator 从未收到角色模板。

### 1.2 目标

提供 `create_generator` 和 `create_evaluator` 两个高级 MCP tool，封装 `create_session` + 角色标签注入，使 Planner 不可能遗漏。

## 2. 设计决定

| 决定            | 选项                                           | 理由                                           |
| --------------- | ---------------------------------------------- | ---------------------------------------------- |
| 实现层          | MCP tool（Python）                             | 与现有 `create_session` 同层，Planner 直接调用 |
| 角色注入        | Tool 自动拼接 `<role>` + `<feature-list>` 标签 | 不依赖调用方记忆                               |
| Parent identity | 自动从调用方 session context 提取              | 减少参数传递                                   |
| Feature List    | 必填参数                                       | Generator/Evaluator 必须绑定 FL                |

## 3. API 设计

### 3.1 create_generator

```python
def create_generator(
    feature_list_id: str,      # 必填：绑定的 Feature List ID
    task: str,                  # 必填：任务描述（纯文本）
    project_path: str = None,   # 可选：默认使用当前项目路径
    model: str = "claude-sonnet-4-6",
    permission_mode: str = "bypass_all",
) -> dict:
    """
    创建 Generator 子会话。自动注入角色模板和 Feature List 绑定。

    构造的 initial_message:
    <role>generator</role>
    <feature-list>{feature_list_id}</feature-list>
    <!-- session-identity:parent session={caller_session_id} project={caller_project_path} -->

    {task}
    """
```

### 3.2 create_evaluator

```python
def create_evaluator(
    feature_list_id: str,       # 必填：绑定的 Feature List ID
    generator_session_id: str,  # 必填：被评审的 Generator session
    task: str = None,           # 可选：额外评审指令
    project_path: str = None,
    model: str = "claude-sonnet-4-6",
    permission_mode: str = "auto_safe",  # Evaluator 默认只读
) -> dict:
    """
    创建 Evaluator 子会话。自动注入角色模板、Feature List 和 Generator 引用。

    构造的 initial_message:
    <role>evaluator</role>
    <feature-list>{feature_list_id}</feature-list>
    <generator-session>{generator_session_id}</generator-session>
    <!-- session-identity:parent session={caller_session_id} project={caller_project_path} -->

    {task or "请评审 Generator 的实现。"}
    """
```

## 4. 实现要点

### 4.1 MCP Tool 注册

**File**: `mcp-server/harness_tools.py`

新增两个 tool 定义，内部调用现有 `create_session` 逻辑，但在 `initial_message` 前自动拼接角色标签。

### 4.2 Parent Identity 获取

调用方（Planner）的 session_id 和 project_path 需要从 MCP 调用上下文中获取。两种方式：

1. **显式参数**：`parent_session_id` 作为必填参数（当前 `create_session` 已有此参数）
2. **上下文注入**：MCP server 从请求上下文中提取调用方身份

初期用显式参数，与 `create_session` 保持一致。

### 4.3 Validation

- `feature_list_id` 必须存在于 `feature_lists` 表中且未被软删
- `generator_session_id`（Evaluator 用）必须存在于 `harness_sessions` 中
- 验证失败返回明确错误信息

## 5. Planner 使用示例

### 当前（需要手动拼接）

```python
create_session(
    project_path="/path/to/project",
    initial_message="""<role>generator</role>
<feature-list>fl-abc123</feature-list>
<!-- session-identity:parent session=app-xxx project=/path -->

## Task: Implement user authentication
...""",
    model="claude-sonnet-4-6",
    permission_mode="bypass_all",
    parent_session_id="app-xxx",
    parent_project_path="/path"
)
```

### 改进后

```python
create_generator(
    feature_list_id="fl-abc123",
    task="## Task: Implement user authentication\n...",
)
```

## 6. 迁移

- 保留 `create_session` 不变（向后兼容）
- `create_generator` / `create_evaluator` 作为推荐方式
- AI Master 和 Planner 模板中推荐使用新 tool
- 旧方式仍可用（role-injector 继续支持手动标签）
