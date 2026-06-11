---
kind: spec
status: accepted
owner: dingfei
created: 2026-04-02
updated: 2026-04-02
archived_from: docs/virtualize-messages.md
---

# 消息列表虚拟化渲染设计文档

## 1. 现状分析

### 1.1 当前 MESSAGES_PER_PAGE workaround

`useMessageLoader.ts` 中 `MESSAGES_PER_PAGE = 10000`，实质上跳过了分页，一次性加载全部消息。这是因为分页模式（每页 100 条）下 Outline 联动存在严重的 ID 映射和导航问题（详见 1.3）。

而 `ChatInterface.tsx` 和 `PaginationIndicators.tsx` 中 `MESSAGES_PER_PAGE = 100`，导致常量不一致：

- `useMessageLoader.ts`: **10000** — 控制 API 请求的 page size
- `ChatInterface.tsx`: **100** — 控制 `visibleMessages` 的 slice 逻辑和分页 UI 判断
- `PaginationIndicators.tsx`: **100** — 控制分页完成后的信息显示

### 1.2 渲染方式

所有消息直接通过 `visibleMessages.map()` 渲染为真实 DOM 节点（`ChatInterface.tsx:1380`）。`visibleMessages` 可能包含全部 chatMessages（当 `hasMoreMessages` 或 `usedPagination` 为 true 时），或取最后 `visibleMessageCount`（默认 100）条。

消息列表容器是一个带 `overflow-y-auto` 的 div（`ChatInterface.tsx:1338-1341`），通过 `scrollContainerRef` 引用。所有滚动行为（自动滚底、位置保持、导航）都在 `useChatScroll` 中通过手动操作 `scrollTop` 实现。

### 1.3 Outline 联动问题

当前 Outline 联动的数据流：

```mermaid
graph LR
    A["后端 /outline API"] -->|"全量 entries"| B["rawEntriesRef"]
    B -->|"remapEntryIds()"| C["entries state"]
    D["convertedMessages"] -->|"timestamp+role 匹配"| C
    C -->|"点击 entry.id"| E["scrollToMessage()"]
    E -->|"querySelector #msg-ID"| F["DOM 查找"]
    F -->|"找到"| G["scrollIntoView + highlight"]
    F -->|"找不到"| H["循环 loadOlderMessages\n最多 50 次"]
```

**问题一：ID 映射失败**

- `remapEntryIds()` 通过 `timestamp|role` 组合做 key，将后端 outline entry 的 ID 映射到 convertedMessages 的 ID
- 当 `MESSAGES_PER_PAGE < total` 时，`convertedMessages` 只包含已加载的部分，早期消息无法匹配
- 未匹配的 entry 保留后端 ID，而 DOM 中不存在对应的 `msg-{id}` 元素

**问题二：串行加载体验差**

- `scrollToMessage()` 找不到 DOM 元素时，进入循环加载旧页（最多 50 次），每次 `await loadOlderMessages()` + 50ms 等待
- 用户体验：点击 outline 后长时间无响应，直到目标消息加载完成

**问题三：可见消息检测不完整**

- `handleScroll` 中使用 `querySelectorAll('[id^="msg-"]')` 遍历所有 DOM 中的消息元素计算可见区域
- 分页模式下 DOM 中只有部分消息，导致 Outline 高亮不准确

---

## 2. 方案设计

### 2.1 核心变更：引入 react-virtuoso

使用 `react-virtuoso` 的 `Virtuoso` 组件替代当前的 `visibleMessages.map()` 渲染：

```tsx
import { Virtuoso, VirtuosoHandle } from 'react-virtuoso';

const virtuosoRef = useRef<VirtuosoHandle>(null);

<Virtuoso
  ref={virtuosoRef}
  data={visibleMessages}
  itemContent={(index, message) => {
    const prevMessage = index > 0 ? visibleMessages[index - 1] : null;
    if (message.isCompactBoundary) {
      return <CompactBoundaryDivider ... />;
    }
    return <MessageComponent message={message} index={index} prevMessage={prevMessage} ... />;
  }}
  followOutput="smooth"            // 自动跟踪新消息
  atBottomStateChange={setAtBottom} // 追踪是否在底部
  atTopStateChange={setAtTop}       // 追踪是否在顶部
  rangeChanged={handleRangeChanged} // 可见范围变化回调
  overscan={600}                    // 预渲染区域（px）
  increaseViewportBy={{ top: 200, bottom: 200 }}
  defaultItemSize={120}             // 初始估算高度
  alignToBottom                     // 初始对齐到底部（聊天UI模式）
/>
```

