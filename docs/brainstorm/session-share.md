---
kind: brainstorm
status: decided
owner: dingfei
created: 2026-09-10
updated: 2026-09-10
supersedes: []
superseded_by: []
relates_to:
  - docs/specs/session-share.md
---

# Session Share — Brainstorm Agenda

> **Status**: 决策完成 (10/10 已决, Q1-Q10)
> **Worktree**: `feature/session-share` (forked from `feature/conductor-trunk`)
> **Date opened**: 2026-09-10
> **Feature**: 会话分享 — F5 演示视图的免登公开链接
> **Related spec**: `docs/specs/session-share.md`

## 缘起 (1 段话)

CCUI 目前所有 `/api/*` 走 `authenticateToken` 强制登录 (server/middleware/auth.ts L48-95), 没有"分享给未登录组员看"的通道. 但 F5 演示视图 (`src/features/presentation/*`) 已经是天生的"可读友好投影" — 隐藏系统噪声, 只留对话正文. 组内 review / demo / 交接 场景反复出现 "让 XX 看下这段对话", 目前只能截图或截会话 export. **会话分享**在 CCUI 内引入"单条 session 的免登公开链接", 复用演示视图作为公开呈现, 用生命周期可控的 token 换掉登录墙, 让分享者无需授权组员账户即可让组员完整读取一整段对话.

**最终交付物**: `session_shares` 表 + 4 个 API (public GET messages + 主人 POST/DELETE/GET) + `authenticateShareToken` 中间件 + 公开路由 `/present/:token` + `PublicPresentationPage` 组件 + ChatInterface FAB "分享" 按钮 + `ShareDialog` (开启 / 复制 / 撤销 / 剩余天数).

**不在范围**:

- 匿名评论 / fork / 接手 (Q3 已决 read-only)
- 快照分享 (Q2 已决 live-follow)
- 访问审计 (谁访问了链接) — 显式后置增强 (spec §11)
- 自定义 TTL / 密码保护 (Q6 已决 固定 7 天)
- 多 token per session (Q7 已决 UNIQUE 单 token)

## 决策矩阵 (10 主问)

| #   | 题                                                              | 主题     | 状态   | 决定                                                                                                                    |
| --- | --------------------------------------------------------------- | -------- | ------ | ----------------------------------------------------------------------------------------------------------------------- |
| Q1  | 生命周期模型: 纯 URL 即凭证 / 可撤销 / 可过期 / 撤销+过期       | 生命周期 | [已决] | **可撤销 + 可过期**. URL 泄露必须能硬失效, 且默认要有兜底过期.                                                          |
| Q2  | 内容模式: snapshot (冻结) / live-follow (跟随本体)              | 内容     | [已决] | **live-follow**. 分享指向 session 本体, 访问者刷新看到新消息.                                                           |
| Q3  | 访问者权限: 只读 / 评论 / fork / 接手对话                       | 权限     | [已决] | **纯只读**. 不能发消息 / fork / 评论. 避免烧主人 SDK 额度, 避免账户不清.                                                |
| Q4  | 视图: readonly ChatInterface / 复用 PresentationOverlay         | 视图     | [已决] | **复用 PresentationOverlay**. Overlay 天然只读 + 已过滤噪声, ChatInterface 剪只读分支代价过高.                          |
| Q5  | 过滤档默认值 + 访问者能否切换                                   | 视图     | [已决] | **默认 smart, 允许访问者切 all/smart/conversation**. 完整复用 PresentationToolbar.                                      |
| Q6  | TTL: 固定 7d / 主人自选 / 永不过期                              | 生命周期 | [已决] | **固定 7 天**. UI 简化, 长期分享逼主人重开一次表明"还想让人看".                                                         |
| Q7  | Token 模型: 单 token per session (UNIQUE) / 多 token / 无 token | 数据模型 | [已决] | **单 token per session_id, UNIQUE 约束**. 生命周期由 expires_at + revoked_at 表达; 多 token 无场景需求.                 |
| Q8  | 状态机: 有哪些状态 + 转移规则                                   | 状态机   | [已决] | **4 态**: Never → Active (开启, expires=now+7d) → Active (续期同 token) / Expired (惰性) / Revoked (硬失效). 转移见 §3. |
| Q9  | 过期实现: 定时 cron / 惰性判断                                  | 过期实现 | [已决] | **惰性判断**. 每次请求 `WHERE expires_at>now AND revoked_at IS NULL`; 违反返 410. 无 cron, 减 1 个后台组件.             |
| Q10 | UX 续期时机: 用户主动点续期 / 打开弹窗自动续 / 每次访问自动续   | UX       | [已决] | **主人打开分享弹窗时自动续到 7d**. 明确撤销才真下线; 无感知续期. 访问不续期 (避免匿名用户吊命).                         |

## 决策日志 (每题 1-2 句理由)

### Q1 · 生命周期 = 可撤销 + 可过期

**决定**: 双兜底. `revoked_at` (人为撤销) + `expires_at` (自然过期), 任一命中即失效.
**理由**: URL 是凭证就意味着"内容 = 谁拿到 URL 谁看得到". 拒纯 URL 即凭证是因为 URL 一旦泄露 (Slack 转发 / 截图 OCR) 无法回收. 只做过期不做撤销, 泄露后要等自然过期; 只做撤销不做过期, 主人忘了下线就是常态泄露.
**拒理由**: 单撤销 = 挂太久; 单过期 = 泄露不能立断.

### Q2 · 内容 = live-follow

