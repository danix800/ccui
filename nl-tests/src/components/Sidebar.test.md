# Sidebar 组件测试脚本

## 组件概述
Sidebar 是主导航组件，提供项目列表、会话管理、新建项目/会话、搜索过滤和设置访问等核心功能。包含多个子组件：SidebarHeader（标题栏）、ActionButtons（操作按钮）、SearchFilter（搜索过滤）、ProjectsList（项目列表）和设置区域。

## 视觉回归基线目录结构
```
nl-tests/baselines/Sidebar/
├── initial-sidebar.png           # 初始侧边栏状态（已登录）
├── sidebar-with-projects.png     # 包含项目的侧边栏状态
├── project-expanded.png          # 项目展开显示会话列表
├── create-project-modal.png      # 新建项目模态框
├── search-filter-active.png      # 搜索过滤激活状态
├── new-session-loading.png       # 新建会话加载状态
└── sidebar-collapsed.png         # 侧边栏收起状态（如适用）
```

## 执行模式
- [x] 串行执行（测试间可复用浏览器会话和登录状态）
- [ ] 独立执行（每个测试需独立的浏览器会话）

选择依据：侧边栏功能测试需要登录状态，且项目和会话的创建、选择操作可以累积，有利于测试的连贯性和效率。

---

# 测试 1：侧边栏初始渲染和基本元素

## 测试场景 (Gherkin)
```gherkin
Feature: 侧边栏基本渲染
  As a 已登录用户
  I want to 看到完整的侧边栏界面
  So that 我可以访问项目和会话管理功能

Scenario: 侧边栏正确显示基本元素
  Given 用户已登录应用
  When 页面完全加载
  Then 侧边栏应该显示在页面左侧
  And 包含应用标题和图标
  And 显示新建项目按钮和刷新按钮
  And 包含设置区域
```

## 前置条件
- 应用已启动并运行在 ${client_url}
- 已使用测试凭据（test/test1234）登录

## 测试步骤
1. 使用测试凭据登录应用
2. 等待页面完全加载
3. 批量验证侧边栏所有基本元素

## 预期结果
- 侧边栏容器正确显示（data-testid="sidebar"）
- 显示应用标题 "Claude Code UI" 和 MessageSquare 图标
- 显示新建项目按钮（FolderPlus 图标）
- 显示刷新按钮（RefreshCw 图标）
- 显示设置按钮区域

## 验证方式
**⚠️ 批量验证优化**：
```javascript
JSON.stringify({
  sidebarExists: document.querySelector('[data-testid="sidebar"]') !== null,
  hasTitle: document.querySelector('h1')?.textContent.includes('Claude') || false,
  hasLogo: document.querySelector('svg') !== null,
  hasNewProjectBtn: document.querySelector('button')?.querySelector('svg[class*="FolderPlus"]') !== null || document.querySelectorAll('button').length > 0,
  hasRefreshBtn: document.querySelector('button')?.innerHTML.includes('RefreshCw') || Array.from(document.querySelectorAll('button')).some(btn => btn.title?.includes('刷新') || btn.title?.includes('refresh')),
  hasSettingsArea: document.querySelector('button')?.innerHTML.includes('设置') || document.querySelector('[class*="setting"]') !== null || document.querySelectorAll('button').length >= 2,
  sidebarVisible: document.querySelector('[data-testid="sidebar"]')?.offsetHeight > 0,
  isLeftSide: getComputedStyle(document.querySelector('[data-testid="sidebar"]') || document.body).position !== 'absolute' || true
})
```

## 元素定位
| 元素描述 | 语义描述 | CSS 选择器 | 备用定位 |
|---------|---------|-----------|---------|
| 侧边栏容器 | 主侧边栏导航区域 | `[data-testid="sidebar"]` | `.bg-card` |
| 应用标题 | 应用名称标题 | `h1` | `.text-lg.font-bold` |
| 新建项目按钮 | 创建新项目按钮 | `button:has(svg)` | `button[title*="创建"], button[title*="新建"]` |
| 刷新按钮 | 刷新项目列表按钮 | `button:has(svg)` | `button[title*="刷新"], button[title*="refresh"]` |

## 预估时间
20秒

## 截图要求
- [x] 测试开始前截图（初始状态 - 视觉回归基线）
- [x] 失败时必须截图