**关键 props 设计：**

| Prop                  | 用途             | 替代的现有逻辑                        |
| --------------------- | ---------------- | ------------------------------------- |
| `data`                | 消息数组         | `visibleMessages.map()`               |
| `itemContent`         | 渲染单条消息     | `MessageComponent` 渲染               |
| `followOutput`        | 新消息时自动滚底 | `useChatScroll` 中的 auto-scroll 逻辑 |
| `atBottomStateChange` | 底部状态变化     | `isNearBottom()` 检测                 |
| `atTopStateChange`    | 顶部状态变化     | `isNearTop()` + `setIsAtTop`          |
| `rangeChanged`        | 可见索引范围     | `querySelectorAll('[id^="msg-"]')`    |
| `scrollToIndex`       | 编程式跳转       | `scrollToMessage()` 的 DOM 查找       |
| `alignToBottom`       | 聊天模式底部对齐 | `scrollToBottom()` 初始滚动           |

**动态高度消息处理：**

- `react-virtuoso` 原生支持动态高度，会测量每个 item 的实际高度并缓存
- 消息中的代码块展开/收起、图片加载等高度变化会自动处理
- 设置 `defaultItemSize={120}` 作为初始估算值，减少首次渲染的跳动

**流式消息（streaming）处理：**

- 当前会话活跃时，最后一条 assistant 消息的 content 持续增长，高度不断变化
- `followOutput` 在内容增长时需正常跟踪——virtuoso 会检测到最后一个 item 的高度变化并自动 re-measure
- `itemContent` 回调在 `data` 数组引用变化时触发 re-render；streaming 时 `chatMessages` 数组会频繁更新（每次 token 到达），确保最后一个 item 的 content 变化能传递到 `data` prop
- 需要验证：高频 re-render（streaming 期间可能每秒数十次）下 virtuoso 的性能表现，必要时对非最后一条消息的 `itemContent` 用 `React.memo` 优化

### 2.2 数据层变更

**保持全量加载策略不变**：

性能基准表明全量加载到内存是可行的（3595 条消息仅 ~250ms 服务端 + ~21ms 解析），瓶颈在 DOM 渲染。虚拟化解决的正是 DOM 渲染瓶颈。

```
sessionMessages (全量 raw)
  → filterActiveBranch()
  → convertSessionMessages()
  → visibleMessages (全量 ConvertedMessage[])
  → Virtuoso (只渲染可见区域)
```

**具体变更：**

1. `useMessageLoader.ts`: `MESSAGES_PER_PAGE` 保持 10000 不变，确保一次加载全量
2. `ChatInterface.tsx`: 移除 `visibleMessages` 中的 `slice(-visibleMessageCount)` 逻辑，`chatMessages` 到 `visibleMessages` 的管线改为直通（`visibleMessages = chatMessages`），不再有任何截断
3. 移除 `visibleMessageCount` state 和 `loadEarlierMessages` 相关逻辑
4. 分页加载（`loadOlderMessages`）可保留作为极端场景的降级方案，但在正常流程中不再需要

### 2.3 Outline 联动重构

#### 2.3.1 点击跳转：改用 index-based

**当前方案（DOM ID 依赖）：**

```
outline entry → entry.id → scrollToMessage(id) → querySelector(#msg-id) → scrollIntoView
```

**新方案（index-based）：**

```
outline entry → entry.messageIndex → virtuosoRef.scrollToIndex({ index, align: 'start', behavior: 'smooth' })
```

**实现细节：**

`remapEntryIds()` 改为 `enrichOutlineEntries()`，不仅映射 ID，还记录 `convertedMessages` 数组中的 index：