**决定**: 分享指向 session 本体, 消息表实时读取.
**理由**: 组内 review 场景本质是"我改到这一步了, 你看看" — 主人在会话上继续跑, 组员刷新期望看到进展. Snapshot 意味着每一步都要重开一次链接, 或引入 "snapshot 版本" 概念, 复杂度 vs 价值不划算.
**拒理由**: snapshot 需要在数据库存一份消息副本, 且需要"重新 snapshot" 或 "追加 snapshot" 语义; 用户没提出隐私场景, 不做.

### Q3 · 权限 = 纯只读

**决定**: 访问者不能发消息 / fork / 评论.
**理由**: 允许发消息 → 烧主人 SDK 额度 + 引发权责不清 ("这是谁发的?"). Fork 需要账户体系接入. 评论是独立特性, 单独立项.
**拒理由**: 允许写等于把公开链接变成了"匿名账户", 后果链条太长.

### Q4 · 视图 = 复用 PresentationOverlay

**决定**: 公开页挂载既有 `<PresentationOverlay>`, 传 `AppChatMessage[]` + filterLevel + fontSize + noop onExit.
**理由**: PresentationOverlay 输入是纯数据, 零 API/auth/store 依赖 (verified: 只有 filterMessages + PresentationMessage + PresentationToolbar 三个内部依赖). ChatInterface 沉重 (输入框 / MCP / 分片 / streaming), 剪只读分支的代码量比复用 Overlay 高 10x.
**拒理由**: readonly ChatInterface 需要拆解太多 branch, 且未来 ChatInterface 加新 owner-only 功能都要同步剪; Overlay 天然只读, 增改无耦合.

### Q5 · 过滤档 = 默认 smart, 访问者可切

**决定**: `filterLevel` 初始 `smart`, 顶部工具条完整复用 PresentationToolbar 三档.
**理由**: 主人开启分享时无法预设"组员想看多深"; 让访问者自选. Smart 是主人日常演示的选择, 对未登录访问者也是最合理默认.
**拒理由**: 锁死 smart → 访问者要看 tool detail 就没门; 锁死 all → 首屏太吵.

### Q6 · TTL = 固定 7 天

**决定**: `expires_at = created_at + 7d`, 主人不可选.
**理由**: 用户从 "打开分享" 到 "被看到" 的窗口通常在 24-72h 内, 7d 有余量. 允许自定义会引入 UI (日期 picker / 快捷档), 且用户往往选"永不过期"退化 Q1. 长期分享逼主人再点一次续期, 表明"我还想让人看".
**拒理由**: 30d 太长 (泄露窗口大); 1d 太短 (跨周末就废); 自定义 = UI 复杂 + 拿绳子拴自己.

### Q7 · Token 模型 = 单 token per session (UNIQUE)

**决定**: `session_shares.app_session_id` 上 UNIQUE, 一个 session 同一时刻最多 1 条 share 记录.
**理由**: 用户诉求是 "把这个会话分享出去", 不是 "生成多个链接分给不同人". 多 token 会引入 "撤销哪个 / 续期哪个" 的多义性. 单 token 让 owner UI 极简 (状态展示 = 单条记录).
**拒理由**: 多 token 场景假设不成立 — 用户没有分场景发布需求.

### Q8 · 状态机 = 4 态, 5 种转移

**决定**: Never → Active (开启) → Active/续期 / Expired (惰性) / Revoked (硬失效); Expired → Active 复用 token; Revoked → Active **换发新 token**.
**理由**: Revoked 表达"这个 URL 已被声明作废", 复用它等于打自己脸; Expired 只是自然过期, 从未声明作废, token 值本身没意义变化, 复用节省 UI 变化.
**拒理由**: Revoked 复用同 token → 撤销无实义 (原持链接者刷新又能看); Expired 换新 token → 主人常见的"忘了续期, 现在续一下" 场景变成 "链接失效, 请重发" 的口传噪声.

### Q9 · 过期实现 = 惰性

**决定**: 每次请求 `WHERE share_token=? AND expires_at>? AND revoked_at IS NULL`; 违反返 HTTP 410.
**理由**: session_shares 规模量级小 (每 session 最多 1 条, 且长期在几百到几千 session 级别), 惰性判断 O(1) 索引查询. Cron 引入运维复杂度 (定时窗 / 时区 / 主备) 换不到 UX 差别.
**拒理由**: 定时 cron 唯一价值是"过期后立即返 410 而不是有效期最后一秒仍返 200" — 惰性判断本来就在请求瞬间比较 now, 无差别.

### Q10 · UX 续期 = 打开弹窗自动续到 7d

**决定**: 主人点 FAB "分享" 按钮 → `ShareDialog` 挂载即 POST `/api/sessions/:id/share`, 后端"无 share 就开, 有效 share 就续, 撤销的换新 token, 过期的复用 token".
**理由**: 用户心智: "我打开这个弹窗 = 我想让人继续看". 无感知续期比"发现过期→点续期→再复制"少两步. 撤销才是真"下线" 意图, 需要显式点按.
**拒理由**: 每次访问自动续 → 匿名访问者可以让链接永续 (违反 TTL 意图); 用户主动续 → 徒增点击.

## 隐藏歧义 / 请父裁决 (无)

10 题决议全部内部自洽, 无未决歧义. spec 起草期若发现契约细节 (e.g. 中间件失败时 404 vs 410 的选择) 有多种合理实现, spec 内部标注选择理由, 不回父.