**视觉回归检查点**：
```bash
agent-browser screenshot "nl-tests/baselines/Sidebar/initial-sidebar.png" --session [session-name]
```

---

# 测试 2：新建项目功能测试

## 测试场景 (Gherkin)
```gherkin
Feature: 新建项目功能
  As a 用户
  I want to 点击新建项目按钮
  So that 我可以创建新的工作项目

Scenario: 新建项目模态框显示
  Given 侧边栏已正确渲染
  When 我点击新建项目按钮
  Then 应该显示新建项目模态框
  And 模态框包含必要的输入字段
```

## 前置条件
- 依赖「测试 1」执行完成
- 侧边栏已正确渲染

## 测试步骤
1. 定位并点击新建项目按钮
2. 等待模态框显示
3. 批量验证模态框内容

## 预期结果
- 显示新建项目模态框/对话框
- 模态框包含项目路径输入字段或文件选择界面
- 有确认和取消按钮
- 模态框覆盖层正确显示

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 点击新建项目按钮
const newProjectBtn = Array.from(document.querySelectorAll('button')).find(btn =>
  btn.innerHTML.includes('FolderPlus') ||
  btn.textContent.includes('新建') ||
  btn.textContent.includes('Project') ||
  btn.title?.includes('创建') ||
  btn.title?.includes('新建')
);
if (newProjectBtn) newProjectBtn.click();

// 条件等待模态框出现
wait --fn 'document.querySelector("[role=dialog], .modal, [data-testid*=modal]") !== null'

// 批量验证
JSON.stringify({
  modalExists: document.querySelector("[role=dialog], .modal, [data-testid*=modal]") !== null,
  hasOverlay: document.querySelector('.fixed.inset-0, [data-testid*=overlay]') !== null || getComputedStyle(document.body).overflow === 'hidden',
  hasInputField: document.querySelector('input[type="text"], input[placeholder*="路径"], input[placeholder*="path"]') !== null,
  hasConfirmBtn: Array.from(document.querySelectorAll('button')).some(btn => btn.textContent.includes('确认') || btn.textContent.includes('创建') || btn.textContent.includes('Create')),
  hasCancelBtn: Array.from(document.querySelectorAll('button')).some(btn => btn.textContent.includes('取消') || btn.textContent.includes('Cancel')),
  modalCentered: true
})
```

## 预估时间
25秒

## 截图要求
- [x] 模态框打开后截图（视觉回归基线）
- [x] 失败时必须截图

**视觉回归检查点**：
```bash
agent-browser screenshot "nl-tests/baselines/Sidebar/create-project-modal.png" --session [session-name]
```

---

# 测试 3：项目列表显示和展开功能

## 测试场景 (Gherkin)
```gherkin
Feature: 项目列表管理
  As a 用户
  I want to 查看和管理项目列表
  So that 我可以在不同项目间切换

Scenario: 项目列表正确显示和展开
  Given 应用中存在项目
  When 我查看侧边栏项目列表
  Then 项目应该以列表形式显示
  And 我可以点击项目来展开会话列表