```typescript
interface EnrichedOutlineEntry extends OutlineEntryDto {
  messageIndex?: number; // 在 convertedMessages 中的索引
}

function enrichOutlineEntries(
  backendEntries: OutlineEntryDto[],
  convertedMessages: ConvertedMessage[]
): EnrichedOutlineEntry[] {
  // ... 现有 timestamp+role 匹配逻辑 ...
  // 额外记录匹配到的 convertedMessages index
  return backendEntries.map((entry) => {
    const matchedIndex = findMatchIndex(entry, convertedMessages);
    return {
      ...entry,
      id: matchedDomId,
      messageIndex: matchedIndex,
    };
  });
}
```

`onNavigate` 回调改为：

```typescript
onNavigate={(entry) => {
  if (entry.messageIndex !== undefined) {
    virtuosoRef.current?.scrollToIndex({
      index: entry.messageIndex,
      align: 'start',
      behavior: 'smooth',
    });
    // highlight 逻辑保留，通过 state 驱动而非直接 DOM 操作
    setHighlightedMessageIndex(entry.messageIndex);
    setTimeout(() => setHighlightedMessageIndex(null), 2000);
  }
}}
```

**优势：**

- 不依赖 DOM 元素是否已渲染
- 不需要循环加载旧页
- 全量加载后 index 始终有效
- 响应即时，无延迟

#### 2.3.2 滚动高亮：改用 rangeChanged

**当前方案（DOM 查询）：**

```typescript
// useChatScroll.ts:346-358
const msgs = container.querySelectorAll('[id^="msg-"]');
for (const el of msgs) {
  // 计算 viewport 交叉
  visibleIds.add(el.id.replace('msg-', ''));
}
onVisibleMessageIdsChange(visibleIds);
```

**新方案（rangeChanged 回调）：**

```typescript
const handleRangeChanged = useCallback(
  ({ startIndex, endIndex }: ListRange) => {
    // 直接从 visibleMessages 数组按 index 范围提取可见消息 ID
    const visibleIds = new Set<string>();
    for (let i = startIndex; i <= endIndex; i++) {
      const msg = visibleMessages[i];
      if (msg?.id) visibleIds.add(msg.id);
    }
    setVisibleMessageIds(visibleIds);
  },
  [visibleMessages]
);
```

**优势：**

- 零 DOM 查询开销
- 精确反映虚拟化的可见范围
- 随 scroll 实时更新

#### 2.3.3 ID 映射简化

全量加载后 `remapEntryIds` / `enrichOutlineEntries` 始终有完整的 `convertedMessages` 可匹配，之前的"未加载消息无法匹配"问题自然消除。

长期来看，可以完全改用 index-based 联动，消除 ID 映射。但为保持兼容性（highlight CSS 等），本次仍保留 `msg-{id}` 的 DOM ID 赋值，只是不再用于导航查找。

### 2.4 滚动行为迁移

`useChatScroll.ts` 中的行为需要迁移到 virtuoso API。以下是逐项对照：

| 现有行为             | 现有实现                                                      | 虚拟化方案                                                                    |
| -------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| **自动滚底**         | `scrollToBottom()` + `autoScrollToBottom` 状态 + scroll event | `followOutput="smooth"` prop，由 virtuoso 自动处理                            |
| **用户上滚检测**     | `isNearBottom()` + `setIsUserScrolledUp`                      | `atBottomStateChange` 回调                                                    |
| **顶部检测**         | `isNearTop()` + `setIsAtTop`                                  | `atTopStateChange` 回调                                                       |
| **加载旧消息**       | `loadOlderMessages()` 在 scrollTop < 100 时触发               | 全量加载后不再需要；如保留可用 `startReached` prop                            |
| **滚动位置恢复**     | `pendingScrollRestoreRef` + `useLayoutEffect`                 | virtuoso 内置，prepend data 时自动保持位置                                    |
| **初始滚到底**       | `initialScrollDoneForSessionRef` + setTimeout                 | `alignToBottom` + `initialTopMostItemIndex={messages.length - 1}`             |
| **Cmd+K/J 导航**     | `navigateUserMessages()` 查找 `data-role="user"` DOM 元素     | 在 `visibleMessages` 数组中按 type 过滤 user 消息的 index，用 `scrollToIndex` |
| **消息可见度追踪**   | `querySelectorAll('[id^="msg-"]')` + 交叉计算                 | `rangeChanged` 回调                                                           |
| **Outline 导航标记** | `isNavigatingRef` 防止 auto-scroll 冲突                       | 可能仍需保留：跳转到非底部位置时需临时禁止 `followOutput`                     |

