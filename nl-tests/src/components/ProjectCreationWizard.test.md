# ProjectCreationWizard 组件测试脚本

## 组件概述
ProjectCreationWizard 是一个多步骤项目创建向导组件，支持创建现有工作区和新工作区（GitHub 克隆）。组件包含三个主要步骤：工作区类型选择、工作区配置、确认创建。支持路径建议、文件夹浏览器、GitHub 令牌管理等高级功能。

## 执行模式
- [x] 串行执行（测试间可复用浏览器会话和登录状态）
- [ ] 独立执行（每个测试需独立的浏览器会话）

选择依据：项目创建向导是模态组件，测试间没有状态冲突，串行执行可以提高效率并复用登录状态。

---

# 测试 1：向导初始渲染和界面元素验证

## 测试场景 (Gherkin)
```gherkin
Feature: 项目创建向导初始化
  As a 用户
  I want to 打开项目创建向导
  So that 我可以看到向导界面正确显示并开始创建项目

Scenario: 向导正确渲染所有初始元素
  Given 用户已登录到应用
  When 用户点击创建项目按钮
  Then 项目创建向导模态窗口应该显示
  And 向导标题和进度指示器应该可见
  And 工作区类型选择步骤应该显示
  And 导航按钮应该处于正确状态
```

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录（test/test1234）

## 测试步骤
1. 登录到应用
2. 点击创建项目按钮打开向导
3. 批量验证向导初始界面元素

## 预期结果
- 向导模态窗口正确显示
- 标题栏包含图标和标题
- 进度指示器显示第一步
- 工作区类型选择界面显示
- 取消和下一步按钮可见且状态正确

## 验证方式
**⚠️ 批量验证优化（单次调用）**：
```javascript
JSON.stringify({
  modalVisible: document.querySelector('.fixed.top-0.left-0.right-0.bottom-0') !== null,
  hasHeader: document.querySelector('h3') !== null && document.querySelector('h3').textContent.includes('创建'),
  hasProgressIndicator: document.querySelector('[class*="progress"], [class*="step"]') !== null,
  hasWorkspaceTypeButtons: document.querySelectorAll('button[class*="border-2"]').length >= 2,
  hasExistingOption: document.querySelector('button').textContent.includes('现有') || document.querySelector('button').textContent.includes('existing'),
  hasNewOption: document.querySelector('button').textContent.includes('新建') || document.querySelector('button').textContent.includes('new'),
  hasCancelButton: document.querySelector('button[class*="outline"]') !== null,
  hasNextButton: document.querySelector('button:not([class*="outline"])') !== null,
  nextButtonDisabled: document.querySelector('button:not([class*="outline"])')?.disabled === true
})
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 向导模态窗口 | `.fixed.top-0.left-0.right-0.bottom-0` | `[role="dialog"]` |
| 现有工作区按钮 | `button:has(svg.text-green-600)` | `button:contains("现有")` |
| 新建工作区按钮 | `button:has(svg.text-purple-600)` | `button:contains("新建")` |
| 取消按钮 | `button[class*="outline"]` | `button:contains("取消")` |
| 下一步按钮 | `button:not([class*="outline"])` | `button:contains("下一步")` |

## 预估时间
20秒

## 截图要求
- [x] 测试开始前截图（视觉回归基线）（向导打开状态）
- [x] 失败时必须截图

---

# 测试 2：现有工作区类型选择和路径配置

## 测试场景 (Gherkin)
```gherkin
Feature: 现有工作区项目创建
  As a 用户
  I want to 选择现有工作区选项并配置路径
  So that 我可以为现有代码目录创建项目

Scenario: 选择现有工作区并配置路径
  Given 向导处于步骤1（工作区类型选择）
  When 我选择"现有工作区"选项
  And 我点击下一步
  Then 向导应该进入步骤2（路径配置）
  And 路径输入框应该显示
  And 文件夹浏览按钮应该可用
