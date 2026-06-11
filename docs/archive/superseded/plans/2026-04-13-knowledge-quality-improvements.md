---
kind: plan
status: done
owner: dingfei
created: 2026-04-13
updated: 2026-04-13
archived_from: docs/plans/2026-04-13-knowledge-quality-improvements.md
---

# Knowledge System Quality Improvements

> 知识系统提质优化专题文档。记录已识别的问题、讨论过的方案、以及待实施的改进。

## 已完成

### Title 不应重复 category

- **问题**: 提取的条目 title 中出现 `(Gotcha)` 等，和 category 字段冗余。目录注入格式已经是 `[id] [gotcha] title`
- **修复**: 在 `archaeology-agent-prompt.md` 和 `save_knowledge` 工具描述中增加明确禁止规则和示例
- **提交**: `c9e4e9bf`

### 种子质量标准同步

- **问题**: S4（知识提取质量标准）content 只有 215 chars，未覆盖 title/content 长度指导
- **修复**: 重写 S4 content，包含 title 规范（10-50 chars）、content 规范（200-800 chars）、反例/正例
- **提交**: `c9e4e9bf`

### 写入时自动相似度检查

- **问题**: 去重完全依赖 agent 主动搜索，搜索关键词选得不好就漏掉已有条目
- **修复**: `save_knowledge` 写入时自动用 title 做 FTS 查询，返回 similarity warnings + 命中条目列表。不阻止写入，让 agent 自行决定。替代了原方案中的 auto-dedup/contested 自动标记
- **提交**: `f1393087`

### 知识软删除生命周期

- **问题**: 删除操作为物理删除，无法撤销；UI 中无法区分 deleted/deprecated/contested 状态
- **修复**: 实现 soft-delete（status='deleted'），UI 显示状态图标（垃圾桶/警告三角），stats 排除已删除条目，reseed 恢复被删种子
- **提交**: `d83952b4`, `22c10cfa`

### 统一知识卡片布局

- **问题**: KnowledgeRefBadge 和 KnowledgeInjectionCard 布局不一致，缺少状态图标
- **修复**: 两个组件统一为 `序号 → 标题 → 状态图标 → category → 置信度 → 反馈按钮`，deprecated 去掉 italic，contested 显示琥珀色+警告三角
- **提交**: `720e04f9`

---

## 待实施：置信度与质量关联

### 问题

当前 confidence 完全由 agent 主观设定。Title/content 长度仅是软约束（工具描述中的建议文字），agent 可以完全忽略。

### 方案

在 `save_knowledge` 写入时自动调整置信度：

```
base_confidence = agent 给的值
penalty = 0
if len(title) < 10:  penalty += 0.10   # 标题太短，信息不足
if len(title) > 60:  penalty += 0.05   # 标题偏长，膨胀目录
if len(content) < 100: penalty += 0.15 # 内容太薄，价值存疑
if len(content) > 1200: penalty += 0.05 # 偏臃肿
final_confidence = max(0.1, base_confidence - penalty)
```

**效果**: 质量差的条目自然排到注入列表后面，被截断概率更高。cleanup 定期衰减低置信度条目形成自然淘汰。

**开放问题**:

- Agent 给了 0.7 结果存入 0.55，是否需要在返回值中体现 `adjusted_confidence` 及原因？
- 还是让调整透明运作，不告知 agent？
- 阈值（10/60/100/1200）需要通过实际数据校准

### 实施位置

- MCP server: `save_knowledge` handler（`mcp-server/server.py`）
- 或 backend: `server/repositories/knowledge.ts` 的 `importEntry()` 层

---

## 待实施：考古 agent 增加 review pass

### 问题

提取完一轮后缺少质量审计。新提取的条目可能与现有条目矛盾或重复。

### 方案（中等成本）

在考古 prompt 的 Process 部分增加一个 review 阶段：

1. 提取完所有候选后，逐一和现有条目对比
2. 发现矛盾 → 调用 `link_knowledge(action='contest')` 标记
3. 发现替代 → 调用 `link_knowledge(action='supersede')` 标记
4. 输出 review 报告

### 开放问题

- Review pass 的上下文开销是否过大？每条都要和全库比对
- 是否可以限制为仅和同 category 的条目比对？

---

## 待实施：Category 边界澄清

### 问题

现有 5 个 category 的边界模糊：

- `pattern` vs API reference / 文档性质内容
- `fact` vs `pattern` — "诊断方法"算哪个？
- `decision` 是否必须包含 rationale（为什么选 A 而非 B）

### 方案

在 `archaeology-agent-prompt.md` 的 category 表格中增加边界说明和判断标准：