**`isNavigatingRef` 保留策略：**

virtuoso 的 `followOutput` 可以接受函数，根据条件返回是否跟随：

```typescript
followOutput={(isAtBottom) => {
  if (isNavigatingRef.current) return false;
  return isAtBottom ? 'smooth' : false;
}}
```

这样在 outline 跳转期间，不会被新消息的自动滚底打断。

**`useChatScroll` 重构方向：**

大幅简化此 hook。核心逻辑迁移到 virtuoso props 后，hook 主要保留：

- `virtuosoRef` 创建和管理
- `isNavigatingRef` 标记
- `navigateUserMessages` 改用 index-based 实现
- `scrollToMessage` 改用 `virtuosoRef.scrollToIndex`
- 少量 state 管理（`isUserScrolledUp`、`isAtTop`）

可以从约 580 行减少到约 150 行。

**重构安全策略：**
Phase 2 做大幅重构时，先将旧逻辑注释（`/* VIRTUOSO_MIGRATION: ... */`）而非直接删除，确保验证通过后再在 Phase 4 统一清理。这样出问题时可以快速恢复。

### 2.5 性能数据

| 指标                   | 3595 条消息   | 10000 条（推算） |
| ---------------------- | ------------- | ---------------- |
| 服务端处理             | ~250ms        | ~700ms           |
| JSON 大小              | ~6.4MB        | ~18MB            |
| 解析时间               | ~21ms         | ~60ms            |
| **DOM 节点（当前）**   | **3595 个**   | **10000 个**     |
| **DOM 节点（虚拟化）** | **~20-30 个** | **~20-30 个**    |

虚拟化后，无论消息总数多少，DOM 中始终只有可见区域的 ~20-30 个消息元素（取决于 viewport 高度和 overscan 配置），内存占用和渲染性能保持恒定。

---

## 3. 涉及的文件和改动范围

### 3.1 新增依赖

**`package.json`**

- 添加 `react-virtuoso` 依赖

### 3.2 核心文件改动

#### `src/features/chat/components/ChatInterface.tsx`

**改动范围：大**

- 添加 `VirtuosoHandle` ref
- 将 `visibleMessages.map()` 渲染替换为 `<Virtuoso>` 组件
- 移除 `visibleMessageCount` state、`loadEarlierMessages` 方法
- 简化 `visibleMessages` memo：移除 `slice(-visibleMessageCount)` 分支
- `onNavigate` 回调改为调用 `virtuosoRef.scrollToIndex`
- 传递 `highlightedMessageIndex` state 给 `MessageComponent`
- 移除 scroll container div 的 `ref={scrollContainerRef}` 和 `onWheel/onTouchMove` 事件（由 virtuoso 接管）
- 添加 `followOutput`、`atBottomStateChange`、`atTopStateChange`、`rangeChanged` 等 props
- 调整滚动 FAB 按钮容器的定位（从 scroll container 内的 absolute 改为 virtuoso 外部的定位）

#### `src/features/chat/hooks/useChatScroll.ts`

**改动范围：大幅重构**

- 移除 `scrollContainerRef`（由 virtuoso 管理滚动容器）
- 移除 `scrollToBottom()`、`scrollToTop()`、`isNearBottom()`、`isNearTop()` — 由 virtuoso API 替代
- 移除 `handleScroll` 中的 DOM querySelectorAll 可见度检测 — 由 `rangeChanged` 替代
- 移除 `loadOlderMessages` 的滚动触发逻辑 — 全量加载后不需要
- 移除 `pendingScrollRestoreRef` 和 `useLayoutEffect` 位置恢复 — virtuoso 内置
- 移除 auto-scroll 相关的多个 `useEffect` — `followOutput` 替代
- 保留并重构 `navigateUserMessages`：改用 index-based + `virtuosoRef.scrollToIndex`
- 保留并重构 `scrollToMessage`：改用 `virtuosoRef.scrollToIndex` + highlight state
- 保留 `isNavigatingRef`
- 新增 `virtuosoRef` 的创建和返回

