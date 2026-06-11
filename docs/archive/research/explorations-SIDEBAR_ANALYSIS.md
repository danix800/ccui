---
kind: spec
status: accepted
owner: dingfei
created: 2026-02-09
updated: 2026-02-09
archived_from: docs/explorations/SIDEBAR_ANALYSIS.md
---

# Sidebar 侧边栏详细技术分析

## 1. 整体架构

```
┌─────────────────────────────────────────────────────────────────┐
│                         Sidebar.tsx                              │
│                     (主容器组件，协调所有子组件)                   │
├─────────────────────────────────────────────────────────────────┤
│  ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────┐  │
│  │  SidebarHeader  │  │  ActionButtons  │  │  SearchFilter   │  │
│  │   (标题/折叠)    │  │  (刷新/新建)    │  │   (搜索过滤)    │  │
│  └─────────────────┘  └─────────────────┘  └─────────────────┘  │
│  ┌─────────────────────────────────────────────────────────────┐ │
│  │                      ProjectsList                           │ │
│  │  ┌─────────────────────────────────────────────────────┐   │ │
│  │  │  ProjectItem (可折叠)                                │   │ │
│  │  │  ├── MobileProjectHeader / DesktopProjectHeader     │   │ │
│  │  │  └── SessionsList (展开时显示)                       │   │ │
│  │  │      └── SessionItem × N                            │   │ │
│  │  └─────────────────────────────────────────────────────┘   │ │
│  └─────────────────────────────────────────────────────────────┘ │
│  ┌─────────────────┐  ┌─────────────────┐                       │
│  │VersionUpdate   │  │ SidebarSettings │                       │
│  │  Notification  │  │   (设置入口)    │                       │
│  └─────────────────┘  └─────────────────┘                       │
│  ┌─────────────────────────────────────────────────────────────┐ │
│  │                    SidebarModals                            │ │
│  │  (所有弹窗: 删除确认、上下文菜单、新建项目向导等)             │ │
│  └─────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────┘
```

## 2. 文件结构

```
src/components/
├── Sidebar.tsx                    # 主组件 (协调器)
├── sidebar/
│   ├── hooks/
│   │   ├── useSessionData.ts      # 会话数据处理
│   │   └── useProjectDisplay.ts   # 项目显示逻辑
│   ├── components/
│   │   ├── MobileProjectHeader.tsx   # 移动端项目头
│   │   ├── DesktopProjectHeader.tsx  # 桌面端项目头
│   │   ├── SessionsList.tsx          # 会话列表
│   │   └── SessionItem.tsx           # 单个会话项
│   ├── ProjectsList.tsx           # 项目列表容器
│   ├── ProjectItem.tsx            # 单个项目项
│   ├── SearchFilter.tsx           # 搜索框
│   ├── ActionButtons.tsx          # 操作按钮
│   ├── SidebarHeader.tsx          # 顶部标题栏
│   ├── SidebarSettings.tsx        # 设置入口
│   ├── SidebarModals.tsx          # 所有弹窗集合
│   ├── LoadingState.tsx           # 加载状态
│   ├── EmptyStates.tsx            # 空状态
│   ├── CopyToast.tsx              # 复制提示
│   ├── ProjectContextMenu.tsx     # 右键菜单
│   ├── DeleteConfirmationModal.tsx
│   ├── SessionDeleteConfirmationModal.tsx
│   └── DeleteAllSessionsConfirmationModal.tsx
├── hooks/
│   └── useSidebar.ts              # Sidebar状态管理
└── utils/
    └── sidebarUtils.ts            # 工具函数
```

## 3. 状态管理设计

### 3.1 核心状态 (`useSidebarState` hook)