| Category       | 核心特征       | 判断标准                                                        |
| -------------- | -------------- | --------------------------------------------------------------- |
| **gotcha**     | 违反直觉的行为 | "如果不知道这个，会踩坑吗？" → yes = gotcha                     |
| **pattern**    | 可复用的做法   | "未来会照此做吗？" → yes = pattern                              |
| **decision**   | 有选择的决策   | "有替代方案被否决了吗？" → yes = decision（必须包含 rationale） |
| **preference** | 团队/用户偏好  | "这是主观偏好还是客观事实？" → 偏好 = preference                |
| **fact**       | 客观技术事实   | "这是可验证的事实吗？" → yes = fact                             |

---

## 待讨论：自动提取 agent 完成度问题

### 问题

自动提取 agent 无法保证 100% 完成提取任务：

- **过多**: 提取了低价值信息，污染知识库
- **过少**: 遗漏了有价值的知识
- 大会话（数百条消息）可能超出 agent 的上下文窗口
- Agent 可能在中途被截断，导致部分会话未处理

### 可能的改进方向

1. **分批提取 + 进度追踪**: 已有 `archaeology_mark_processed` 的 cursor 机制，确保断点续提
2. **提取后置信度校准**: 新提取条目初始 confidence 较低（0.5），通过后续使用/反馈逐步提升
3. **定期审计**: 周期性运行 curator agent 审查近期提取的低置信度条目

---

## 待讨论：人工反馈驱动的即时知识提取

### 场景

用户在会话过程中发现 agent 的工作方式有问题（例如：agent 一直去 `logs/` 下找 `server.log`，但实际文件在项目根目录 `./server.log`）。用户希望：

1. **即时反馈**: 在当前会话中通过 thumbs-down 或标注的方式记录问题
2. **自动提取**: 会话结束后，系统自动根据标注内容提取知识，无需运行完整的考古提取任务
3. **低成本**: 不需要全文扫描整个会话，只处理标注位置附近的上下文

### 工作流设计

```
用户操作:
  1. 在有问题的消息上点 thumbs-down
  2. 输入简短原因（可选）: "server.log 在项目根目录，不在 logs/ 下"
  3. 保存

后端处理:
  1. 标注保存到 session_feedback 表 (session_id, message_index, feedback_type, reason, created_at)
  2. 定时任务（或会话结束时触发）扫描未处理的标注
  3. 提取标注位置前后 N 条消息作为上下文
  4. 调用 LLM 生成知识条目（比全文考古更聚焦、更便宜）
  5. 保存为 source_type='feedback'，初始 confidence 较高（0.8，因为有人工确认）

前端:
  - 已有 thumbs-down UI（截图中可见）
  - 需要增加: 原因输入框（已有，截图中的"原因（可选，按回车提交）"）
  - 需要增加: 反馈条目在知识面板中的标记（source_type='feedback'）
```

### 与全文考古的关系

| 维度     | 全文考古                   | 反馈驱动提取           |
| -------- | -------------------------- | ---------------------- |
| 触发方式 | 手动运行 archaeology agent | 自动（会话结束/定时）  |
| 扫描范围 | 整个会话                   | 标注位置 ± N 条消息    |
| 成本     | 高（读取全部消息）         | 低（仅读取标注上下文） |
| 精确度   | 依赖 agent 判断            | 人工标注 + LLM 辅助    |
| 置信度   | 0.5-0.7                    | 0.8（有人工确认）      |

### 需要解决的问题

1. **feedback 表设计**: 如何关联到 JSONL 中的具体消息？用 message_index 还是 cursor？
2. **定时任务 vs 事件驱动**: 会话结束时触发 vs 后台定期扫描？
3. **提取 prompt**: 需要专门的 feedback-to-knowledge prompt，比考古 prompt 更简洁
4. **去重**: 同一个问题用户可能反馈多次，需要合并

---

## 待讨论：Knowledge Curator Agent

### 问题

知识库随时间增长，需要定期维护：

- 合并相似条目
- 标记过时内容
- 解决矛盾条目
- 淘汰低价值条目

### 方案（高成本）

专门的 curator agent，定期运行：

1. 扫描所有 active 条目
2. 按 category 分组，组内两两比较相似度
3. 合并高度相似的条目（保留更高置信度的，supersede 另一个）
4. 标记可能矛盾的条目对为 `contested`
5. 输出审计报告

### 开放问题

- 运行频率？每天一次？每周一次？
- 上下文限制：大量条目无法一次性加载到上下文
- 是否需要人工确认合并/淘汰操作？