考虑将此 hook 重命名为 `useVirtuosoChat` 或直接内联到 ChatInterface 中，视重构后的复杂度而定。

#### `src/features/chat/hooks/useSessionOutline.ts`

**改动范围：中**

- `remapEntryIds()` 扩展为 `enrichOutlineEntries()`，增加 `messageIndex` 字段
- 返回的 `entries` 类型从 `OutlineEntryDto[]` 变为 `EnrichedOutlineEntry[]`
- `onNavigate` 的签名从 `(id: string) => void` 变为 `(entry: EnrichedOutlineEntry) => void`（或保持 ID + 额外提供 index 查找方法）

#### `src/features/chat/hooks/useMessageLoader.ts`

**改动范围：小**

- `MESSAGES_PER_PAGE` 保持 10000 不变（已经是全量加载）
- 无需改动，保持现状

#### `src/features/chat/hooks/useSessionMessages.ts`

**改动范围：无**

- 数据转换管线不变：`sessionMessages → filterActiveBranch → convertSessionMessages → convertedMessages`

#### `src/features/chat/components/SessionOutlinePanel.tsx`

**改动范围：小-中**

- `onNavigate` prop 类型适配（接收 entry 对象或 index 而非纯 ID）
- outline entry 按钮的 onClick 调用方式调整
- `activeMessageIds` / `activeEntryIds` 的计算逻辑可能微调（改用 index 范围匹配）

#### `src/features/chat/components/PaginationIndicators.tsx`

**改动范围：简化**

- 移除 `visibleMessageCount` 相关的 legacy 分支
- 保留加载中指示器和分页信息显示（用于 `hasMore` 场景，虽然正常情况不触发）

#### `src/features/chat/components/MessageComponent.tsx`

**改动范围：小**

- 添加 `isHighlighted` prop 支持（替代直接 DOM `classList.add('outline-highlight')`）
- 保留 `id={msg-${message.id}}` DOM ID（用于可访问性和其他功能）

### 3.3 可能受影响的文件

- `src/features/chat/hooks/useExternalMessageUpdates.ts` — 如果依赖 `scrollContainerRef`，需要调整
- `src/features/chat/hooks/useSessionLoader.ts` — 其中的 `MESSAGES_PER_PAGE = 100` 常量，检查是否需要统一
- 消息相关的 CSS/样式 — `outline-highlight` 类的添加方式从 DOM 操作改为 className prop

---

## 4. 实施步骤

### Phase 1：基础虚拟化（可独立验证）

1. **安装 react-virtuoso**

   ```bash
   npm install react-virtuoso
   ```

2. **ChatInterface 替换渲染方式**
   - 引入 `Virtuoso` 和 `VirtuosoHandle`
   - 创建 `virtuosoRef`
   - 将 `visibleMessages.map()` 替换为 `<Virtuoso>` 组件
   - 配置 `itemContent` 回调，渲染 `CompactBoundaryDivider` 和 `MessageComponent`
   - 设置 `followOutput`、`alignToBottom`、`defaultItemSize`
   - 滚动容器 div 的 className 调整（移除 `overflow-y-auto`，由 virtuoso 管理）

3. **验证点**：
   - 消息正常渲染，只有可见区域的 DOM 节点
   - 新消息到达时自动滚底
   - 长会话（1000+ 消息）渲染流畅

### Phase 2：滚动行为迁移

4. **添加 virtuoso 回调**
   - `atBottomStateChange` → 替代 `isUserScrolledUp` 检测
   - `atTopStateChange` → 替代 `isAtTop` 检测
   - `rangeChanged` → 替代 `querySelectorAll` 可见消息检测