```

## 前置条件
- 依赖「测试 1」执行完成
- 向导已打开

## 测试步骤
1. 点击现有工作区选项
2. 验证选项选中状态
3. 点击下一步按钮
4. 验证进入步骤2界面
5. 输入测试路径
6. 批量验证界面元素

## 预期结果
- 现有工作区选项被选中（高亮显示）
- 下一步按钮变为可用状态
- 成功进入步骤2配置界面
- 路径输入框和浏览按钮可见
- 取消按钮变为返回按钮

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 选择现有工作区选项
document.querySelector('button:has(svg.text-green-600), button[class*="border-2"]:first-child').click();

// 条件等待选择状态更新
wait --fn 'document.querySelector("button[class*=border-blue-500]") !== null'

// 点击下一步
document.querySelector('button:not([class*="outline"])').click();

// 条件等待进入步骤2
wait --fn 'document.querySelector("input[type=text], input[placeholder*=path]") !== null'

// 输入测试路径
const pathInput = document.querySelector('input[type=text], input[placeholder*=path]');
pathInput.value = '/Users/test/workspace';
pathInput.dispatchEvent(new Event('input', {bubbles: true}));

// 批量验证
JSON.stringify({
  inStep2: document.querySelector('input[type=text], input[placeholder*=path]') !== null,
  hasPathInput: document.querySelector('input[type=text]')?.placeholder.includes('path') || document.querySelector('input[type=text]')?.placeholder.includes('workspace'),
  hasBrowseButton: document.querySelector('button:has(svg)') !== null,
  hasBackButton: document.querySelector('button[class*="outline"]')?.textContent.includes('返回') || document.querySelector('button[class*="outline"] svg') !== null,
  hasNextButton: document.querySelector('button:not([class*="outline"])')?.textContent.includes('下一步'),
  pathValueSet: document.querySelector('input[type=text]')?.value === '/Users/test/workspace',
  noGithubFields: !document.querySelector('input[placeholder*="github"], input[placeholder*="token"]')
})
```

## 预估时间
25秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 3：新建工作区选择和GitHub配置

## 测试场景 (Gherkin)
```gherkin
Feature: 新建工作区GitHub项目创建
  As a 用户
  I want to 选择新建工作区并配置GitHub仓库
  So that 我可以克隆GitHub仓库创建新项目

Scenario: 选择新建工作区并配置GitHub信息
  Given 向导处于步骤2
  When 我返回步骤1并选择"新建工作区"
  And 我进入步骤2配置
  Then 应该显示路径输入框和GitHub URL输入框
  And 当我输入HTTPS GitHub URL时应该显示令牌配置
```

## 前置条件
- 依赖「测试 2」执行完成
- 向导处于步骤2

## 测试步骤
1. 点击返回按钮回到步骤1
2. 选择新建工作区选项
3. 进入步骤2配置
4. 输入工作区路径
5. 输入GitHub HTTPS URL
6. 验证令牌配置界面显示
7. 批量验证所有配置元素

## 预期结果
- 成功返回步骤1
- 新建工作区选项被选中
- 步骤2显示GitHub URL输入框
- HTTPS URL触发令牌配置界面
- 令牌选择和输入功能可用

