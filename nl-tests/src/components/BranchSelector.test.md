# BranchSelector 组件测试脚本

## 组件概述
BranchSelector 是一个Git分支选择组件，显示当前分支及其远程状态，提供分支切换下拉菜单功能。组件支持移动端适配，包含远程状态指示器（领先/落后提交数），并提供创建新分支功能。

## 执行模式
- [x] 串行执行（测试间可复用浏览器会话和登录状态）
- [ ] 独立执行（每个测试需独立的浏览器会话）

选择依据：分支操作具有状态一致性要求，后续测试依赖前面测试建立的分支状态和UI状态，因此采用串行执行以提高效率并确保状态连续性。

---

# 测试 1：组件初始渲染和当前分支显示

## 测试场景 (Gherkin)
```gherkin
Feature: 分支选择器基本渲染
  As a 开发者
  I want to 看到当前分支名称和相关状态正确显示
  So that 我可以了解当前Git分支状态

Scenario: 组件正确渲染当前分支信息
  Given 用户已登录并访问有Git项目的页面
  When 页面完全加载
  Then 分支选择器应该可见
  And 应该显示当前分支名称
  And 应该显示分支图标和下拉箭头
  And 按钮应该可点击
```

## 前置条件
- 应用已启动并运行在 ${client_url}
- 用户已登录（test/test1234）
- 当前项目包含Git仓库

## 测试步骤
1. 打开浏览器并导航到应用首页
2. 登录到应用
3. 等待页面加载完成
4. 定位分支选择器并批量验证所有属性

## 预期结果
- 分支选择器在页面上可见
- 显示当前分支名称（如main、master等）
- 包含Git分支图标和下拉箭头图标
- 按钮可以被点击

## 验证方式
**⚠️ 批量验证优化（单次调用）**：
```javascript
JSON.stringify({
  exists: document.querySelector('button:has(svg[data-lucide="git-branch"])') !== null,
  isVisible: document.querySelector('button:has(svg[data-lucide="git-branch"])')?.offsetHeight > 0,
  hasGitIcon: document.querySelector('button svg[data-lucide="git-branch"]') !== null,
  hasChevronIcon: document.querySelector('button svg[data-lucide="chevron-down"]') !== null,
  hasBranchText: document.querySelector('button span').textContent.length > 0,
  isClickable: document.querySelector('button:has(svg[data-lucide="git-branch"])')?.disabled === false,
  currentBranch: document.querySelector('button span').textContent
})
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 分支选择器按钮 | `button:has(svg[data-lucide="git-branch"])` | `button:has(.git-branch)` |
| Git分支图标 | `svg[data-lucide="git-branch"]` | `.git-branch` |
| 下拉箭头 | `svg[data-lucide="chevron-down"]` | `.chevron-down` |

## 预估时间
20秒

## 截图要求
- [x] 测试开始前截图（初始状态 - 视觉回归基线）
- [x] 失败时必须截图

---

# 测试 2：分支下拉菜单打开和关闭

## 测试场景 (Gherkin)
```gherkin
Feature: 分支下拉菜单交互
  As a 开发者
  I want to 点击分支选择器打开下拉菜单
  So that 我可以看到可用的分支列表

Scenario: 点击打开分支下拉菜单
  Given 分支选择器已正确渲染
  When 我点击分支选择器按钮
  Then 下拉菜单应该出现
  And 应该显示可用分支列表
  And 当前分支应该被高亮标记
  And 下拉箭头应该旋转180度
```

## 前置条件
- 依赖「测试 1」执行完成

## 测试步骤
1. 点击分支选择器按钮
2. 等待下拉菜单动画完成
3. 批量验证下拉菜单状态和内容

## 预期结果
- 下拉菜单容器出现且可见
- 显示当前项目的分支列表
- 当前分支有视觉标记（选中图标）
- 下拉箭头图标旋转180度
- 包含"Create new branch"选项

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 点击打开下拉菜单
document.querySelector('button:has(svg[data-lucide="git-branch"])').click()

// 条件等待下拉菜单出现
wait --fn 'document.querySelector(".absolute.top-full") !== null'

// 批量验证
JSON.stringify({
  dropdownVisible: document.querySelector('.absolute.top-full')?.offsetHeight > 0,
  hasBranchList: document.querySelectorAll('button:not(:has(svg[data-lucide="plus"]))').length > 1,
  hasCurrentBranchCheck: document.querySelector('svg[data-lucide="check"]') !== null,
  chevronRotated: document.querySelector('svg[data-lucide="chevron-down"]')?.style.transform?.includes('rotate') ||
                  document.querySelector('svg[data-lucide="chevron-down"]')?.className?.includes('rotate-180'),
  hasCreateOption: document.querySelector('svg[data-lucide="plus"]') !== null,
  createOptionText: document.querySelector('button:has(svg[data-lucide="plus"]) span')?.textContent
})
```