```typescript
// src/hooks/useSidebar.ts
export const useSidebarState = (projects) => {
  // ===== 项目展开/折叠 =====
  const [expandedProjects, setExpandedProjects] = useState(new Set());

  // ===== 编辑状态 =====
  const [editingProject, setEditingProject] = useState(null);    // 正在编辑的项目
  const [editingName, setEditingName] = useState('');            // 编辑中的名称
  const [editingSession, setEditingSession] = useState(null);    // 正在编辑的会话
  const [editingSessionName, setEditingSessionName] = useState('');

  // ===== 弹窗控制 =====
  const [showNewProject, setShowNewProject] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState(null);
  const [sessionDeleteConfirmation, setSessionDeleteConfirmation] = useState(null);
  const [deleteAllSessionsConfirmation, setDeleteAllSessionsConfirmation] = useState(null);
  const [contextMenu, setContextMenu] = useState(null);

  // ===== 加载状态 =====
  const [loadingSessions, setLoadingSessions] = useState({});    // { projectName: boolean }
  const [deletingProjects, setDeletingProjects] = useState(new Set());
  const [isRefreshing, setIsRefreshing] = useState(false);

  // ===== 会话数据 =====
  const [additionalSessions, setAdditionalSessions] = useState({}); // 分页加载的额外会话
  const [initialSessionsLoaded, setInitialSessionsLoaded] = useState(new Set());
  const [activeSessions, setActiveSessions] = useState({});      // 活跃会话状态

  // ===== UI 状态 =====
  const [searchFilter, setSearchFilter] = useState('');
  const [projectSortOrder, setProjectSortOrder] = useState('name'); // 'name' | 'date'
  const [currentTime, setCurrentTime] = useState(new Date());    // 用于时间显示更新
  const [copyToast, setCopyToast] = useState(null);
};
```

### 3.2 状态流转图

```
用户操作                           状态变化                        UI 更新
────────                          ────────                       ────────
点击项目展开     ──→  expandedProjects.add(name)    ──→  显示 SessionsList
点击项目折叠     ──→  expandedProjects.delete(name) ──→  隐藏 SessionsList
点击会话         ──→  onSessionSelect(session)      ──→  高亮选中 + 右侧面板切换
右键项目         ──→  setContextMenu({x,y,project}) ──→  显示上下文菜单
搜索输入         ──→  setSearchFilter(text)         ──→  过滤项目列表
删除确认         ──→  setDeleteConfirmation(data)   ──→  显示确认弹窗
```

## 4. 交互设计详解

### 4.1 项目列表交互

```
┌─────────────────────────────────────────┐
│ 🔍 搜索项目...                          │  ← 实时过滤
├─────────────────────────────────────────┤
│ ⭐ AI Master              ▼ 3 sessions  │  ← 始终置顶
│    ├── Session 1 (running)   🔵        │  ← 状态指示
│    ├── Session 2             2h ago    │
│    └── [+ 新建会话]                     │
├─────────────────────────────────────────┤
│ ⭐ my-project             ▶ 5 sessions  │  ← 收藏置顶
├─────────────────────────────────────────┤
│    other-project          ▶ 2 sessions  │  ← 按名称/时间排序
└─────────────────────────────────────────┘
```

**排序规则** (`sidebarUtils.ts:124-157`):
1. AI Master 项目始终最前
2. 收藏(starred)项目次之
3. 其他项目按名称或最近活动时间排序

### 4.2 会话项交互

```typescript
// SessionItem.tsx - 桌面端悬停显示操作按钮
<div className="hidden md:block">
  <Button onClick={() => onSessionClick(session)}>
    {/* 会话信息 */}
  </Button>

  {/* 悬停时显示的操作按钮 */}
  <div className="opacity-0 group-hover:opacity-100">
    <button onClick={onStartEditingSession}>✏️</button>
    <button onClick={onDeleteSession}>🗑️</button>
  </div>
</div>
```

**会话状态指示**:
- `running` → 蓝色脉冲圆点
- `waiting_input` → 琥珀色脉冲圆点
- `idle` → 无指示

### 4.3 响应式设计

| 功能 | 桌面端 | 移动端 |
|------|--------|--------|
| 项目头 | `DesktopProjectHeader` | `MobileProjectHeader` |
| 悬停效果 | 显示操作按钮 | 无悬停，直接显示 |
| 右键菜单 | 支持 | 长按触发 |
| 新建会话按钮 | 在会话列表底部 | 固定位置 |
| 触摸处理 | 无需 | `handleTouchClick` 防双击 |

## 5. 数据流设计

### 5.1 项目数据来源

```
App.tsx
  │
  └── useProjects() hook
        │
        ├── 初始加载: GET /api/projects
        │
        └── 实时更新: WebSocket 'projects_updated' 消息
              │
              └── updateProjectsFromWebSocket()
                    │
                    └── Sidebar 重新渲染
```

### 5.2 会话数据处理