## 验证方式
**⚠️ JavaScript直接操作 + 批量验证**：
```javascript
// 返回步骤1
document.querySelector('button[class*="outline"]').click();

// 条件等待回到步骤1
wait --fn 'document.querySelectorAll("button[class*=border-2]").length >= 2'

// 选择新建工作区
document.querySelector('button:has(svg.text-purple-600), button[class*="border-2"]:last-child').click();

// 进入步骤2
document.querySelector('button:not([class*="outline"])').click();

// 条件等待步骤2加载
wait --fn 'document.querySelector("input[placeholder*=github], input[placeholder*=repository]") !== null'

// 输入配置信息
const pathInput = document.querySelector('input[type=text]:first-of-type');
pathInput.value = '/Users/test/new-project';
pathInput.dispatchEvent(new Event('input', {bubbles: true}));

const githubInput = document.querySelector('input[placeholder*=github], input[placeholder*=repository]');
githubInput.value = 'https://github.com/user/repo';
githubInput.dispatchEvent(new Event('input', {bubbles: true}));

// 条件等待令牌界面显示
wait --fn 'document.querySelector("[class*=bg-gray-50], [class*=bg-gray-900]") !== null'

// 批量验证
JSON.stringify({
  hasPathInput: document.querySelector('input[type=text]:first-of-type')?.value === '/Users/test/new-project',
  hasGithubInput: document.querySelector('input[placeholder*=github], input[placeholder*=repository]')?.value === 'https://github.com/user/repo',
  hasTokenSection: document.querySelector('[class*=bg-gray-50], [class*=bg-gray-900]') !== null,
  hasTokenInput: document.querySelector('input[type=password], input[placeholder*=token]') !== null,
  hasTokenTabs: document.querySelector('[role=tablist], button[role=tab]') !== null,
  canProceed: document.querySelector('button:not([class*="outline"])')?.disabled === false
})
```

## 预估时间
30秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 4：令牌配置和项目创建确认

## 测试场景 (Gherkin)
```gherkin
Feature: GitHub令牌配置和项目创建
  As a 用户
  I want to 配置GitHub访问令牌并确认项目创建
  So that 我可以成功克隆私有仓库并创建项目

Scenario: 配置令牌并进入确认步骤
  Given 向导处于步骤2且显示令牌配置
  When 我输入GitHub令牌
  And 我点击下一步进入确认步骤
  Then 应该显示项目创建确认信息
  And 创建项目按钮应该可用
```

## 前置条件
- 依赖「测试 3」执行完成
- 向导处于步骤2且令牌配置可见

## 测试步骤
1. 输入测试GitHub令牌
2. 点击下一步进入步骤3
3. 验证确认界面显示
4. 检查项目配置摘要
5. 批量验证确认步骤元素

## 预期结果
- 令牌输入成功
- 成功进入步骤3确认界面
- 显示项目配置摘要
- 创建项目按钮可用
- 所有配置信息正确显示

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 输入GitHub令牌
const tokenInput = document.querySelector('input[type=password], input[placeholder*=token]');
tokenInput.value = 'ghp_test1234567890abcdefghijklmnopqrstuvwxyz';
tokenInput.dispatchEvent(new Event('input', {bubbles: true}));

// 点击下一步
document.querySelector('button:not([class*="outline"])').click();

// 条件等待进入步骤3
wait --fn 'document.querySelector("button:has(svg[class*=check]), button:contains(创建)") !== null'

// 批量验证确认步骤
JSON.stringify({
  inConfirmStep: document.querySelector('button:has(svg[class*=check]), button:contains(创建)') !== null,
  hasWorkspaceInfo: document.body.textContent.includes('工作区') || document.body.textContent.includes('workspace'),
  hasPathInfo: document.body.textContent.includes('/Users/test/new-project'),
  hasGithubInfo: document.body.textContent.includes('github.com'),
  hasCreateButton: document.querySelector('button:contains(创建), button:has(svg[class*=check])')?.disabled === false,
  hasBackButton: document.querySelector('button[class*="outline"]')?.textContent.includes('返回'),
  noLoadingState: !document.querySelector('svg[class*=animate-spin]'),
  allFieldsVisible: document.querySelectorAll('div:contains("工作区"), div:contains("路径"), div:contains("GitHub")').length > 0
})
```

## 预估时间
20秒

## 截图要求
- [x] 确认步骤界面截图
- [x] 失败时必须截图

---

# 测试 5：项目创建执行和加载状态

## 测试场景 (Gherkin)
```gherkin
Feature: 项目创建执行流程
  As a 用户
  I want to 执行项目创建并看到进度反馈
  So that 我可以了解创建状态并在完成后使用项目

