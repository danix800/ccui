---
kind: plan
status: done
owner: dingfei
created: 2026-03-20
updated: 2026-03-20
archived_from: docs/plans/2026-03-20-branch-selector-design.md
---

# 分支选择器设计

> Outline 面板标题栏的下拉分支选择器，用于在 List/消息面板中切换查看不同分支。

**日期**: 2026-03-20
**分支**: feature/outline-tree
**前置**: Outline 树状视图基本完成

---

## 1. 交互流程

```
标题栏：  目录  [List] [Tree]  [▼ 分支 C ✦]  [用户消息 ▼]

点击下拉框展开：
┌─────────────────────────┐
│ 段落 1                  │
│   ├ 分支 A (3)          │
│   ├ 分支 B (5)          │
│   └ 分支 C (12) ✦       │ ← 当前
│ 段落 2                  │
│   └ 主链 (8) ✦          │
└─────────────────────────┘

选择分支 A → List 和消息面板切换到分支 A 的消息
```

## 2. 数据来源

从已有的 `OutlineForestResponse.segments` 中提取：

1. 遍历每个 segment 的树，找到所有 `type === 'branch'` 节点（只保留 rewind 分支，跳过 parallel_tools/multi_turn）
2. 每个 branch 节点有 `isActiveBranch`、`forkType`、`branchStats`
3. 无分叉的 segment 生成一个"主链"条目

数据结构：

```typescript
interface BranchOption {
  id: string; // branch node id
  segmentIndex: number;
  label: string; // "分支 A" / "主链"
  messageCount: number;
  isActive: boolean; // 是否活跃分支
  path: string[]; // buildLinearView 所需的 uuid 路径
}
```

## 3. 组件设计

### 3.1 BranchSelector（下拉框组件）

- 位置：标题栏，在 `List | Tree` 切换按钮之后
- 只在 List 模式下显示（Tree 模式有完整的分支结构）
- Trigger：当前选中分支名称 + ▼
- Dropdown：按 segment 分组的分支列表

### 3.2 状态管理

在 `useSessionOutline` hook 中添加：

```typescript
selectedBranch: BranchOption | null;       // 当前选中分支
branchOptions: BranchOption[];             // 所有可选分支
selectBranch: (branch: BranchOption) => void;
```

默认选中活跃分支。切换分支时：

1. 更新 `selectedBranch`
2. 更新 `viewingBranch`（复用已有的分支切换逻辑）
3. List 视图和消息面板同步切换

### 3.3 List 视图变化

选中分支后，List 视图展示该分支的线性消息列表（已有的 linear outline entries）。
切换分支时重新加载对应分支的 outline entries。

## 4. 实现步骤

1. 从 treeData 提取 BranchOption 列表（工具函数）
2. 创建 BranchSelector 下拉组件
3. 在 SessionOutlinePanel 标题栏集成
4. 选择分支时触发 switchBranch 联动消息面板

## 5. 边界情况

- 无分叉的会话：下拉框显示"主链 ✦"，只有一个选项
- 多段落无分叉：每段落一个"主链"条目
- 嵌套分叉：只展示第一层分叉的分支（嵌套分叉在 Tree 视图中查看）
