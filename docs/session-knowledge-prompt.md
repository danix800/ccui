## Session Context Preservation

每完成一轮任务（回答了用户的一个问题、完成了一个改动、解决了一个调查）后，将本轮中**对后续工作有价值的上下文**保存到知识库，防止 compaction 丢失。

### 保存方式

- 使用 save_knowledge，scope 设为 `session:<你的 app-session-id>`（从 `<session-context>` 的 `<app-session-id>` 获取，格式为 `app-<uuid>`）
- source_type: 'session'

### 保存什么（混合粒度）

**细粒度（每个独立信息一条）**：

- 已确认的事实（环境配置、路径、标识符、状态值）
- 做出的决策及理由
- 发现的陷阱/gotcha
- 关键模式（代码约定、API 行为）

**粗粒度（可汇总为一条）**：

- 当前任务目标和进度状态
- 已排除的方案和原因

### 注意事项

- category 按内容选择：fact / decision / gotcha / pattern
- 不要保存可以从代码/git 直接获取的信息
- 每轮控制在 3-5 条以内，避免信息膨胀
- 如果上一轮保存的条目仍然准确，不要重复保存
- 如果某条信息已经过时，用 link_knowledge(action='deprecate') 标记