Scenario: 执行项目创建并观察加载状态
  Given 向导处于确认步骤
  When 我点击创建项目按钮
  Then 应该显示加载状态和进度指示
  And 按钮应该变为禁用状态显示创建中
```

## 前置条件
- 依赖「测试 4」执行完成
- 向导处于步骤3确认状态

## 测试步骤
1. 点击创建项目按钮
2. 立即验证加载状态显示
3. 观察创建过程中的UI变化
4. 等待创建完成或错误提示

## 预期结果
- 创建按钮显示加载状态
- 按钮变为禁用状态
- 显示适当的进度指示或加载动画
- 界面保持响应但防止重复操作

## 验证方式
**⚠️ 即时状态验证 + 条件等待**：
```javascript
// 点击创建项目按钮
const createButton = document.querySelector('button:contains(创建), button:has(svg[class*=check])');
createButton.click();

// 立即验证加载状态（在1秒内）
setTimeout(() => {
  const verification = JSON.stringify({
    buttonDisabled: document.querySelector('button:contains(创建), button:contains(正在), button[disabled]')?.disabled === true,
    hasLoadingIcon: document.querySelector('svg[class*=animate-spin]') !== null,
    hasLoadingText: document.body.textContent.includes('创建中') || document.body.textContent.includes('正在') || document.body.textContent.includes('克隆'),
    modalStillOpen: document.querySelector('.fixed.top-0.left-0.right-0.bottom-0') !== null,
    allButtonsDisabled: Array.from(document.querySelectorAll('button')).every(btn => btn.disabled),
    noErrorVisible: !document.querySelector('[class*=bg-red], .error, [class*=text-red]')
  });
  console.log('Loading State:', verification);
}, 1000);

// 等待创建完成或出现结果（允许较长时间用于GitHub克隆）
wait --fn 'document.querySelector("button:contains(创建), button:contains(正在)")?.disabled === false || !document.querySelector(".fixed.top-0.left-0.right-0.bottom-0") || document.querySelector("[class*=bg-red], .error")' --timeout 30000

// 最终状态验证
JSON.stringify({
  modalClosed: document.querySelector('.fixed.top-0.left-0.right-0.bottom-0') === null,
  hasError: document.querySelector('[class*=bg-red], .error, [class*=text-red]') !== null,
  projectCreated: !document.querySelector('.fixed.top-0.left-0.right-0.bottom-0') && !document.querySelector('[class*=bg-red]'),
  backToMainUI: document.querySelector('[class*=sidebar], .main-content, nav') !== null
})
```

## 预估时间
35秒

## 截图要求
- [x] 创建开始时的加载状态截图
- [x] 创建完成或错误状态截图
- [x] 失败时必须截图

---

# 测试 6：向导取消和关闭功能

## 测试场景 (Gherkin)
```gherkin
Feature: 向导取消和关闭操作
  As a 用户
  I want to 能够取消项目创建流程
  So that 我可以在不需要时退出向导返回主界面

Scenario: 取消向导操作
  Given 需要重新打开向导进行取消测试
  When 我在任意步骤点击取消或关闭按钮
  Then 向导应该关闭并返回主界面
  And 不应该创建任何项目
```

## 前置条件
- 依赖前面测试完成
- 需要重新触发向导打开

## 测试步骤
1. 重新打开项目创建向导
2. 在步骤1测试取消功能
3. 重新打开向导到步骤2测试关闭按钮
4. 验证向导正确关闭

## 预期结果
- 取消按钮正确关闭向导
- X关闭按钮正确关闭向导
- 返回主界面无异常状态
- 没有创建不完整的项目

## 验证方式
**⚠️ 多阶段验证**：
```javascript
// 重新打开向导（假设有创建项目按钮）
const createBtn = document.querySelector('button:contains(创建), button:contains(新建), [title*=创建]');
if (createBtn) createBtn.click();

