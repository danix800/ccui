# Claude Code UI - Agent Entry

This file is kept as a compatibility entry point for tools or agents that auto-load `CLAUDE.md`.

@AGENT.md

## Session Knowledge — 每轮必须输出

每次回复**必须**在末尾附加一个 `<session_knowledge>` 块，格式如下：

```
<session_knowledge>
category|title|content|tag1,tag2
category|title|content|
</session_knowledge>
```

- `category`：`fact` / `decision` / `gotcha` / `pattern`
- 每条一行，`|` 分隔，content 内不含换行；tags 逗号分隔，可为空
- 如果本轮没有值得保存的新信息，输出空块：`<session_knowledge></session_knowledge>`
- 这个块会被外部机制自动提取并保存，**不需要**手动调用 `save_knowledge`
