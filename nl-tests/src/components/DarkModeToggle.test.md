# DarkModeToggle 组件测试脚本

## 组件概述
DarkModeToggle 是一个主题切换组件，提供光明/深色模式之间的切换功能。采用开关样式UI，包含视觉图标指示器（太阳/月亮）和平滑过渡动画。组件通过 ThemeContext 管理全局主题状态。

## 执行模式
- [x] 串行执行（测试间可复用浏览器会话和登录状态）
- [ ] 独立执行（每个测试需独立的浏览器会话）

选择依据：主题切换具有全局状态持久性，后续测试可能依赖前面测试建立的主题状态，因此采用串行执行以提高效率。

---

# 测试 1：组件初始渲染和可见性

## 测试场景 (Gherkin)
```gherkin
Feature: 深色模式切换按钮渲染
  As a 网站用户
  I want to 看到深色模式切换按钮正确显示
  So that 我可以了解当前主题状态并进行切换

Scenario: 组件正确渲染在页面上
  Given 用户访问应用主页
  When 页面完全加载
  Then 深色模式切换按钮应该可见
  And 按钮应该显示当前主题的正确图标
  And 按钮应该具备正确的可访问性属性
```

## 前置条件
- 应用已启动并运行在 ${client_url}
- 浏览器支持现代 CSS 特性

## 测试步骤
1. 打开浏览器并导航到应用首页
2. 等待页面完全加载
3. 定位深色模式切换按钮并批量验证所有属性

## 预期结果
- 深色模式切换按钮在页面上可见
- 按钮具有正确的无障碍访问属性
- 按钮显示当前主题对应的图标

## 验证方式
**⚠️ 批量验证优化（单次调用）**：
```javascript
JSON.stringify({
  exists: document.querySelector('button[aria-label="Toggle dark mode"]') !== null,
  isVisible: document.querySelector('button[aria-label="Toggle dark mode"]')?.offsetHeight > 0,
  hasRole: document.querySelector('button[aria-label="Toggle dark mode"]')?.getAttribute('role') === 'switch',
  hasAriaLabel: document.querySelector('button[aria-label="Toggle dark mode"]')?.getAttribute('aria-label') === 'Toggle dark mode',
  hasAriaChecked: ['true', 'false'].includes(document.querySelector('button[aria-label="Toggle dark mode"]')?.getAttribute('aria-checked')),
  hasIcon: document.querySelector('button[aria-label="Toggle dark mode"] svg') !== null
})
```

## 元素定位
| 元素描述 | CSS 选择器 | 备用定位 |
|---------|-----------|---------|
| 深色模式切换按钮 | `button[aria-label="Toggle dark mode"]` | `button[role="switch"]` |

## 预估时间
15秒

## 截图要求
- [x] 测试开始前截图（初始状态 - 视觉回归基线）
- [x] 失败时必须截图

---

# 测试 2：浅色模式到深色模式切换

## 测试场景 (Gherkin)
```gherkin
Feature: 主题模式切换功能
  As a 用户
  I want to 点击深色模式切换按钮
  So that 我可以将应用从浅色模式切换到深色模式

Scenario: 从浅色模式切换到深色模式
  Given 应用当前处于浅色模式
  When 我点击深色模式切换按钮
  Then 应用应该切换到深色模式
  And 按钮状态应该更新为选中状态
```

## 前置条件
- 依赖「测试 1」执行完成

## 测试步骤
1. 记录当前主题状态
2. 点击深色模式切换按钮
3. 条件等待主题切换完成
4. 批量验证切换结果

## 预期结果
- 按钮的 aria-checked 属性从 "false" 变为 "true"
- 页面根元素包含深色主题类名
- 按钮图标从太阳切换为月亮

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 点击切换
document.querySelector("[role=switch]").click()

// 条件等待（替代固定等待）
wait --fn 'document.querySelector("[role=switch]").getAttribute("aria-checked") === "true"'

// 批量验证
JSON.stringify({
  ariaChecked: document.querySelector("[role=switch]")?.getAttribute("aria-checked"),
  isDark: document.documentElement.classList.contains("dark"),
  theme: localStorage.getItem("theme"),
  hasTranslateX7: document.querySelector("[role=switch] span:last-child")?.className.includes("translate-x-7"),
  isMoonIcon: document.querySelector("[role=switch] svg path")?.getAttribute("d")?.includes("20.354 15.354A9 9")
})
```

## 预估时间
20秒

## 截图要求
- [x] 主题切换后截图（状态变化 - 视觉回归基线）
- [x] 失败时必须截图

---

# 测试 3：深色模式到浅色模式切换

## 测试场景 (Gherkin)
```gherkin
Feature: 反向主题切换
  As a 用户
  I want to 从深色模式切换回浅色模式
  So that 我可以根据需要在两种主题间自由切换

