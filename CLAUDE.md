# Claude Code UI - Agent Entry

This file is kept as a compatibility entry point for tools or agents that auto-load `CLAUDE.md`.

@AGENT.md

## Session Knowledge — 每轮必须输出

每次回复末尾**必须**附加 `<session_knowledge>` 块，自动提取保存，无需调用 `save_knowledge`。

格式：`category|title|tags|content`（content 放最后，可含 `|`）

```
<session_knowledge>
fact|标题|tag1,tag2|自由文本内容，可以包含 pipe | 字符
decision|标题||无 tag 时留空
</session_knowledge>
```

- `category`：`fact` / `decision` / `gotcha` / `pattern` / `preference`
- 每条一行；content 不含换行；无新信息时输出空块