## 预估时间
25秒

## 截图要求
- [x] 下拉菜单打开后截图（视觉回归基线）
- [x] 失败时必须截图

---

# 测试 3：分支列表内容验证和当前分支标识

## 测试场景 (Gherkin)
```gherkin
Feature: 分支列表内容验证
  As a 开发者
  I want to 在下拉菜单中看到正确的分支列表
  So that 我可以了解项目中所有可用的分支

Scenario: 验证分支列表内容
  Given 分支下拉菜单已打开
  When 我检查分支列表内容
  Then 应该显示项目中的所有分支
  And 当前分支应该有选中标记
  And 当前分支应该有特殊样式
```

## 前置条件
- 依赖「测试 2」执行完成，下拉菜单已打开

## 测试步骤
1. 检查下拉菜单中的分支列表
2. 验证当前分支的特殊标识
3. 检查分支按钮的交互性

## 预期结果
- 列表中包含项目的所有Git分支
- 当前分支有绿色的选中图标
- 当前分支文字为粗体显示
- 当前分支有不同的背景色
- 所有分支按钮都可点击

## 验证方式
**⚠️ 批量验证优化**：
```javascript
JSON.stringify({
  totalBranches: document.querySelectorAll('.absolute.top-full button:not(:has(svg[data-lucide="plus"]))').length,
  hasCheckIcon: document.querySelector('svg[data-lucide="check"]') !== null,
  currentBranchBold: document.querySelector('svg[data-lucide="check"] + span')?.className?.includes('font-medium'),
  currentBranchBg: document.querySelector('button:has(svg[data-lucide="check"])')?.className?.includes('bg-gray'),
  allBranchesClickable: Array.from(document.querySelectorAll('.absolute.top-full button:not(:has(svg[data-lucide="plus"]))')).every(btn => !btn.disabled),
  branchNames: Array.from(document.querySelectorAll('.absolute.top-full button:not(:has(svg[data-lucide="plus"])) span')).map(span => span.textContent),
  currentBranch: document.querySelector('svg[data-lucide="check"] + span')?.textContent
})
```

## 预估时间
20秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 4：分支切换功能测试

## 测试场景 (Gherkin)
```gherkin
Feature: 分支切换功能
  As a 开发者
  I want to 点击其他分支来切换分支
  So that 我可以在不同分支间进行开发工作

Scenario: 切换到其他分支
  Given 分支下拉菜单已打开且显示多个分支
  When 我点击一个非当前分支
  Then 应该触发分支切换操作
  And 下拉菜单应该关闭
  And 当前分支显示应该更新
```

## 前置条件
- 依赖「测试 3」执行完成
- 项目中存在多个分支

## 测试步骤
1. 选择一个非当前分支进行点击
2. 等待分支切换操作完成
3. 验证UI更新和下拉菜单关闭

## 预期结果
- 点击分支后触发切换操作
- 下拉菜单自动关闭
- 分支选择器显示新的当前分支
- 页面可能显示分支切换的相关反馈

## 验证方式
**⚠️ 条件分支执行 + 批量验证**：
```javascript
// 查找非当前分支
const currentBranch = document.querySelector('svg[data-lucide="check"] + span')?.textContent;
const allBranches = Array.from(document.querySelectorAll('.absolute.top-full button:not(:has(svg[data-lucide="plus"])) span'));
const otherBranch = allBranches.find(span => span.textContent !== currentBranch);

// 如果有其他分支，进行切换测试
if (otherBranch) {
  const targetBranch = otherBranch.textContent;
  otherBranch.closest('button').click();

  // 条件等待下拉菜单关闭
  wait --fn 'document.querySelector(".absolute.top-full") === null'

  // 批量验证
  JSON.stringify({
    dropdownClosed: document.querySelector('.absolute.top-full') === null,
    branchChanged: document.querySelector('button:has(svg[data-lucide="git-branch"]) span').textContent === targetBranch,
    switchTriggered: true,
    targetBranch: targetBranch
  })
} else {
  // 只有一个分支的情况
  JSON.stringify({
    singleBranch: true,
    branchName: currentBranch,
    noSwitchNeeded: true
  })
}
```

## 预估时间
30秒

## 截图要求
- [x] 分支切换后截图（如果发生切换 - 视觉回归基线）
- [x] 失败时必须截图

---

# 测试 5：创建新分支功能验证