```typescript
// sidebarUtils.ts:79-102
export const getAllSessions = (project, additionalSessions) => {
  // 1. 合并 Claude 会话 (初始 + 分页加载的)
  const claudeSessions = [...project.sessions, ...additionalSessions[project.name]]
    .map(s => ({ ...s, __provider: 'claude' }));

  // 2. 添加 Cursor 会话
  const cursorSessions = project.cursorSessions
    .map(s => ({ ...s, __provider: 'cursor' }));

  // 3. 添加 Codex 会话
  const codexSessions = project.codexSessions
    .map(s => ({ ...s, __provider: 'codex' }));

  // 4. 按最近活动时间排序
  return [...claudeSessions, ...cursorSessions, ...codexSessions]
    .sort((a, b) => new Date(b.lastActivity) - new Date(a.lastActivity));
};
```

### 5.3 会话选择流程

```
用户点击会话
    │
    ↓
SessionItem.onClick()
    │
    ↓
onSessionClick(session, projectName)
    │
    ↓
sessionManagement.handleSessionClick()
    │
    ├── 检查会话状态 (completed/failed 时清除标记)
    │
    └── 调用 onSessionSelect(session)
          │
          ↓
App.tsx handleSessionSelect()
    │
    ├── setSelectedSession(session)
    │
    └── 触发右侧 ChatInterface 切换会话
```

## 6. 核心 Hook 设计

### 6.1 useProjectManagement

```typescript
// 项目管理操作
const projectManagement = useProjectManagement({
  // 状态
  expandedProjects, editingProject, editingName, deleteConfirmation,
  // 操作
  toggleProject,      // 展开/折叠
  startEditing,       // 开始重命名
  saveProjectName,    // 保存名称
  cancelEditing,      // 取消编辑
  deleteProject,      // 删除项目
});
```

### 6.2 useSessionManagement

```typescript
// 会话管理操作
const sessionManagement = useSessionManagement({
  // 状态
  sessionDeleteConfirmation, editingSession, loadingSessions, activeSessions,
  // 操作
  handleSessionClick,       // 点击会话
  showDeleteSessionConfirmation,  // 显示删除确认
  loadMoreSessions,         // 加载更多会话
  updateSessionSummary,     // 更新会话摘要
});
```

### 6.3 useContextMenu

```typescript
// 右键菜单操作
const contextMenuHandlers = useContextMenu(contextMenu, setContextMenu, copyToast, setCopyToast);
// 提供: handleContextMenu, handleContextMenuRename, handleContextMenuCopyName/Path, handleContextMenuDelete
```

## 7. 性能优化

### 7.1 虚拟化 & 懒加载

- 会话列表支持**分页加载** (`loadMoreSessions`)
- 项目初始只显示前 N 个会话，点击"加载更多"获取更多

### 7.2 时间显示优化

```typescript
// 每分钟更新一次 currentTime，触发时间显示刷新
useEffect(() => {
  const timer = setInterval(() => {
    setCurrentTime(new Date());
  }, 60000);  // 60秒
  return () => clearInterval(timer);
}, []);
```

### 7.3 防抖搜索

搜索过滤直接使用 `filterProjects()` 同步过滤，因为是纯前端过滤，数据量不大时性能可接受。

## 8. 关键交互流程图

### 8.1 新建会话流程

```
点击 [+ 新建会话]
       │
       ↓
onNewSession(project)
       │
       ↓
App.handleNewSession()
       │
       ├── setSelectedProject(project)
       │
       └── setSelectedSession(null)  // 清空选中
             │
             ↓
ChatInterface 显示空白输入界面
       │
       ↓
用户输入第一条消息
       │
       ↓
发送到后端，创建真实 session
       │
       ↓
WebSocket 返回 session-created
       │
       ↓
Sidebar 刷新，显示新会话
```

### 8.2 删除会话流程

```
点击删除按钮
       │
       ↓
showDeleteSessionConfirmation(projectName, sessionId, name, provider)
       │
       ↓
显示 SessionDeleteConfirmationModal
       │
       ├── 取消 → 关闭弹窗
       │
       └── 确认 → confirmDeleteSession()
                    │
                    ↓
             DELETE /api/projects/{name}/sessions/{id}
                    │
                    ↓
             onSessionDelete(projectName, sessionId)
                    │
                    ↓
             刷新项目列表
```

## 9. 国际化支持

```typescript
const { t } = useTranslation('sidebar');

// 使用示例
t('sessions.newSession')      // "新建会话"
t('time.minutesAgo', { count: 5 })  // "5 分钟前"
t('projects.noSessions')      // "暂无会话"
```

## 10. 与右侧面板的联动

### 10.1 选中状态同步

Sidebar 中的 `selectedSession` 和 `selectedProject` 与 App.tsx 中的状态同步：