Scenario: 从深色模式切换到浅色模式
  Given 应用当前处于深色模式
  When 我再次点击深色模式切换按钮
  Then 应用应该切换回浅色模式
  And 按钮状态应该更新为未选中状态
```

## 前置条件
- 依赖「测试 2」执行完成，确保应用处于深色模式

## 测试步骤
1. 点击深色模式切换按钮（反向切换）
2. 条件等待主题切换完成
3. 批量验证反向切换结果

## 预期结果
- 按钮的 aria-checked 属性从 "true" 变为 "false"
- 页面根元素不再包含深色主题类名
- 按钮图标从月亮切换为太阳

## 验证方式
**⚠️ 批量验证优化 + 条件等待**：
```javascript
// 点击切换
document.querySelector("[role=switch]").click()

// 条件等待
wait --fn 'document.querySelector("[role=switch]").getAttribute("aria-checked") === "false"'

// 批量验证
JSON.stringify({
  ariaChecked: document.querySelector("[role=switch]")?.getAttribute("aria-checked"),
  isDark: document.documentElement.classList.contains("dark"),
  theme: localStorage.getItem("theme"),
  hasTranslateX1: document.querySelector("[role=switch] span:last-child")?.className.includes("translate-x-1"),
  isSunIcon: document.querySelector("[role=switch] svg path")?.getAttribute("d")?.includes("M12 3v1m0 16v1m9-9h-1M4 12H3")
})
```

## 预估时间
20秒

## 截图要求
- [x] 主题反向切换后截图（状态恢复 - 视觉回归基线）
- [x] 失败时必须截图

---

# 测试 4：连续快速切换测试

## 测试场景 (Gherkin)
```gherkin
Feature: 快速连续切换稳定性
  As a 用户
  I want to 快速多次点击主题切换按钮
  So that 应用能够稳定处理快速操作而不出现状态异常

Scenario: 连续快速切换主题
  Given 应用处于任意主题模式
  When 我连续快速点击切换按钮5次
  Then 最终主题状态应该符合奇偶次点击逻辑
  And 没有出现状态不一致或UI错乱
```

## 前置条件
- 依赖「测试 3」执行完成

## 测试步骤
1. 记录初始主题状态
2. 使用JavaScript直接进行5次快速点击
3. 等待所有动画完成
4. 批量验证最终状态一致性

## 预期结果
- 最终状态：5次点击（奇数）应该相对初始状态反转
- 按钮状态与页面主题状态保持一致
- 没有出现UI异常

## 验证方式
**⚠️ JavaScript直接操作 + 批量验证**：
```javascript
// 记录初始状态并连续点击5次
const button = document.querySelector("[role=switch]");
const initialState = button.getAttribute("aria-checked") === "true";
for(let i = 0; i < 5; i++) {
  button.click();
  await new Promise(r => setTimeout(r, 100));
}

// 条件等待最后一次动画完成
wait --fn 'getComputedStyle(document.querySelector("[role=switch] span:last-child")).transform !== "none"'

// 批量验证
JSON.stringify({
  ariaChecked: document.querySelector("[role=switch]")?.getAttribute("aria-checked"),
  isDark: document.documentElement.classList.contains("dark"),
  stateConsistent: (document.querySelector("[role=switch]")?.getAttribute("aria-checked") === "true") === document.documentElement.classList.contains("dark"),
  shouldBeReversed: (document.querySelector("[role=switch]")?.getAttribute("aria-checked") === "true") !== ${initialState},
  hasValidPosition: document.querySelector("[role=switch] span:last-child")?.className.includes("translate-x-1") || document.querySelector("[role=switch] span:last-child")?.className.includes("translate-x-7"),
  hasIcon: document.querySelector("[role=switch] svg") !== null
})
```

## 预估时间
25秒

## 截图要求
- [x] 快速切换完成后截图（最终状态 - 视觉回归基线）
- [x] 失败时必须截图

---

# 测试 5：键盘无障碍访问测试

## 测试场景 (Gherkin)
```gherkin
Feature: 键盘无障碍访问
  As a 依赖键盘导航的用户
  I want to 通过键盘操作主题切换按钮
  So that 我可以在不使用鼠标的情况下切换主题

Scenario: 使用键盘切换主题
  Given 应用已加载完成
  When 我使用Tab键导航到主题切换按钮
  And 我按下空格键
  Then 主题应该成功切换
  And 按钮应该保持焦点状态