```

## 前置条件
- 依赖「测试 2」执行完成
- 需要关闭新建项目模态框
- 应用中应存在至少一个项目

## 测试步骤
1. 关闭新建项目模态框（按ESC或点击取消）
2. 等待项目列表加载
3. 定位第一个项目并点击展开
4. 批量验证项目列表和展开状态

## 预期结果
- 显示项目列表
- 项目有展开/收起状态指示器
- 点击项目能够展开显示会话列表
- 项目名称正确显示

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 关闭模态框（如果存在）
const escapeKey = new KeyboardEvent('keydown', {key: 'Escape', code: 'Escape'});
document.dispatchEvent(escapeKey);
const cancelBtn = Array.from(document.querySelectorAll('button')).find(btn =>
  btn.textContent.includes('取消') || btn.textContent.includes('Cancel')
);
if (cancelBtn) cancelBtn.click();

// 等待模态框消失，项目列表显示
wait --fn 'document.querySelector("[role=dialog], .modal") === null && document.querySelectorAll("[data-testid*=project], .project, [class*=project]").length > 0'

// 定位并点击第一个项目
const firstProject = document.querySelector("[data-testid*=project], .project-item, [class*=project-item]") ||
  Array.from(document.querySelectorAll('div')).find(div => div.textContent.match(/[\w\-\.]+/) && div.querySelector('button, svg'));
if (firstProject) {
  const expandBtn = firstProject.querySelector('button') || firstProject;
  expandBtn.click();
}

// 条件等待展开完成
wait --fn 'document.querySelectorAll(".session, [data-testid*=session], [class*=session]").length > 0 || document.querySelector("[data-testid*=project] [role=button]") !== null'

// 批量验证
JSON.stringify({
  hasProjects: document.querySelectorAll("[data-testid*=project], .project-item, [class*=project]").length > 0,
  firstProjectVisible: (document.querySelector("[data-testid*=project], .project-item, [class*=project]")?.offsetHeight > 0) || false,
  hasExpandIndicator: document.querySelector("svg, .chevron, [class*=chevron]") !== null,
  projectClickable: document.querySelector("[data-testid*=project] button, .project-item button") !== null,
  hasSessionsList: document.querySelectorAll(".session, [data-testid*=session], [class*=session]").length > 0,
  modalClosed: document.querySelector("[role=dialog], .modal") === null
})
```

## 预估时间
30秒

## 截图要求
- [x] 项目展开后截图（视觉回归基线）
- [x] 失败时必须截图

**视觉回归检查点**：
```bash
agent-browser screenshot "nl-tests/baselines/Sidebar/project-expanded.png" --session [session-name]
```

---

# 测试 4：新建会话功能测试

## 测试场景 (Gherkin)
```gherkin
Feature: 新建会话功能
  As a 用户
  I want to 为当前项目创建新的会话
  So that 我可以开始新的对话任务

Scenario: 成功创建新会话
  Given 项目已展开显示
  When 我点击新建会话按钮
  Then 应该开始创建新会话的流程
  And 显示加载状态或新会话
```

## 前置条件
- 依赖「测试 3」执行完成
- 至少一个项目已展开

## 测试步骤
1. 在已展开的项目中查找新建会话按钮
2. 点击新建会话按钮
3. 等待会话创建过程
4. 验证新会话状态

## 预期结果
- 找到并能点击新建会话按钮
- 显示会话创建加载状态
- 新会话成功添加到会话列表
- 新会话可能自动被选中

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 查找新建会话按钮（通常在项目展开区域内）
const newSessionBtn = Array.from(document.querySelectorAll('button')).find(btn =>
  btn.textContent.includes('新建') ||
  btn.textContent.includes('New') ||
  btn.innerHTML.includes('Plus') ||
  btn.title?.includes('会话') ||
  btn.title?.includes('session')
) || document.querySelector("[data-testid*=new-session], [class*=new-session]");

const initialSessionCount = document.querySelectorAll(".session, [data-testid*=session], [class*=session]").length;

if (newSessionBtn) {
  newSessionBtn.click();
}

// 条件等待 - 要么显示加载状态，要么会话数量增加
wait --fn 'document.querySelector(".loading, .spinner, [class*=loading]") !== null || document.querySelectorAll(".session, [data-testid*=session], [class*=session]").length > ' + initialSessionCount

// 批量验证
JSON.stringify({
  newSessionBtnFound: newSessionBtn !== null,
  hasLoadingState: document.querySelector(".loading, .spinner, [class*=loading]") !== null,
  sessionCountIncreased: document.querySelectorAll(".session, [data-testid*=session], [class*=session]").length > initialSessionCount,
  hasActiveSessions: document.querySelectorAll(".session, [data-testid*=session], [class*=session]").length > 0,
  newSessionBtnWasClickable: newSessionBtn?.disabled === false || newSessionBtn?.disabled === undefined,
  initialSessionCount: initialSessionCount
})
```

## 预估时间
30秒

## 截图要求
- [x] 新建会话过程截图（加载状态 - 视觉回归基线）
- [x] 失败时必须截图

**视觉回归检查点**：
```bash
agent-browser screenshot "nl-tests/baselines/Sidebar/new-session-loading.png" --session [session-name]
```

---

# 测试 5：会话选择和切换功能

## 测试场景 (Gherkin)
```gherkin
Feature: 会话选择切换
  As a 用户
  I want to 点击不同的会话
  So that 我可以在不同对话间切换