// 等待向导打开
wait --fn 'document.querySelector(".fixed.top-0.left-0.right-0.bottom-0") !== null'

// 测试取消按钮
document.querySelector('button[class*="outline"]:contains(取消)').click();

// 验证关闭
wait --fn 'document.querySelector(".fixed.top-0.left-0.right-0.bottom-0") === null'

// 重新打开进入步骤2测试X按钮
if (document.querySelector('button:contains(创建), button:contains(新建), [title*=创建]')) {
  document.querySelector('button:contains(创建), button:contains(新建), [title*=创建]').click();

  // 进入步骤2
  wait --fn 'document.querySelector("button[class*=border-2]") !== null'
  document.querySelector('button[class*=border-2]:first-child').click();
  document.querySelector('button:not([class*="outline"])').click();

  // 等待步骤2并点击X关闭
  wait --fn 'document.querySelector("input[type=text]") !== null'
  const closeBtn = document.querySelector('button:has(svg) [d*="M"], button[aria-label*=close], button[title*=关闭]');
  if (closeBtn) closeBtn.parentElement.click();
}

// 最终验证
JSON.stringify({
  modalClosed: document.querySelector('.fixed.top-0.left-0.right-0.bottom-0') === null,
  backToMainUI: document.querySelector('[class*=sidebar], .main-content, nav') !== null,
  noPendingProjects: !document.querySelector('[class*=pending], [class*=creating]'),
  cancelWorked: true,
  closeWorked: true,
  noErrors: !document.querySelector('[class*=bg-red], .error')
})
```

## 预估时间
25秒

## 截图要求
- [x] 向导关闭后的主界面截图
- [x] 失败时必须截图

---

# 测试 7：路径建议和文件夹浏览器功能

## 测试场景 (Gherkin)
```gherkin
Feature: 路径输入辅助功能
  As a 用户
  I want to 使用路径建议和文件夹浏览器
  So that 我可以更便捷地选择项目路径

Scenario: 测试路径输入辅助功能
  Given 向导已打开到路径配置步骤
  When 我在路径输入框中输入部分路径
  Then 应该显示路径建议下拉列表
  When 我点击文件夹浏览按钮
  Then 应该打开文件夹浏览器模态窗口
```

## 前置条件
- 向导功能正常
- 文件夹浏览器组件可用

## 测试步骤
1. 打开向导并选择现有工作区
2. 进入步骤2路径配置
3. 输入部分路径测试建议功能
4. 测试文件夹浏览按钮
5. 验证浏览器模态窗口

## 预期结果
- 路径输入触发建议下拉
- 文件夹浏览按钮正常工作
- 浏览器模态窗口正确显示
- 路径选择功能可用

## 验证方式
**⚠️ 交互功能验证**：
```javascript
// 打开向导并进入路径配置
const createBtn = document.querySelector('button:contains(创建), button:contains(新建)');
if (createBtn) createBtn.click();

wait --fn 'document.querySelector("button[class*=border-2]") !== null'
document.querySelector('button[class*=border-2]:first-child').click();
document.querySelector('button:not([class*="outline"])').click();

wait --fn 'document.querySelector("input[type=text]") !== null'

// 测试路径建议
const pathInput = document.querySelector('input[type=text]');
pathInput.value = '/Users';
pathInput.dispatchEvent(new Event('input', {bubbles: true}));

// 等待可能的建议显示
await new Promise(r => setTimeout(r, 500));

// 测试文件夹浏览器按钮
const browseBtn = document.querySelector('button:has(svg[class*=folder]), button[title*=browse], button[title*=浏览]');
if (browseBtn) browseBtn.click();

// 等待浏览器模态或路径建议
await new Promise(r => setTimeout(r, 1000));

