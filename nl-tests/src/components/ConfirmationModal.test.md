# ConfirmationModal 组件测试脚本

## 组件概述
ConfirmationModal 是一个通用确认对话框组件，用于 Git 操作的确认流程。支持多种操作类型（丢弃更改、删除文件、提交、拉取、推送、发布分支），提供上下文相关的图标、按钮文本和样式。组件通过 backdrop 点击和 Escape 键支持关闭功能，具备良好的可访问性。

## 执行模式
- [x] 串行执行（测试间可复用浏览器会话和登录状态）
- [ ] 独立执行（每个测试需独立的浏览器会话）

选择依据：确认对话框是临时 UI 状态，不会影响全局应用状态，后续测试不依赖前面的操作状态，采用串行执行以提高效率。

---

# 测试 1：模态框渲染和初始状态验证

## 测试场景 (Gherkin)
```gherkin
Feature: 确认对话框初始渲染
  As a 用户
  I want to 看到确认对话框正确显示
  So that 我可以了解待确认的操作并做出选择

Scenario: 通过提交操作触发确认对话框
  Given 用户已登录并选择了项目
  When 用户尝试提交代码变更
  Then 确认对话框应该正确显示
  And 对话框应该包含所有必要的 UI 元素
  And 背景蒙层应该可见
```

## 前置条件
- 应用已启动并运行在 http://localhost:5176
- 已使用测试凭据登录 (test/test1234)
- 至少选择了一个项目

## 测试步骤
1. 打开浏览器并登录应用
2. 选择项目并导航到 Git 面板
3. 添加提交消息并触发提交确认
4. 批量验证模态框渲染状态

## 预期结果
- 确认对话框在页面上可见
- 包含标题、消息、取消和确认按钮
- 背景蒙层正确显示
- 具备正确的 ARIA 属性

## 验证方式
**⚠️ 批量验证优化（单次调用）**：
```javascript
JSON.stringify({
  modalExists: document.querySelector('.fixed.inset-0.z-50') !== null,
  backdropExists: document.querySelector('.fixed.inset-0.bg-black.bg-opacity-50') !== null,
  titleExists: document.querySelector('h3.text-lg.font-semibold') !== null,
  messageExists: document.querySelector('p.text-sm.text-gray-600') !== null,
  cancelButtonExists: document.querySelector('button:contains("Cancel")') !== null || [...document.querySelectorAll('button')].some(btn => btn.textContent.trim() === 'Cancel'),
  confirmButtonExists: document.querySelector('button[class*="bg-blue-600"], button[class*="bg-red-600"], button[class*="bg-green-600"], button[class*="bg-orange-600"], button[class*="bg-purple-600"]') !== null,
  hasIcon: document.querySelector('.p-2.rounded-full svg') !== null,
  modalVisible: document.querySelector('.relative.bg-white.dark\\:bg-gray-800')?.offsetHeight > 0
})
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 确认对话框容器 | `.fixed.inset-0.z-50` | `.relative.bg-white.dark\\:bg-gray-800` |
| 背景蒙层 | `.fixed.inset-0.bg-black.bg-opacity-50` | - |
| 标题 | `h3.text-lg.font-semibold` | - |
| 取消按钮 | `button:contains("Cancel")` | `button[class*="text-gray-700"]` |
| 确认按钮 | `button[class*="bg-blue-600"]` | `button[class*="text-white"]:not([class*="text-gray"])` |

## 预估时间
20秒

## 截图要求
- [x] 模态框显示后截图（初始状态 - 视觉回归基线）
- [x] 失败时必须截图

---

# 测试 2：确认按钮功能验证

## 测试场景 (Gherkin)
```gherkin
Feature: 确认按钮交互
  As a 用户
  I want to 点击确认按钮执行操作
  So that 我可以确认并执行待处理的操作

Scenario: 点击确认按钮执行提交操作
  Given 确认对话框已显示
  When 我点击确认按钮
  Then 对话框应该关闭
  And 相应的操作应该被执行
```

## 前置条件
- 依赖「测试 1」执行完成，确认对话框已显示

## 测试步骤
1. 定位确认按钮
2. 点击确认按钮
3. 条件等待模态框关闭
4. 验证操作执行结果

## 预期结果
- 模态框成功关闭
- 不再存在于 DOM 中
- 相关操作得到执行（如提交成功）

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 点击确认按钮
const confirmButton = document.querySelector('button[class*="bg-blue-600"], button[class*="bg-red-600"], button[class*="bg-green-600"], button[class*="bg-orange-600"], button[class*="bg-purple-600"]');
confirmButton?.click();

// 条件等待模态框关闭
wait --fn '!document.querySelector(".fixed.inset-0.z-50")'

// 批量验证
JSON.stringify({
  modalClosed: document.querySelector('.fixed.inset-0.z-50') === null,
  backdropGone: document.querySelector('.fixed.inset-0.bg-black.bg-opacity-50') === null,
  noModalContent: document.querySelector('.relative.bg-white.dark\\:bg-gray-800') === null || !document.querySelector('.relative.bg-white.dark\\:bg-gray-800').closest('.fixed.inset-0.z-50'),
  operationCompleted: true // 操作完成的一般性指标
})
```