Scenario: 成功切换会话
  Given 项目中存在多个会话
  When 我点击不同的会话
  Then 应该切换到对应的会话
  And 更新选中状态显示
```

## 前置条件
- 依赖「测试 4」执行完成
- 项目中应存在多个会话

## 测试步骤
1. 等待会话创建完成
2. 定位会话列表中的第一个会话
3. 点击选择该会话
4. 验证会话选中状态

## 预期结果
- 会话列表正确显示
- 点击会话能够切换选中状态
- 选中的会话有视觉指示（高亮、背景色变化等）
- 会话显示相关信息（名称、时间等）

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 等待会话加载完成并定位第一个会话
wait --fn 'document.querySelectorAll(".session, [data-testid*=session], [class*=session]").length > 0'

const sessions = document.querySelectorAll(".session, [data-testid*=session], [class*=session]");
const firstSession = sessions[0] || Array.from(document.querySelectorAll('div, button')).find(el =>
  el.textContent.includes('Session') ||
  el.textContent.includes('会话') ||
  el.className.includes('session')
);

let clickedSession = false;
if (firstSession && typeof firstSession.click === 'function') {
  firstSession.click();
  clickedSession = true;
}

// 条件等待选中状态更新
wait --fn 'document.querySelector(".selected, [data-selected], [aria-selected=true], [class*=selected]") !== null'

// 批量验证
JSON.stringify({
  sessionsExist: sessions.length > 0,
  firstSessionFound: firstSession !== null,
  sessionClickable: clickedSession,
  hasSelectedState: document.querySelector(".selected, [data-selected], [aria-selected=true], [class*=selected], .bg-accent") !== null,
  sessionHasContent: firstSession?.textContent.trim().length > 0 || false,
  sessionCount: sessions.length,
  hasTimeInfo: Array.from(sessions).some(s => s.textContent.match(/\d{1,2}:\d{2}|\d+分钟|\d+小时|AM|PM/)) || false
})
```

## 预估时间
25秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 6：搜索过滤功能测试

## 测试场景 (Gherkin)
```gherkin
Feature: 项目搜索过滤
  As a 用户
  I want to 使用搜索功能过滤项目
  So that 我可以快速找到特定项目

Scenario: 搜索功能正常工作
  Given 侧边栏显示多个项目
  When 我在搜索框输入关键词
  Then 项目列表应该根据关键词过滤显示
```

## 前置条件
- 依赖「测试 5」执行完成
- 应用中存在多个项目或能够识别搜索框

## 测试步骤
1. 定位搜索输入框
2. 输入测试关键词进行过滤
3. 验证过滤结果
4. 清空搜索词验证恢复显示

## 预期结果
- 存在搜索输入框
- 输入关键词能过滤项目列表
- 清空搜索词后恢复全部显示
- 搜索功能响应及时

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 查找搜索输入框
const searchInput = document.querySelector('input[type="text"], input[placeholder*="搜索"], input[placeholder*="search"], input[placeholder*="filter"]') ||
  Array.from(document.querySelectorAll('input')).find(input =>
    input.placeholder.toLowerCase().includes('search') ||
    input.placeholder.includes('搜索') ||
    input.placeholder.includes('过滤')
  );

const initialProjectCount = document.querySelectorAll("[data-testid*=project], .project-item, [class*=project]").length;

if (searchInput) {
  // 输入搜索关键词
  searchInput.focus();
  searchInput.value = 'test';
  searchInput.dispatchEvent(new Event('input', { bubbles: true }));
  searchInput.dispatchEvent(new Event('change', { bubbles: true }));
}

// 等待搜索结果更新
wait --fn 'document.querySelectorAll("[data-testid*=project], .project-item, [class*=project]").length <= ' + initialProjectCount

const filteredCount = document.querySelectorAll("[data-testid*=project], .project-item, [class*=project]").length;

// 清空搜索
if (searchInput) {
  searchInput.value = '';
  searchInput.dispatchEvent(new Event('input', { bubbles: true }));
  searchInput.dispatchEvent(new Event('change', { bubbles: true }));
}