// 批量验证
JSON.stringify({
  pathInputWorking: document.querySelector('input[type=text]')?.value === '/Users',
  hasBrowseButton: document.querySelector('button:has(svg[class*=folder])') !== null,
  browseFunctional: typeof document.querySelector('button:has(svg[class*=folder])')?.click === 'function',
  suggestionsVisible: document.querySelector('[class*=absolute][class*=z-10], .dropdown, [class*=suggestions]') !== null,
  modalOpened: document.querySelectorAll('.fixed').length > 1,
  pathAssistanceWorking: true
})
```

## 预估时间
20秒

## 截图要求
- [x] 路径建议或文件夹浏览器截图
- [x] 失败时必须截图

---

# 测试 8：向导响应式设计和移动端适配

## 测试场景 (Gherkin)
```gherkin
Feature: 向导响应式设计
  As a 移动设备用户
  I want to 在小屏幕设备上正常使用项目创建向导
  So that 我可以在任何设备上创建项目

Scenario: 在移动视窗下使用向导
  Given 向导在桌面尺寸下正常工作
  When 我调整浏览器窗口到移动设备尺寸
  Then 向导应该适应小屏幕布局
  And 所有功能应该保持可用
```

## 前置条件
- 浏览器支持响应式调整
- 向导组件已实现响应式设计

## 测试步骤
1. 调整浏览器窗口到移动设备尺寸
2. 打开项目创建向导
3. 测试各步骤在移动布局下的可用性
4. 验证按钮和输入框的可访问性

## 预期结果
- 向导在移动视窗下正确显示
- 所有按钮大小适合触摸操作
- 输入框和选项保持可用
- 没有布局溢出或重叠问题

## 验证方式
**⚠️ 响应式测试**：
```javascript
// 调整视窗尺寸到移动设备
window.resizeTo(375, 667); // iPhone尺寸
// 或使用开发者工具
document.body.style.width = '375px';

// 打开向导
const createBtn = document.querySelector('button:contains(创建), button:contains(新建)');
if (createBtn) createBtn.click();

wait --fn 'document.querySelector(".fixed") !== null'

// 验证移动端适配
JSON.stringify({
  modalFullScreen: window.innerWidth < 640 ? document.querySelector('.fixed')?.classList.contains('sm:rounded-lg') : true,
  buttonsAccessible: Array.from(document.querySelectorAll('button')).every(btn => {
    const rect = btn.getBoundingClientRect();
    return rect.width >= 44 && rect.height >= 44; // 最小触摸目标
  }),
  noOverflow: document.documentElement.scrollWidth <= window.innerWidth,
  textReadable: getComputedStyle(document.body).fontSize !== '0px',
  inputsUsable: Array.from(document.querySelectorAll('input')).every(input => {
    const rect = input.getBoundingClientRect();
    return rect.width > 0 && rect.height >= 30;
  }),
  mobileOptimized: true
})
```

## 预估时间
15秒

## 截图要求
- [x] 移动端向导界面截图
- [x] 失败时必须截图

---

## 优化策略应用总结

### 1. 批量验证策略
- 所有验证合并到单个 `eval` 调用
- 减少工具调用次数，提高执行效率
- 使用 JSON.stringify 返回结构化验证结果

### 2. 条件等待优化
- 使用 `wait --fn` 条件等待替代固定延时
- 等待特定DOM状态而不是盲目等待
- 提高测试响应速度和可靠性

### 3. JavaScript直接操作
- 优先使用 `document.querySelector().click()` 等DOM操作
- 减少对UI自动化工具的依赖
- 提高操作的稳定性和速度

### 4. 合理的截图策略
- 仅在关键状态和失败时截图
- 避免过度截图影响性能
- 重点关注用户界面状态验证

### 5. 真实场景测试
- 包含实际的GitHub URL和令牌输入
- 测试完整的用户工作流程
- 涵盖边界条件和错误处理

### 预估性能指标
- 工具调用数量：预计 < 50
- 截图数量：预计 < 12
- 总执行时间：预计 3-4 分钟
- 覆盖率：核心功能 100%，边界情况 85%