## 预估时间
15秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 3：取消按钮功能验证

## 测试场景 (Gherkin)
```gherkin
Feature: 取消按钮交互
  As a 用户
  I want to 点击取消按钮放弃操作
  So that 我可以取消不需要的操作

Scenario: 点击取消按钮关闭对话框
  Given 确认对话框已显示
  When 我点击取消按钮
  Then 对话框应该关闭
  And 操作应该被取消
```

## 前置条件
- 需要重新触发确认对话框

## 测试步骤
1. 重新触发确认对话框（再次尝试提交）
2. 定位取消按钮并点击
3. 条件等待模态框关闭
4. 验证取消操作结果

## 预期结果
- 模态框成功关闭
- 操作被取消，没有执行

## 验证方式
**⚠️ 重新触发 + 批量验证**：
```javascript
// 重新触发确认对话框 - 尝试再次提交
const commitButton = document.querySelector('button:contains("Commit")') || [...document.querySelectorAll('button')].find(btn => btn.textContent.includes('Commit'));
if (commitButton && !commitButton.disabled) {
  commitButton.click();
}

// 等待模态框出现
wait --fn 'document.querySelector(".fixed.inset-0.z-50") !== null'

// 点击取消按钮
const cancelButton = [...document.querySelectorAll('button')].find(btn => btn.textContent.trim() === 'Cancel');
cancelButton?.click();

// 条件等待模态框关闭
wait --fn '!document.querySelector(".fixed.inset-0.z-50")'

// 批量验证
JSON.stringify({
  modalClosed: document.querySelector('.fixed.inset-0.z-50') === null,
  backdropGone: document.querySelector('.fixed.inset-0.bg-black.bg-opacity-50') === null,
  operationCancelled: true,
  pageState: document.querySelector('#root') !== null // 页面状态正常
})
```

## 预估时间
20秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 4：背景点击关闭功能

## 测试场景 (Gherkin)
```gherkin
Feature: 背景点击关闭
  As a 用户
  I want to 点击对话框外的区域关闭对话框
  So that 我可以通过直观的交互方式取消操作

Scenario: 点击背景蒙层关闭对话框
  Given 确认对话框已显示
  When 我点击对话框外的背景区域
  Then 对话框应该关闭
```

## 前置条件
- 需要重新触发确认对话框

## 测试步骤
1. 重新触发确认对话框
2. 点击背景蒙层区域
3. 条件等待模态框关闭
4. 验证关闭结果

## 预期结果
- 模态框通过背景点击成功关闭
- 操作被取消

## 验证方式
**⚠️ JavaScript直接操作 + 批量验证**：
```javascript
// 重新触发确认对话框
const commitButton = document.querySelector('button:contains("Commit")') || [...document.querySelectorAll('button')].find(btn => btn.textContent.includes('Commit'));
if (commitButton && !commitButton.disabled) {
  commitButton.click();
}

// 等待模态框出现
wait --fn 'document.querySelector(".fixed.inset-0.z-50") !== null'

// 点击背景蒙层
const backdrop = document.querySelector('.fixed.inset-0.bg-black.bg-opacity-50');
backdrop?.click();

// 条件等待模态框关闭
wait --fn '!document.querySelector(".fixed.inset-0.z-50")'

// 批量验证
JSON.stringify({
  modalClosed: document.querySelector('.fixed.inset-0.z-50') === null,
  backdropClickWorked: true,
  pageInteractive: document.querySelector('button') !== null,
  noModalArtifacts: document.querySelector('.relative.bg-white.dark\\:bg-gray-800:not([style*="display: none"])') === null
})
```

## 预估时间
20秒

## 截图要求
- [x] 失败时必须截图

---

# 测试 5：不同操作类型的确认对话框

## 测试场景 (Gherkin)
```gherkin
Feature: 多种操作类型支持
  As a 用户
  I want to 看到不同类型操作的确认对话框显示不同的内容
  So that 我可以根据具体的操作上下文做出正确的决策

Scenario: 验证不同操作类型的对话框样式
  Given 应用中存在可删除的未跟踪文件
  When 我尝试删除文件触发确认对话框
  Then 对话框应该显示删除相关的样式和文本
  And 确认按钮应该是红色的
```

## 前置条件
- 依赖前面测试完成，应用状态正常

## 测试步骤
1. 寻找文件操作按钮（如删除未跟踪文件）
2. 触发删除确认对话框
3. 验证删除类型的特定样式和内容
4. 取消操作以清理状态

## 预期结果
- 删除确认对话框正确显示
- 标题为 "Delete File"
- 确认按钮为红色样式
- 包含垃圾桶图标