```typescript
// App.tsx
const [selectedProject, setSelectedProject] = useState(null);
const [selectedSession, setSelectedSession] = useState(null);

// 传递给 Sidebar
<Sidebar
  selectedProject={selectedProject}
  selectedSession={selectedSession}
  onProjectSelect={handleProjectSelect}
  onSessionSelect={handleSessionSelect}
/>

// 传递给 ChatInterface (右侧面板)
<ChatInterface
  selectedProject={selectedProject}
  selectedSession={selectedSession}
/>
```

### 10.2 WebSocket 消息过滤

右侧面板根据 `selectedSession.id` 过滤 WebSocket 消息，只显示当前会话的内容。

## 11. 项目展开/折叠状态详解

### 11.1 状态定义

项目展开/折叠状态保存在 `useSidebarState` hook 中：

```typescript
// src/hooks/useSidebar.ts:59
const [expandedProjects, setExpandedProjects] = useState<any>(new Set());
```

使用 `Set` 数据结构存储已展开的项目名称。

### 11.2 状态修改逻辑

有**两处代码**会修改 `expandedProjects` 状态，均采用**累加模式**（支持多项目同时展开）：

#### (1) 用户点击项目头 - `toggleProject` (useProjects.ts:421-431)

```typescript
const toggleProject = (projectName) => {
  setExpandedProjects(prev => {
    const newExpanded = new Set(prev);
    if (newExpanded.has(projectName)) {
      newExpanded.delete(projectName);
    } else {
      newExpanded.add(projectName);
    }
    return newExpanded;
  });
};
```

**行为**：切换指定项目的展开/折叠状态，不影响其他项目。

#### (2) 会话选中时自动展开 - `useEffect` (useProjects.ts:406-418)

```typescript
useEffect(() => {
  if (selectedSession && selectedProject) {
    setExpandedProjects(prev => {
      if (prev.has(selectedProject.name)) {
        return prev; // 已展开则不变
      }
      return new Set([...prev, selectedProject.name]);
    });
  }
}, [selectedSession?.id, selectedProject?.name, setExpandedProjects]);
```

**行为**：选中会话时自动展开其所属项目，不影响其他已展开的项目。

### 11.3 交互设计

| 操作 | 行为 |
|------|------|
| 点击项目头 | 仅切换展开/折叠，不切换会话 |
| 点击会话 | 切换到该会话，自动展开所属项目 |

### 11.4 高亮显示规则

- **项目高亮**：当前选中会话所属的项目会高亮（通过 `selectedSession.__projectName` 判断）
- **会话高亮**：当前选中的会话会高亮（通过 `selectedSession.id` 判断）
- 高亮样式：`bg-primary/10 border-l-2 border-primary`

### 11.5 状态流转图

```
                     ┌────────────────────────┐
                     │   expandedProjects     │
                     │   (Set<projectName>)   │
                     └────────────────────────┘
                              │ │
         ┌────────────────────┘ └────────────────────┐
         │                                           │
         ▼                                           ▼
┌─────────────────────────────────┐    ┌─────────────────────────────────┐
│  toggleProject (用户点击)        │    │  useEffect (会话选中)            │
│  累加模式 (支持多项目展开)       │    │  累加模式 (支持多项目展开)       │
│                                 │    │                                 │
│  toggle: add/delete projectName │    │  add: 选中会话的项目             │
└─────────────────────────────────┘    └─────────────────────────────────┘
```

---

## 12. 总结

Sidebar 的设计特点：

1. **模块化拆分**：按功能拆分为多个子组件和 hooks
2. **响应式设计**：桌面/移动端使用不同的组件
3. **状态集中管理**：通过 `useSidebarState` 统一管理所有状态
4. **数据驱动**：项目和会话数据从 props 传入，自动响应更新
5. **交互分离**：UI 组件与业务逻辑通过 hooks 分离
6. **多 Provider 支持**：统一展示 Claude/Cursor/Codex 三种会话
7. **实时状态同步**：通过 WebSocket 和轮询保持会话状态最新

## 相关文档

- [SESSION_FLOW_OVERVIEW.md](./SESSION_FLOW_OVERVIEW.md) - 会话技术流程总览
- [ARCHITECTURE_DIAGRAM.txt](./ARCHITECTURE_DIAGRAM.txt) - 系统架构图
- [TECHNICAL_INDEX.md](./TECHNICAL_INDEX.md) - 技术索引