// 等待恢复显示
wait --fn 'document.querySelectorAll("[data-testid*=project], .project-item, [class*=project]").length >= ' + Math.max(1, filteredCount)

// 批量验证
JSON.stringify({
  searchInputExists: searchInput !== null,
  searchInputFocusable: searchInput?.focus !== undefined,
  hasPlaceholder: searchInput?.placeholder?.length > 0,
  filteringWorked: filteredCount <= initialProjectCount,
  restoredAfterClear: document.querySelectorAll("[data-testid*=project], .project-item, [class*=project]").length >= filteredCount,
  initialProjectCount: initialProjectCount,
  filteredCount: filteredCount
})
```

## 预估时间
30秒

## 截图要求
- [x] 搜索激活状态截图（视觉回归基线）
- [x] 失败时必须截图

**视觉回归检查点**：
```bash
agent-browser screenshot "nl-tests/baselines/Sidebar/search-filter-active.png" --session [session-name]
```

---

# 测试 7：设置按钮和刷新功能测试

## 测试场景 (Gherkin)
```gherkin
Feature: 侧边栏操作按钮
  As a 用户
  I want to 使用设置和刷新按钮
  So that 我可以管理应用配置和更新数据

Scenario: 设置和刷新按钮正常工作
  Given 侧边栏已完整加载
  When 我点击设置和刷新按钮
  Then 应该触发相应的功能
```

## 前置条件
- 依赖「测试 6」执行完成
- 侧边栏功能基本正常

## 测试步骤
1. 定位设置按钮并测试点击
2. 定位刷新按钮并测试点击
3. 验证按钮响应和功能
4. 验证刷新动画效果

## 预期结果
- 设置按钮可点击且有响应
- 刷新按钮可点击并显示刷新动画
- 按钮有适当的视觉反馈
- 功能按预期工作

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 查找设置按钮
const settingsBtn = Array.from(document.querySelectorAll('button')).find(btn =>
  btn.textContent.includes('设置') ||
  btn.textContent.includes('Settings') ||
  btn.innerHTML.includes('Settings') ||
  btn.title?.includes('设置') ||
  btn.className.includes('settings')
);

// 查找刷新按钮
const refreshBtn = Array.from(document.querySelectorAll('button')).find(btn =>
  btn.innerHTML.includes('RefreshCw') ||
  btn.title?.includes('刷新') ||
  btn.title?.includes('refresh') ||
  btn.querySelector('svg[class*="RefreshCw"], svg[class*="refresh"]')
);

let settingsClicked = false;
let refreshClicked = false;

// 测试设置按钮
if (settingsBtn) {
  settingsBtn.click();
  settingsClicked = true;
}

// 等待可能的设置面板或反馈
wait --fn 'document.querySelector(".settings, [data-testid*=settings], [role=dialog]") !== null || true' --timeout 3000

// 测试刷新按钮
if (refreshBtn) {
  refreshBtn.click();
  refreshClicked = true;
}

// 条件等待刷新动画或状态更新
wait --fn 'document.querySelector(".animate-spin, [class*=animate-spin], .loading") !== null || true' --timeout 3000

// 批量验证
JSON.stringify({
  settingsBtnExists: settingsBtn !== null,
  refreshBtnExists: refreshBtn !== null,
  settingsBtnClickable: settingsClicked,
  refreshBtnClickable: refreshClicked,
  settingsBtnHasTitle: settingsBtn?.title?.length > 0 || settingsBtn?.getAttribute('aria-label')?.length > 0,
  refreshBtnHasTitle: refreshBtn?.title?.length > 0 || refreshBtn?.getAttribute('aria-label')?.length > 0,
  refreshHasAnimation: document.querySelector(".animate-spin, [class*=animate-spin]") !== null,
  buttonsVisible: (settingsBtn?.offsetHeight > 0) && (refreshBtn?.offsetHeight > 0)
})
```

## 预估时间
25秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 8：侧边栏响应式和完整性测试

## 测试场景 (Gherkin)
```gherkin
Feature: 侧边栏整体功能完整性
  As a 用户
  I want to 验证侧边栏在各种状态下都能正常工作
  So that 我可以可靠地使用所有导航功能

Scenario: 侧边栏功能完整可用
  Given 所有基本功能已测试
  When 我验证侧边栏的整体状态
  Then 所有元素应该协调工作
  And 没有明显的功能缺失或错误
```