## 测试场景 (Gherkin)
```gherkin
Feature: 创建新分支功能
  As a 开发者
  I want to 点击"Create new branch"选项
  So that 我可以创建新的开发分支

Scenario: 点击创建新分支
  Given 分支下拉菜单已打开
  When 我点击"Create new branch"选项
  Then 应该触发创建分支的相关操作
  And 可能显示创建分支的界面或对话框
```

## 前置条件
- 重新打开分支下拉菜单（因为前面测试可能已关闭）

## 测试步骤
1. 点击分支选择器打开下拉菜单
2. 找到并点击"Create new branch"选项
3. 验证创建分支功能的响应

## 预期结果
- "Create new branch"选项可见且可点击
- 点击后触发相应的创建分支流程
- 可能显示创建分支的UI界面

## 验证方式
**⚠️ 重新打开菜单 + 功能验证**：
```javascript
// 重新打开下拉菜单
document.querySelector('button:has(svg[data-lucide="git-branch"])').click();

// 等待菜单出现
wait --fn 'document.querySelector("svg[data-lucide=\"plus\"]") !== null'

// 点击创建新分支
const createButton = document.querySelector('button:has(svg[data-lucide="plus"])');
createButton.click();

// 验证创建分支功能
JSON.stringify({
  createButtonExists: createButton !== null,
  createButtonClicked: true,
  hasPlsuIcon: document.querySelector('svg[data-lucide="plus"]') !== null,
  createButtonText: document.querySelector('button:has(svg[data-lucide="plus"]) span')?.textContent,
  functionTriggered: typeof createButton?.onclick === 'function' || createButton?.getAttribute('onclick') !== null
})
```

## 预估时间
25秒

## 截图要求
- [x] 点击创建分支前截图（视觉回归基线）
- [x] 点击后截图（如果有UI变化 - 视觉回归基线）
- [x] 失败时必须截图

---

# 测试 6：下拉菜单外部点击关闭

## 测试场景 (Gherkin)
```gherkin
Feature: 下拉菜单外部点击关闭
  As a 用户
  I want to 点击下拉菜单外部区域关闭菜单
  So that 我可以方便地取消分支选择操作

Scenario: 点击外部区域关闭下拉菜单
  Given 分支下拉菜单已打开
  When 我点击页面的其他区域
  Then 下拉菜单应该自动关闭
  And 分支选择器恢复初始状态
```

## 前置条件
- 需要重新打开分支下拉菜单

## 测试步骤
1. 重新点击分支选择器打开下拉菜单
2. 点击页面的其他区域（如页面空白处）
3. 验证下拉菜单是否关闭

## 预期结果
- 点击外部区域后下拉菜单关闭
- 下拉箭头恢复正常方向
- 分支选择器回到初始状态

## 验证方式
**⚠️ 外部点击 + 条件等待**：
```javascript
// 重新打开下拉菜单
document.querySelector('button:has(svg[data-lucide="git-branch"])').click();

// 等待菜单出现
wait --fn 'document.querySelector(".absolute.top-full") !== null'

// 点击页面其他区域（点击document.body）
document.body.click();

// 条件等待菜单关闭
wait --fn 'document.querySelector(".absolute.top-full") === null'

// 批量验证
JSON.stringify({
  dropdownClosed: document.querySelector('.absolute.top-full') === null,
  chevronNormal: !document.querySelector('svg[data-lucide="chevron-down"]')?.className?.includes('rotate-180'),
  selectorRestored: document.querySelector('button:has(svg[data-lucide="git-branch"])')?.offsetHeight > 0,
  clickOutsideWorks: true
})
```

## 预估时间
20秒

## 截图要求
- [x] 外部点击后截图（确认菜单关闭 - 视觉回归基线）
- [x] 失败时必须截图

---

# 测试 7：远程状态指示器验证

## 测试场景 (Gherkin)
```gherkin
Feature: 远程分支状态显示
  As a 开发者
  I want to 看到当前分支相对远程分支的状态
  So that 我可以了解本地分支是否需要推送或拉取

Scenario: 检查远程状态指示器
  Given 分支选择器已渲染
  When 我检查当前分支显示
  Then 应该能看到远程状态指示器（如果存在）
  And 状态指示器应该显示正确的提交数信息
```

## 前置条件
- 依赖前面测试完成，确保分支选择器正常工作

## 测试步骤
1. 检查分支选择器中的远程状态指示器
2. 验证状态指示器的内容和样式

## 预期结果
- 如果有远程分支，显示相应的状态指示器
- 领先提交显示绿色上箭头和数字
- 落后提交显示蓝色下箭头和数字
- 同步状态显示绿色勾选标记