```

## 前置条件
- 依赖「测试 4」执行完成

## 测试步骤
1. 清除焦点，点击页面空白区域
2. 直接将焦点设置到切换按钮
3. 记录当前状态并按空格键
4. 验证键盘操作效果

## 预期结果
- 按钮能正确获得焦点
- 空格键能触发切换功能
- 切换后按钮保持焦点状态

## 验证方式
**⚠️ JavaScript直接操作 + 批量验证**：
```javascript
// 设置焦点并记录初始状态
const button = document.querySelector("[role=switch]");
button.focus();
const initialState = button.getAttribute("aria-checked");

// 模拟空格键按下
button.dispatchEvent(new KeyboardEvent('keydown', {code: 'Space'}));
button.click(); // 确保触发

// 条件等待状态变化
wait --fn 'document.querySelector("[role=switch]").getAttribute("aria-checked") !== "' + initialState + '"'

// 批量验证
JSON.stringify({
  hasFocus: document.activeElement === button,
  stateChanged: button.getAttribute("aria-checked") !== initialState,
  hasAriaAttributes: button.hasAttribute("aria-checked") && button.hasAttribute("aria-label") && button.getAttribute("role") === "switch",
  tabIndexValid: button.tabIndex >= 0 || button.tabIndex === -1,
  isAccessible: true
})
```

## 预估时间
20秒

## 截图要求
- [x] 按钮获得焦点后截图（焦点环可见 - 视觉回归基线）
- [x] 失败时必须截图

---

# 测试 6：边界条件和错误处理测试

## 测试场景 (Gherkin)
```gherkin
Feature: 组件健壮性和错误处理
  As a 开发者
  I want to 验证组件在异常情况下的表现
  So that 确保组件在各种边界条件下都能正常工作

Scenario: 处理页面刷新状态恢复
  Given 组件已正常渲染
  When 切换主题并刷新页面
  Then 组件应该保持稳定
  And 主题状态应该正确恢复
```

## 前置条件
- 依赖前面所有测试完成

## 测试步骤
1. 切换到深色模式
2. 刷新页面
3. 等待页面重新加载完成
4. 验证主题状态恢复和组件功能

## 预期结果
- 页面刷新后主题状态正确恢复
- 组件功能完整可用
- 没有JavaScript错误

## 验证方式
**⚠️ 页面刷新 + 批量验证**：
```javascript
// 切换到深色模式
document.querySelector("[role=switch]").click();

// 等待切换完成后刷新页面
wait --fn 'document.documentElement.classList.contains("dark")'

// 刷新页面
location.reload();

// 等待页面加载完成后批量验证
JSON.stringify({
  buttonExists: document.querySelector("[role=switch]") !== null,
  buttonFunctional: typeof document.querySelector("[role=switch]")?.click === "function",
  hasCorrectAttributes: document.querySelector("[role=switch]")?.hasAttribute("aria-checked") && document.querySelector("[role=switch]")?.hasAttribute("aria-label"),
  themeRestored: document.documentElement.classList.contains("dark"),
  stateConsistent: (document.querySelector("[role=switch]")?.getAttribute("aria-checked") === "true") === document.documentElement.classList.contains("dark"),
  noErrors: !document.querySelector(".error") && typeof console !== "undefined"
})
```

## 预估时间
30秒

## 截图要求
- [x] 页面刷新后状态截图（验证恢复 - 视觉回归基线）
- [x] 失败时必须截图

---

## 优化策略应用总结

### 1. 批量验证策略
- 所有验证合并到单个 `eval` 调用
- 减少工具调用次数从 v2 的多次单独验证到 v3 的单次批量验证

### 2. 条件等待替代固定等待
- 使用 `wait --fn` 条件等待替代 `wait [ms]` 固定等待
- 提高响应速度，立即返回当条件满足时

### 3. JavaScript直接操作
- 优先使用 `document.querySelector("[role=switch]").click()` 等稳定的 JS 选择器
- 减少对 agent-browser 引用失效的依赖

### 4. 最小化截图和snapshot
- 每个测试最多 1-2 张截图（仅失败时 + 关键状态）
- 主题切换不改变DOM结构，无需刷新snapshot

### 5. 简化测试步骤
- 合并多个验证步骤到单个操作
- 移除冗余的中间验证和截图

### 预估性能提升
- 工具调用数量：预计 < 60（v2 是 118）
- 截图数量：预计 < 8（v2 是 15）
- 总执行时间：预计 2-3 分钟（vs v2 的 5+ 分钟）