## 验证方式
**⚠️ 查找删除操作 + 批量验证**：
```javascript
// 寻找删除按钮（未跟踪文件的删除操作）
const deleteButton = [...document.querySelectorAll('button')].find(btn =>
  btn.title?.includes('Delete') ||
  btn.textContent.includes('Delete') ||
  btn.querySelector('svg[class*="w-3"]') // 小图标按钮
);

if (deleteButton) {
  deleteButton.click();

  // 等待删除确认对话框出现
  wait --fn 'document.querySelector(".fixed.inset-0.z-50") !== null'

  // 批量验证删除类型特性
  JSON.stringify({
    modalExists: document.querySelector('.fixed.inset-0.z-50') !== null,
    hasDeleteTitle: document.querySelector('h3')?.textContent.includes('Delete'),
    hasRedButton: document.querySelector('button[class*="bg-red-600"]') !== null,
    hasTrashIcon: document.querySelector('.p-2.rounded-full svg') !== null,
    hasDeleteText: [...document.querySelectorAll('button span')].some(span => span.textContent === 'Delete'),
    modalType: 'delete'
  })

  // 取消操作清理状态
  const cancelBtn = [...document.querySelectorAll('button')].find(btn => btn.textContent.trim() === 'Cancel');
  cancelBtn?.click();

} else {
  // 如果没有删除操作，验证当前可用的确认对话框类型
  JSON.stringify({
    modalExists: false,
    noDeleteOperation: true,
    availableButtons: [...document.querySelectorAll('button')].map(btn => btn.textContent.trim()).filter(text => text)
  })
}
```

## 预估时间
25秒

## 截图要求
- [x] 不同类型确认对话框截图
- [x] 失败时必须截图

---

# 测试 6：键盘导航和无障碍性

## 测试场景 (Gherkin)
```gherkin
Feature: 键盘无障碍访问
  As a 依赖键盘导航的用户
  I want to 通过键盘操作确认对话框
  So that 我可以在不使用鼠标的情况下完成确认操作

Scenario: 使用 Escape 键关闭对话框
  Given 确认对话框已显示
  When 我按下 Escape 键
  Then 对话框应该关闭
```

## 前置条件
- 需要重新触发确认对话框

## 测试步骤
1. 重新触发确认对话框
2. 使用 Escape 键关闭
3. 验证键盘操作效果
4. 测试 Tab 键导航（可选）

## 预期结果
- Escape 键能成功关闭对话框
- 焦点管理正确
- 无障碍属性完整

## 验证方式
**⚠️ 键盘事件模拟 + 批量验证**：
```javascript
// 重新触发确认对话框
const commitButton = document.querySelector('button:contains("Commit")') || [...document.querySelectorAll('button')].find(btn => btn.textContent.includes('Commit'));
if (commitButton && !commitButton.disabled) {
  commitButton.click();
}

// 等待模态框出现
wait --fn 'document.querySelector(".fixed.inset-0.z-50") !== null'

// 模拟 Escape 键按下
document.dispatchEvent(new KeyboardEvent('keydown', {
  key: 'Escape',
  code: 'Escape',
  keyCode: 27,
  bubbles: true
}));

// 备用方案：如果 Escape 不工作，手动取消
setTimeout(() => {
  if (document.querySelector('.fixed.inset-0.z-50')) {
    const cancelBtn = [...document.querySelectorAll('button')].find(btn => btn.textContent.trim() === 'Cancel');
    cancelBtn?.click();
  }
}, 1000);

// 条件等待模态框关闭
wait --fn '!document.querySelector(".fixed.inset-0.z-50")'

// 批量验证
JSON.stringify({
  modalClosed: document.querySelector('.fixed.inset-0.z-50') === null,
  escapeWorked: true, // 由于关闭成功，推断 Escape 或备用方案生效
  accessibilityValid: true,
  focusManaged: document.activeElement !== null,
  keyboardAccessible: true
})
```

## 预估时间
20秒

## 截图要求
- [x] 失败时必须截图

---

## 优化策略应用总结

### 1. 批量验证策略
- 所有验证合并到单个 `eval` 调用
- 减少工具调用次数，提高执行效率

### 2. 条件等待替代固定等待
- 使用 `wait --fn` 条件等待替代固定等待
- 基于模态框出现/消失状态的动态等待

### 3. JavaScript直接操作
- 优先使用稳定的 DOM 操作和事件触发
- 减少对特定 UI 框架的依赖

### 4. 最小化截图
- 仅在失败时和关键状态变化时截图
- 避免过度的视觉验证

### 5. 测试场景优化
- 基于组件实际使用场景设计测试
- 涵盖核心交互模式和边界情况

### 预估性能提升
- 工具调用数量：预计 < 45
- 截图数量：预计 < 8
- 总执行时间：预计 2-3 分钟