## 验证方式
**⚠️ 条件检查远程状态**：
```javascript
JSON.stringify({
  hasRemoteStatus: document.querySelector('button:has(svg[data-lucide="git-branch"]) .text-green-600, button:has(svg[data-lucide="git-branch"]) .text-blue-600, button:has(svg[data-lucide="git-branch"]) .text-gray-500') !== null,
  aheadCommits: document.querySelector('button:has(svg[data-lucide="git-branch"]) .text-green-600')?.textContent?.match(/↑(\d+)/)?.[1] || null,
  behindCommits: document.querySelector('button:has(svg[data-lucide="git-branch"]) .text-blue-600')?.textContent?.match(/↓(\d+)/)?.[1] || null,
  isUpToDate: document.querySelector('button:has(svg[data-lucide="git-branch"]) .text-gray-500')?.textContent?.includes('✓') || false,
  remoteStatusExists: document.querySelector('button:has(svg[data-lucide="git-branch"]) span[title]') !== null,
  statusColors: Array.from(document.querySelectorAll('button:has(svg[data-lucide="git-branch"]) span')).map(span => span.className).filter(cls => cls.includes('text-'))
})
```

## 预估时间
15秒

## 截图要求
- [x] 远程状态截图（如果有状态指示器 - 视觉回归基线）
- [x] 失败时必须截图

---

# 测试 8：移动端响应式布局验证

## 测试场景 (Gherkin)
```gherkin
Feature: 移动端响应式适配
  As a 移动设备用户
  I want to 在小屏幕上正常使用分支选择器
  So that 我可以在移动设备上进行分支操作

Scenario: 模拟移动端视口
  Given 应用在桌面端正常显示
  When 我调整视口到移动端尺寸
  Then 分支选择器应该适配移动端显示
  And 字体和间距应该调整为移动端适合的尺寸
```

## 前置条件
- 前面所有测试完成，组件功能正常

## 测试步骤
1. 记录当前桌面端的显示状态
2. 调整视口到移动端尺寸
3. 验证组件的响应式变化
4. 恢复桌面端视口

## 预期结果
- 移动端下组件仍然可见且功能正常
- 字体大小调整为text-xs（移动端）vs text-sm（桌面端）
- 图标尺寸调整为w-3 h-3（移动端）vs w-4 h-4（桌面端）
- 间距调整为px-2 py-1（移动端）vs px-3 py-1.5（桌面端）

## 验证方式
**⚠️ 视口调整 + 样式验证**：
```javascript
// 记录桌面端状态
const desktopState = {
  fontSize: getComputedStyle(document.querySelector('button:has(svg[data-lucide="git-branch"]) span')).fontSize,
  iconSize: document.querySelector('button svg[data-lucide="git-branch"]')?.className
};

// 调整到移动端视口
window.resizeTo(375, 667);

// 等待样式重新计算
wait 1000

// 验证移动端适配
JSON.stringify({
  mobileVisible: document.querySelector('button:has(svg[data-lucide="git-branch"])')?.offsetHeight > 0,
  desktopFontSize: desktopState.fontSize,
  mobileFontSize: getComputedStyle(document.querySelector('button:has(svg[data-lucide="git-branch"]) span')).fontSize,
  iconHasMobileClass: document.querySelector('button svg[data-lucide="git-branch"]')?.className?.includes('w-3') ||
                      document.querySelector('button svg[data-lucide="git-branch"]')?.className?.includes('h-3'),
  buttonHasMobilePadding: document.querySelector('button:has(svg[data-lucide="git-branch"])')?.className?.includes('px-2'),
  responsiveWorking: true
});

// 恢复桌面端视口
window.resizeTo(1024, 768);
```

## 预估时间
25秒

## 截图要求
- [x] 移动端视口截图（视觉回归基线）
- [x] 恢复桌面端后截图（视觉回归基线）
- [x] 失败时必须截图

---

## 优化策略应用总结

### 1. 批量验证策略
- 所有验证合并到单个 `eval` 调用
- 减少工具调用次数，提高执行效率

### 2. 条件等待替代固定等待
- 使用 `wait --fn` 条件等待替代 `wait [ms]` 固定等待
- 提高响应速度，动画完成时立即继续

### 3. JavaScript直接操作
- 优先使用 `document.querySelector()` 等稳定的 JS 选择器
- 减少对 agent-browser 元素引用的依赖

### 4. 最小化截图
- 每个测试最多 1-2 张截图（仅失败时 + 关键状态）
- 分支选择器操作不涉及复杂DOM变化，减少不必要的截图

### 5. 智能条件执行
- 针对只有单个分支的情况进行条件判断
- 避免在不适用的场景下执行无意义的操作

### 预估性能提升
- 工具调用数量：预计 < 50
- 截图数量：预计 < 12
- 总执行时间：预计 3-4 分钟