5. **简化 useChatScroll**
   - 移除 `scrollContainerRef`、`scrollToBottom`、`scrollToTop`、`handleScroll` 中的大部分逻辑
   - 保留 `isNavigatingRef`，接入 `followOutput` 条件函数

6. **迁移 Cmd+K/J 导航**
   - 从 DOM 查询 `data-role="user"` 改为数组 index 过滤 + `scrollToIndex`

7. **验证点**：
   - 用户上滚后停止自动滚底，下滚后恢复
   - 顶部/底部状态正确
   - Cmd+K/J 导航正常
   - Scroll FAB 按钮正常工作

### Phase 3：Outline 联动重构

8. **扩展 outline entry 数据**
   - `remapEntryIds` → `enrichOutlineEntries`，增加 `messageIndex`

9. **重构 outline 导航**
   - `scrollToMessage` 改用 `virtuosoRef.scrollToIndex`
   - 添加 highlight state 管理

10. **重构 outline 高亮**
    - 使用 `rangeChanged` 回调提供的可见 index 范围直接映射到 outline entries
    - 移除 `onVisibleMessageIdsChange` 中的 DOM 查询逻辑

11. **验证点**：
    - 点击 outline entry 即时跳转到对应消息
    - 滚动时 outline 高亮正确跟踪
    - 长会话中 outline 导航无延迟

### Phase 4：清理和优化

12. **移除废弃代码**
    - `visibleMessageCount` state 和相关逻辑
    - `loadEarlierMessages` 方法
    - PaginationIndicators 中的 legacy 分支
    - `pendingScrollRestoreRef` 和位置恢复 `useLayoutEffect`
    - 旧 `scrollToMessage` 中的循环加载逻辑

13. **性能调优**
    - 调整 `overscan` 值，平衡渲染性能和滚动流畅度
    - 确保 `itemContent` 回调中没有不必要的重渲染
    - `MessageComponent` 加 `React.memo` 优化（如尚未添加）

14. **验证点**：
    - `npm run check` 通过
    - 无 console warning/error
    - 长会话的滚动帧率在 60fps

---

## 5. 风险和回退策略

### 5.1 风险评估

| 风险                                  | 严重度 | 概率 | 缓解措施                                                                                                               |
| ------------------------------------- | ------ | ---- | ---------------------------------------------------------------------------------------------------------------------- |
| 消息高度计算不准确导致跳动            | 中     | 中   | 设置合理的 `defaultItemSize`；利用 `overscan` 预渲染缓冲                                                               |
| 流式消息（streaming）高度持续变化     | 中     | 高   | virtuoso 自动处理高度变化；确认 `followOutput` 在内容增长时仍正常跟踪；高频 re-render 时对非末尾消息用 React.memo 优化 |
| 展开/收起工具结果导致布局偏移         | 低     | 中   | virtuoso 会自动 re-measure；如有问题可手动调用 `virtuosoRef.current?.autoscrollToBottom()`                             |
| 滚动 FAB 按钮定位异常                 | 低     | 中   | 将 FAB 从 scroll container 内移到 virtuoso 外层的相对定位容器中                                                        |
| Cmd+K/J 导航在虚拟化下行为变化        | 低     | 低   | 用 index-based 实现替代 DOM 查询，逻辑更简单可靠                                                                       |
| Cursor/Codex/OpenCode provider 兼容性 | 低     | 低   | 虚拟化对数据源无感知，只要 `visibleMessages` 数组格式不变即兼容                                                        |

### 5.2 回退策略

虚拟化是一个渲染层改动，不涉及数据层和 API 变更。如果 react-virtuoso 出现无法解决的问题，可以快速回退：

1. 将 `<Virtuoso>` 替换回 `visibleMessages.map()` 渲染
2. 恢复 `useChatScroll` 的原始实现
3. 恢复 scroll container div 的 ref 和事件绑定

所有改动都在前端代码中，不影响后端、数据库或 API。

### 5.3 不在本次范围内

- 后端分页 API 改动（保持现状）
- 消息数据格式变更（ConvertedMessage 结构不变）
- 新增后端 endpoint
- Tree mode outline 的虚拟化（后续迭代）