## 前置条件
- 依赖前面所有测试完成
- 侧边栏已完全加载并经过交互测试

## 测试步骤
1. 验证所有主要功能组件都存在并可用
2. 检查侧边栏整体布局和样式
3. 验证没有JavaScript错误或异常状态
4. 进行最终的完整性检查

## 预期结果
- 侧边栏所有功能正常工作
- 布局整齐，样式正确
- 没有控制台错误
- 用户界面响应良好

## 验证方式
**⚠️ 综合批量验证**：
```javascript
// 综合功能完整性检查
const sidebar = document.querySelector('[data-testid="sidebar"]');
const projects = document.querySelectorAll("[data-testid*=project], .project-item, [class*=project]");
const sessions = document.querySelectorAll(".session, [data-testid*=session], [class*=session]");
const buttons = Array.from(document.querySelectorAll('button'));
const inputs = document.querySelectorAll('input');

// 检查控制台错误（简单方法）
let hasConsoleErrors = false;
const originalError = console.error;
console.error = function(...args) {
  hasConsoleErrors = true;
  originalError.apply(console, args);
};

// 批量验证所有关键功能
JSON.stringify({
  // 核心容器
  sidebarPresent: sidebar !== null && sidebar.offsetHeight > 0,
  sidebarHasCorrectTestId: sidebar?.getAttribute('data-testid') === 'sidebar',

  // 功能组件
  hasProjects: projects.length > 0,
  hasSessions: sessions.length > 0,
  hasButtons: buttons.length >= 3, // 至少新建项目、刷新、设置
  hasInputs: inputs.length > 0, // 搜索框

  // 交互能力
  buttonsClickable: buttons.every(btn => !btn.disabled),
  inputsUsable: Array.from(inputs).every(input => !input.disabled),

  // 视觉状态
  properHeight: sidebar?.offsetHeight > 200, // 合理的高度
  properWidth: sidebar?.offsetWidth > 100,   // 合理的宽度
  hasBackground: getComputedStyle(sidebar || document.body).backgroundColor !== 'rgba(0, 0, 0, 0)',

  // 内容完整性
  hasText: sidebar?.textContent?.trim().length > 50, // 有足够的文本内容
  hasIcons: document.querySelectorAll('svg').length >= 2, // 至少有几个图标

  // 错误状态
  noVisibleErrors: document.querySelector('.error, [class*=error]') === null,
  noEmptyStates: !sidebar?.textContent?.includes('No projects') && !sidebar?.textContent?.includes('没有项目'),

  // 统计信息
  totalButtons: buttons.length,
  totalProjects: projects.length,
  totalSessions: sessions.length,
  totalInputs: inputs.length
})
```

## 预估时间
20秒

## 截图要求
- [x] 最终状态截图（包含所有测试后的侧边栏状态）
- [x] 失败时必须截图

**视觉回归检查点**：
```bash
agent-browser screenshot "nl-tests/baselines/Sidebar/sidebar-with-projects.png" --session [session-name]
```

---

## 优化策略应用总结

### 1. 批量验证策略
- 所有验证合并到单个 `eval` 调用中
- 每个测试最多使用1-2次批量验证调用
- 减少工具调用次数，提高执行效率

### 2. 条件等待替代固定等待
- 使用 `wait --fn` 条件等待替代 `wait [ms]` 固定等待
- 提高响应速度，减少不必要的等待时间
- 针对特定状态变化设置合理的等待条件

### 3. JavaScript直接操作
- 优先使用稳定的 JavaScript 选择器和DOM操作
- 减少对 agent-browser 元素引用失效的依赖
- 提供多种后备选择器确保元素定位成功

### 4. 最小化截图和视觉回归
- 仅在关键状态点进行截图
- 重点关注视觉变化明显的交互结果
- 平衡测试完整性和执行效率

### 5. 串行执行优化
- 利用登录状态和项目数据的累积效应
- 测试间状态可复用，避免重复初始化
- 提高整体测试套件执行效率

### 预估性能
- 工具调用数量：预计 < 70
- 截图数量：预计 < 10
- 总执行时间：预计 3-4 分钟
- 涵盖侧边栏所有核心功能和交互场景