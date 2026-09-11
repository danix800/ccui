---
kind: spec
status: active
owner: dingfei
created: 2026-09-10
updated: 2026-09-11
supersedes: []
superseded_by: []
relates_to:
  - docs/brainstorm/session-share.md
---

# Session Share — F5 演示视图的免登公开链接

> Long-lived contract. Session Share SoT. 把 brainstorm `docs/brainstorm/session-share.md` (decided 10/10, 2026-09-10) 抽成可实现的稳定契约: **session_shares 表 schema** + **4 个 API 契约** (公开 GET messages / 主人 POST/DELETE/GET share) + **authenticateShareToken 中间件** 逻辑 + **/share/:token 公开路由 + PublicPresentationPage 组件树** + **状态机 4 态 5 转移** + **内容颗粒度白名单** + **主人侧 ShareDialog UX** + **安全 / 观测性 / 测试策略**. 实施细节 (Migration 顺序 / 组件文件位置 / 测试矩阵) 见后续 plan, 本 spec 不展开.

## §1 Context / Motivation

CCUI 目前所有 `/api/*` 通过 `server/middleware/auth.ts` 的 `authenticateToken` 强制登录 (L48-95, 挂载见 `server/index/api-routes.ts` L578+), 没有"分享给未登录组员看"的通道. 组内 review / demo / 交接 场景反复出现"让 XX 看这段对话"的诉求, 目前只能截图或走 export.

**F5 演示视图 (`src/features/presentation/*`) 是天生的可读投影**: 输入 `AppChatMessage[]` + filterLevel + fontSize, 零 API/auth/store 依赖 (verified via read on PresentationOverlay.tsx L1-30). 复用它作为公开呈现, 只需引入生命周期可控的 token 换掉登录墙, 即可让分享者无需授权组员账户即可让组员完整读取一整段对话.

**Why now**: brainstorm 10 题全 decided (Q1-Q10 无遗留), CCUI 主线 P3 已进入 "让组员看到 agent 工作过程" 阶段, session-share 是最轻量的对外能力, 不阻塞任何 P4/P5 主线.

**边界 (零交集)**:

- **认证体系**: 本 spec 不修改 `authenticateToken`, 新增 `authenticateShareToken` 独立中间件挂载在新前缀 `/api/public/share/*`. 现有 API 表面零影响.
- **PresentationOverlay 组件**: 本 spec 不改 Overlay 本体, 仅复用其现有 props 契约.
- **访问审计**: 谁访问了链接, 何时访问, 何 IP — 显式**不做** (§11 说明).
- **匿名互动**: 评论 / fork / 接手对话 全部**不做** (Q3 已决).
- **多 token / 密码保护 / 自定义 TTL**: 全部**不做** (Q6/Q7 已决).

## §2 边界与非目标

### §2.1 目标 (In scope)

1. 主人可对任意 `app_session_id` 开启分享, 得到 `/share/:token` 形式的公开链接.
2. 未登录访问者通过 `/share/:token` 可打开只读演示视图, 读到 session 的完整消息 (含 tool calls, 由 filterLevel 控制).
3. 主人可撤销分享, 撤销后链接立即 410.
4. 分享默认 7 天到期, 主人再次打开分享弹窗自动续期至 7 天.
5. 主人可查询当前 share 状态 (存在与否 / 剩余天数 / 完整 URL).

### §2.2 非目标 (Out of scope)

- **匿名互动**: 访问者不能发消息 / fork / 评论 (Q3).
- **snapshot 分享**: 分享永远指向 session 本体, 无冻结版本 (Q2).
- **访问审计**: 不记录谁访问了 (§11).
- **自定义 TTL / 密码保护 / IP 白名单**: TTL 固定 7d (Q6), 无密码 (纯 URL + revoke 兜底).
- **多 token per session**: 同一 session 同一时刻至多 1 条 share 记录 (Q7).
- **邮件通知 / IM 集成**: 只提供 URL, 不代发.
- **速率限制 / DDoS 防护**: 本 spec 不引入, §10.4 说明.

## §3 状态机

### §3.1 状态定义

| 状态        | DB 判定条件                                               | 语义                     |
| ----------- | --------------------------------------------------------- | ------------------------ |
| **Never**   | `session_shares` 表无对应 `app_session_id` 记录           | session 从未被分享       |
| **Active**  | 记录存在 AND `expires_at > now` AND `revoked_at IS NULL`  | 链接有效                 |
| **Expired** | 记录存在 AND `expires_at <= now` AND `revoked_at IS NULL` | 自然过期, token 值可复用 |
| **Revoked** | 记录存在 AND `revoked_at IS NOT NULL`                     | 硬失效, token 值作废     |

### §3.2 转移规则

```
                    open (POST /share)
     Never ─────────────────────────────► Active
                                            │
                                            │ open (POST /share, 续期)
                                            │ ─── 同 token, expires_at=now+7d
                                            ▼
                                          Active
                                            │
             ┌──────────────────────────────┼──────────────────────────────┐
             │ time passes                  │ revoke (DELETE /share)       │
             │                              │                              │
             ▼                              ▼                              │
          Expired                        Revoked                            │
             │                              │                              │
             │ open (POST /share, 复用同 token)  │ open (POST /share, 换发新 token) │
             └──────────────────────────────┴──────────────────────────────┘
                                            │
                                            ▼
                                          Active
```

### §3.3 5 种转移的后端语义 (POST /share 的分支决策)

`POST /api/sessions/:sessionId/share` 内部按 session 当前状态分支 (见 §5.2):

| 当前状态 | 动作   | share_token 行为               | expires_at        | revoked_at  |
| -------- | ------ | ------------------------------ | ----------------- | ----------- |
| Never    | INSERT | 新生成 32 位 crypto-random hex | `now + 7d`        | NULL        |
| Active   | UPDATE | 保持原值                       | `now + 7d` (续期) | NULL        |
| Expired  | UPDATE | 保持原值 (Q8: 复用)            | `now + 7d`        | NULL        |
| Revoked  | UPDATE | **新生成 hex** (Q8: 换发)      | `now + 7d`        | NULL (清零) |

### §3.4 不变式

- 同一 `app_session_id` 在 `session_shares` 表内至多 1 行 (UNIQUE 约束保证).
- 从 Active/Expired/Revoked 出发, 状态永远回到 Active (无"删除记录"路径).
- `revoked_at IS NOT NULL` 且 `revoked_at < now` 严格成立; 未来时间戳无意义.

## §4 DB Schema

### §4.1 表定义

Migration 位置: `server/database/migrations/20260910T000010_create_session_shares.sql`.

```sql
CREATE TABLE IF NOT EXISTS session_shares (
    share_token       TEXT PRIMARY KEY,
    app_session_id    TEXT NOT NULL UNIQUE
                       REFERENCES app_sessions(app_session_id) ON DELETE CASCADE,
    created_by        TEXT NOT NULL,
    created_at        INTEGER NOT NULL,
    expires_at        INTEGER NOT NULL,
    revoked_at        INTEGER
);

CREATE INDEX IF NOT EXISTS idx_session_shares_app_session_id
    ON session_shares(app_session_id);
```

字段说明:

- `share_token` — 32 位小写 hex (128 bit entropy via `crypto.randomBytes(16).toString('hex')`); URL 中出现.
- `app_session_id` — session UUID, FK 到 `app_sessions.app_session_id` (schema 见 `server/database/init.sql` L120), `ON DELETE CASCADE` 保证 session 删除时 share 自动清理. UNIQUE 保证单 token per session (Q7).
- `created_by` — `req.user.username`, 用于公开页展示 "由 xxx 分享".
- `created_at` — unix milliseconds (与 CCUI 内其他表时间戳单位一致).
- `expires_at` — unix milliseconds; 首次 INSERT / 每次续期时 `= Date.now() + 7 * 24 * 3600 * 1000`.
- `revoked_at` — unix milliseconds OR NULL. `NULL` 表示未撤销.

### §4.2 索引

`app_session_id` 上 UNIQUE 约束已自动建索引 (SQLite 行为); 上面显式 `idx_session_shares_app_session_id` 冗余但保持与 CCUI 其它表命名一致 (init.sql L141 惯例).

主查询 `WHERE share_token = ?` 走 PRIMARY KEY, 无需额外索引.

### §4.3 Migration 内容

单条 SQL 文件, 不需要 backfill (新表无历史数据).

## §5 后端 API 契约

新增 4 个端点, 挂载位置见 §6.4.

### §5.1 GET `/api/public/share/:token/session` — 公开消息拉取

**认证**: `authenticateShareToken` (§6), 不走 `authenticateToken`.

**Path params**: `token` — 32 位 hex share token.

**Query params**: `limit?: number`, `offset?: number` — 与既有 messages API 语义一致 (`server/index/api-routes.ts` L811).

**Response 200**:

```typescript
{
  title: string;            // app_sessions.title, fallback "Untitled Session"
  sharedBy: string;         // session_shares.created_by
  updatedAt: number;        // app_sessions.updated_at (ms)
  projectBasename: string;  // basename(app_sessions.project_path)
  model: string | null;     // app_sessions.model
  expiresAt: number;        // session_shares.expires_at
  messages: AppChatMessage[];  // 完整消息数组, shape 复用 src/types/ui-message.ts
}
```

**Response 410 Gone**: `{ error: "Share link expired or revoked" }` — token 无效 / 过期 / 已撤销.

**Response 404 Not Found**: `{ error: "Session not found" }` — token 有效但底层 session 已被删除 (理论上 CASCADE 保证不发生, 兜底防御).

**幂等**: GET, 天然幂等.

### §5.2 POST `/api/sessions/:sessionId/share` — 开启 / 续期

**认证**: `authenticateToken`.

**Path params**: `sessionId` — `app_session_id`.

**Body**: 无.

**授权**: 必须是 session 的 owner. 具体判定见 §5.5.

**Response 200**:

```typescript
{
  token: string; // share_token
  url: string; // 完整 URL: `${req.protocol}://${req.get('host')}/share/${token}`
  expiresAt: number; // 新的 expires_at (ms)
  status: 'created' | 'renewed' | 'reactivated' | 'rotated';
  //   'created'      = Never → Active
  //   'renewed'      = Active → Active (续期, 同 token)
  //   'reactivated'  = Expired → Active (复用 token)
  //   'rotated'      = Revoked → Active (换发新 token)
}
```

**Response 404 Not Found**: `sessionId` 不存在于 `app_sessions`.

**Response 403 Forbidden**: 调用者不是 session owner (见 §5.5).

**幂等**: 非严格幂等 (每次续期改 expires_at); Revoked → Active 转移会生成新 token (非幂等). 语义上 "打开分享弹窗" 是幂等意图.

### §5.3 DELETE `/api/sessions/:sessionId/share` — 撤销

**认证**: `authenticateToken`.

**授权**: session owner (§5.5).

**Response 200**: `{ status: 'revoked' }`.

**Response 404 Not Found**: session 不存在, 或该 session 从未被分享过 (`Never` 状态无从撤销).

**Response 403 Forbidden**: 非 owner.

**幂等**: 对 Active/Expired → Revoked 转移, 重复 DELETE 是幂等的 (`revoked_at` 只在第一次生效, 后续 UPDATE 不改值; 或直接判断已 Revoked 立即返 200). 对 Revoked → Revoked 也是幂等.

**注**: 撤销后不 DELETE 行, 保留 `revoked_at` 时间戳留痕; 也让下次开启走 rotate 分支.

### §5.4 GET `/api/sessions/:sessionId/share` — 查询状态

**认证**: `authenticateToken`.

**授权**: session owner (§5.5).

**Response 200 (Never)**: `{ state: 'never' }`.

**Response 200 (Active)**:

```typescript
{
  state: 'active';
  token: string;
  url: string;
  createdAt: number;
  expiresAt: number;
  daysRemaining: number; // ceil((expiresAt - now) / 86400000)
}
```

**Response 200 (Expired)**: `{ state: 'expired', expiresAt: number }`.

**Response 200 (Revoked)**: `{ state: 'revoked', revokedAt: number }`.

**Response 404 / 403**: 同 §5.3.

### §5.5 Owner 判定

**MVP 策略**: 任何已登录用户对任意 session 都可开启/撤销/查询分享 (`authenticateToken` 通过即可).

**理由**: CCUI 当前所有 owner 私有数据都无 per-user 归属字段 — `app_sessions` 表没有 `user_id` 列 (verified: init.sql L120-139). "Owner" 概念本身在 CCUI 内还没建立. 强行加"session 归属"是超范围改动.

**未来加固**: 若 CCUI 引入 per-user session 归属, 本 spec 明确 §5.5 需修订; 表内已保留 `created_by` 字段作为该演化的种子.

**当前口径**: 已登录 = 可分享任何 session; 403 分支在本 spec MVP 中不会触发, 但 API 契约保留该状态码位保证前向兼容.

## §6 中间件 `authenticateShareToken`

### §6.1 文件位置

`server/middleware/share-auth.ts` — 与 `auth.ts` 平级, 显式表达不同的认证语义.

### §6.2 签名

```typescript
export const authenticateShareToken = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void>;
```

签发时把 `req.shareContext = { token, appSessionId, sharedBy, expiresAt }` 挂载到请求上, 供后续 handler 使用.

### §6.3 校验逻辑

1. 从 `req.params.token` 取 token (兼容 `/api/public/share/:token/*` 挂载模式).
2. 校验 token 格式: 32 位小写 hex, 否则 410.
3. 查 `session_shares WHERE share_token = ?`, 命中 0 行 → 410.
4. 校验 `revoked_at IS NULL` — 否则 410.
5. 校验 `expires_at > Date.now()` — 否则 410.
6. 加载 `app_sessions WHERE app_session_id = ?` — 未命中返 404 (兜底防御, CASCADE 应保证不发生).
7. 挂载 `req.shareContext`, `next()`.

### §6.4 挂载位置

在 `server/index/api-routes.ts` `app.use('/api', validateApiKey)` 之后, 但在 `authenticateToken` 挂载之前, 加:

```typescript
app.use('/api/public/share/:token', authenticateShareToken, publicShareRoutes);
```

`publicShareRoutes` 是新的 express Router, 现只挂 GET `/messages`.

**⚠️ 挂载顺序不变式**: `/api/public` 必须在 `authenticateToken` 生效之前挂载, 否则被登录墙拦截. 现有代码在 `app.use('/api', validateApiKey)` (L569) 后是按前缀单独挂 `authenticateToken` (`app.use('/api/projects', authenticateToken, ...)`), 无全局 `authenticateToken` 中间件, 挂载顺序安全.

### §6.5 错误响应格式

统一 410 Gone: `{ error: "Share link expired or revoked" }`. 不区分"过期"和"撤销", 避免向匿名请求者泄露分享内部状态.

## §7 前端路由与视图

### §7.1 公开路由挂载

`src/App.tsx` 新增顶级路由 (与 `/session/:sessionId` L91 平级, 但**不套 App 布局**):

```tsx
<Route path="/share/:token" element={<PublicPresentationPage />} />
```

`PublicPresentationPage` **不进入** App 布局的侧栏 / 项目列表 / 认证守卫; 直接挂载 `<I18nextProvider><ThemeProvider>...</ThemeProvider></I18nextProvider>`, ThemeProvider 保证 dark/light 一致.

### §7.2 组件文件位置

`src/features/session-share/PublicPresentationPage.tsx` — 新建目录 `src/features/session-share/`, 只放本特性代码.

### §7.3 组件树

```
<PublicPresentationPage>
  ├─ <I18nextProvider>
  ├─   <ThemeProvider>
  ├─     <PublicShareHeader title projectBasename sharedBy updatedAt />
  ├─     <PresentationOverlay
  ├─         messages={messages}
  ├─         filterLevel={filterLevel}
  ├─         fontSize={fontSize}
  ├─         toolbarVisible={true}
  ├─         onExit={() => {}}           // no-op, 公开页无处退出
  ├─         onFilterChange={setFilterLevel}
  ├─         onFontSizeChange={setFontSize}
  ├─     />
  └─ </ThemeProvider></I18nextProvider>
```

### §7.4 数据加载

组件 mount 后 `fetch('/api/public/share/:token/session')` (不带 Authorization header), 存 `messages` state.

- 410 → 全屏错误页 "此分享链接已失效", 顶部无 header.
- 404 → 全屏错误页 "会话不存在".
- 200 → 挂载 header + overlay.

**Live-follow (Q2)**: 首次实现**不做**自动轮询. 访问者手动刷新即可看到新消息. 后续增强 (SSE / WebSocket) 单独立项.

### §7.5 顶部元信息 (PublicShareHeader)

一行文字, 位于 Overlay 之上, 不随 Overlay scroll:

```
<会话标题> · <项目 basename> · <model>
由 <sharedBy> 分享 · 消息更新于 <updatedAt 相对时间>
```

字体紧凑, 高度 ~48px, dark 背景带底 border. 不含 CCUI logo (公开页不做产品曝光).

### §7.6 与主 App 共享 provider 清单

**共享**: `I18nextProvider` (`src/i18n`), `ThemeProvider` (`src/contexts/ThemeContext`).

**不共享**: `AuthProvider`, `WebSocketProvider`, `ProjectProvider`, `SessionProvider`, 任何 store 相关 Provider — 公开页无 session 状态、无认证、无 WS 消息流.

### §7.7 键盘交互

`ESC` / `F5` 键**不拦截**. 主 App 内 F5/ESC 用于退出演示模式 (usePresentationMode.ts), 公开页本身就是演示视图, 无处可退. 允许 F5 = 浏览器刷新 (触发数据重新拉取, 天然对齐 live-follow 语义).

## §8 内容颗粒度

### §8.1 显示白名单

公开页展示以下内容:

- 会话标题 (`app_sessions.title`, 或 "Untitled Session")
- 项目 basename (`basename(app_sessions.project_path)`, **不显示绝对路径**)
- 模型名 (`app_sessions.model`)
- 分享者用户名 (`session_shares.created_by`)
- 消息更新时间 (相对: "3 分钟前", 绝对 tooltip)
- 消息本体 (由 `PresentationOverlay` + `filterMessages` 决定颗粒度):
  - `all`: 完整消息 (含 tool calls / tool results / thinking)
  - `smart`: 智能过滤 (默认, 逻辑见 `src/features/presentation/contentFilter.ts`)
  - `conversation`: 仅 user/assistant 文本, 隐藏 tool

### §8.2 隐藏黑名单 (明确不显示)

- 项目绝对路径 (`project_path`) — 泄露主人机器目录结构
- Token 消耗 (`input_tokens`, `output_tokens`, `total_tokens`, `cost_usd`) — 商业敏感
- session 内部 ID (`app_session_id`) — 内部 ID 不上屏
- system-reminder 内容 — 混杂框架级 hook 输出, 对访问者无意义
- hooks 输出 (SessionStart / SessionEnd / PostToolUse ...) — 同上, 且可能包含内部工具链路径
- Master AI 内部消息 (若该 session 是 master) — 由 filterMessages 兜底
- API key / credential 引用 — filterMessages 已过滤
- 已登录用户列表 / 其他 session 存在信息 — 不通过 API 泄露

### §8.3 Sanitization 依据

现有 `filterMessages` (`src/features/presentation/contentFilter.ts`) 已实现 smart/conversation 过滤. 本 spec **不引入新过滤规则**, 完全依赖 filterMessages 现状. 若发现 filterMessages 在 all 档也漏了内部消息, 提 issue 让 P3/演示模式主线修, 不在本 spec 修.

**⚠️ 一致性不变式**: 主人自己开演示 (F5) 看到什么, 公开页 `all` 档看到的必须完全一致. 因为公开页复用同一份 `PresentationOverlay` + `filterMessages` 代码.

### §8.4 API 返回原始消息 (未过滤)

后端 GET `/api/public/share/:token/session` 返回 `messages` 是**完整未过滤**数据 (与 `getMessagesBySession` 输出一致). 过滤发生在前端 `filterMessages`. 这是为了让访问者切换 all/smart/conversation 时无需重新请求.

**权衡**: 未登录访问者拿到完整消息数据, 前端"隐藏"只是 UI 层过滤. 若 filterMessages 有 bug 可能被绕过.
**接受理由**: (1) 复用现有过滤链路 (Q4/Q5 已决); (2) 无高价值秘密 (§8.2 已在 API 层过滤 project_path/token 消耗); (3) filterMessages 是 P3 主线维护, bug 会同时影响主人自己的演示模式, 有共享维护动力.

## §9 主人侧 UI (ShareDialog)

### §9.1 触发入口

`src/components/ChatInterface.tsx` L2392-2413 现有 FAB 按钮组 (演示模式按钮). 在其旁新增 "分享" 按钮 (图标: link/share icon).

### §9.2 组件位置

`src/features/session-share/ShareDialog.tsx`.

### §9.3 挂载行为

点击 FAB "分享" → `ShareDialog` 挂载 → **立即**调用 `POST /api/sessions/:sessionId/share` (无 body).

后端逻辑 (§5.2) 会自动:

- Never → 新建 (status='created')
- Active → 续期 (status='renewed')
- Expired → 复用 token 续期 (status='reactivated')
- Revoked → 新 token (status='rotated')

对用户: **打开弹窗就等于我想让人继续看** (Q10). 无感知续期.

### §9.4 弹窗内容 (基于响应 status)

```
┌─────────────────────────────────────┐
│  分享此会话                          │
│                                     │
│  🔗 https://.../share/abc123...   │
│              [ 复制链接 ]           │
│                                     │
│  链接将于 7 天后 (2026-09-17) 过期  │
│  再次打开此弹窗会自动续期            │
│                                     │
│  [ 停止分享 ]         [ 关闭 ]     │
└─────────────────────────────────────┘
```

- **URL** 使用 monospace, 一行放不下截断中间.
- **复制**: 复制到剪贴板, toast "已复制".
- **剩余天数**: `Math.ceil((expiresAt - now) / 86400000)` 天, 附绝对日期 tooltip.
- **停止分享**: DELETE `/api/sessions/:sessionId/share`, 弹窗切换回 "无分享" 态, 显示单个 "开启分享" 按钮 (再次点击回到 §9.3 流程, 会走 rotated 分支).
- **关闭**: 关闭弹窗, 状态保留.

### §9.5 状态展示细节

- 弹窗打开时先展示 loading skeleton, POST 返回后填充.
- `status='rotated'` 时顶部提示条: "旧链接已作废, 已生成新链接."
- `status='created'|'renewed'|'reactivated'` 无额外提示 (无感知).

### §9.6 i18n

新增 i18n key `session_share.*` (`src/i18n/locales/zh.json` + `en.json`):

- `session_share.dialog.title`
- `session_share.dialog.copy_button`
- `session_share.dialog.stop_button`
- `session_share.dialog.expires_hint`
- `session_share.dialog.rotated_notice`
- `session_share.fab.button_tooltip`

MVP 至少提供中文和英文两版; 其他语言按 CCUI 现有翻译节奏跟进.

## §10 安全考量

### §10.1 Token 熵

`crypto.randomBytes(16).toString('hex')` = 128 bit entropy. 暴力枚举 128 bit 空间在天文级. **不足 128 bit 视为契约违反**.

### §10.2 时序攻击

`WHERE share_token = ?` SQLite 查询本身非常量时间, 但 token 查询命中/未命中的返回时间差不足以区分 token 前缀 (SQLite b-tree index 层深固定). **不额外做 constant-time compare** — token 熵 128 bit 已远超时序攻击可利用窗口.

### §10.3 URL 泄露风险

- **Referer header**: 访问者从公开页跳出到外部链接时, Referer 可能带完整 URL. 缓解: 公开页 `<meta name="referrer" content="no-referrer">`.
- **浏览器历史 / 搜索引擎**: URL 会进入浏览器历史, 且理论上会被爬虫索引. 缓解: 公开页 `<meta name="robots" content="noindex,nofollow">`; 强制 HTTPS 由部署层保证 (out of scope).

### §10.4 速率限制

**不做**. 理由:

1. token 空间 2^128, 暴力枚举无意义.
2. 单个 token 有效期 7d, 拒绝服务成本比正常业务流量还低.
3. CCUI 是内网 / 组内工具, 非公网大流量场景.

若未来上线公网 SaaS, 引入 nginx / 反向代理速率限制, 不在应用层实现.

### §10.5 CORS

`/api/public/share/*` 不需要 CORS 特殊配置 — 公开页与后端同源. 若未来允许第三方嵌入公开页 (iframe), 需单独讨论 CORS/CSP.

### §10.6 XSS

消息内容通过 `PresentationMessage` 渲染, 现有渲染链 (markdown 库) 已处理 XSS. 本 spec 不引入新渲染路径.

### §10.7 Content Security Policy

**不引入**新 CSP. 部署层配置 (out of scope).

## §11 观测性

### §11.1 后端 log 事件

使用 `createLogger('SessionShareService')` (`server/services/session-share.ts` 或 route handler 内直接 log):

| 事件                   | 级别  | 字段                                                                  |
| ---------------------- | ----- | --------------------------------------------------------------------- |
| `share_created`        | info  | `appSessionId`, `sharedBy`, `expiresAt`                               |
| `share_renewed`        | info  | `appSessionId`, `newExpiresAt`                                        |
| `share_reactivated`    | info  | `appSessionId`, `newExpiresAt`                                        |
| `share_rotated`        | info  | `appSessionId`, `oldToken` (前 8 位 masked), `newExpiresAt`           |
| `share_revoked`        | info  | `appSessionId`, `revokedBy`                                           |
| `share_accessed`       | debug | `token` (前 8 位 masked), `appSessionId`                              |
| `share_denied_expired` | debug | `token` (前 8 位 masked), `reason: 'expired'\|'revoked'\|'not_found'` |

**Token masking**: log 中 token 只保留前 8 位 + `...` 后 4 位, 避免日志本身成为泄露渠道.

### §11.2 访问审计 — 显式不做

本 spec **不做** 独立的 `share_access_log` 表. 访问事件仅进 log stream, 不做长期审计存储.

**理由**: (1) MVP 定位内网工具, 不需要合规审计; (2) 日志本身可查, 若组员需要"谁看过我的分享"再作为增强立项.

**未来增强路径**: 若引入访问审计, 新增 `session_share_accesses (id, share_token, accessed_at, ip, user_agent)` 表 + GET `/api/sessions/:id/share/accesses`. 本 spec 不预留 schema, 由未来增强自行 migration.

## §12 迁移路径

- 无历史数据 — `session_shares` 表全新引入, 无 backfill.
- 无既有 API 变更 — 现有 `/api/*` 表面零影响.
- 无既有前端路由变更 — 只新增 `/share/:token`.
- 无既有组件破坏性修改 — `PresentationOverlay` / `ChatInterface` 只增不改.
- Feature flag: **不引入**. 特性完整 ship-able, 不需要 gating.

**部署顺序 (无严格依赖)**:

1. Migration → DB 新表.
2. 后端 4 API + 中间件.
3. 前端公开页 + 主人侧 dialog + i18n.
4. 集成测试 (§13).

## §13 测试策略

### §13.1 状态机覆盖 (4 状态 × 5 转移 = 6 单元用例)

| #    | 起点状态 | 动作                                 | 期望结果                                                              |
| ---- | -------- | ------------------------------------ | --------------------------------------------------------------------- |
| SM-1 | Never    | POST /share                          | 200, status='created', 新 token, expires=+7d                          |
| SM-2 | Active   | POST /share                          | 200, status='renewed', 同 token, expires=+7d                          |
| SM-3 | Active   | DELETE /share                        | 200, status='revoked', revoked_at≠NULL                                |
| SM-4 | Expired  | POST /share                          | 200, status='reactivated', **同** token, expires=+7d, revoked_at=NULL |
| SM-5 | Revoked  | POST /share                          | 200, status='rotated', **新** token, expires=+7d, revoked_at=NULL     |
| SM-6 | Active   | (等待) → time passes past expires_at | GET /messages 返 410                                                  |

### §13.2 中间件正反用例

- **正**: 有效 token GET /messages → 200 + 完整消息.
- **反 1**: 不存在的 token → 410.
- **反 2**: 格式非法 token (非 hex / 长度错) → 410.
- **反 3**: 已过期 token → 410.
- **反 4**: 已撤销 token → 410.
- **反 5**: token 有效但底层 session 被 DELETE → 404 (兜底防御).

### §13.3 E2E (nl-tests via agent-browser)

一条主流程 (`nl-tests/session-share-happy-path.md`):

1. 登录主人账户, 打开任意 session.
2. 点击 FAB "分享" → 弹窗出现 → 复制链接.
3. 打开新的 incognito 窗口, 访问该链接.
4. 断言: 公开页显示会话标题 / 分享者 / 完整消息.
5. 断言: 切换 filter level 可用.
6. 回主人窗口, ShareDialog 点 "停止分享".
7. 刷新 incognito 页, 断言: 显示 "此分享链接已失效".
8. 回主人, 再次点 FAB "分享", 断言: 新 URL ≠ 旧 URL (rotated).

### §13.4 回归测试位置

- 后端: `server/__tests__/regressions/session-share-*.test.ts`
- 前端: `src/__tests__/regressions/session-share-*.test.ts`
- E2E: `nl-tests/session-share-*.md`

### §13.5 安全测试

- Token 生成: 单元测试 `crypto.randomBytes(16)` 输出长度 = 32 hex chars, 格式匹配 `/^[0-9a-f]{32}$/`.
- Log masking: 单元测试 log payload 中 token 字段前 8 后 4 位符合 mask 格式.
- SQL 注入: token 参数走 prepared statement, 无字符串拼接.

## §14 Amendments

### §14.1 Heal-1 (2026-09-11) — routes 命名 & 公开视图内容契约对齐

原稿写的路由 (`/present/:token` + `/api/public/present/:token/messages`) 在 P3 落地时改成了 `/share/:token` + `/api/public/share/:token/session` (前后端同源, 语义更贴近功能). 本 spec §5/§7/§10/§12 里的路径已 in-place 替换为实际落地版本.

同时 P3-2 只渲染了 `SessionMetadataView` (元数据回执), 违反 §2.1#2 (匿名访问者读 **完整** 消息). Heal-1 (2026-09-11) 补齐:

1. `GET /api/public/share/:token/session` 响应体新增 `messages: Message[]` (提供者 JSONL 优先, `message_index` 表兜底; 上限 500 条).
2. `usePublicShareData` hook 通过 `convertSessionMessages` 把 provider 原始行归一化为 `AppChatMessage[]` (与主人侧 chat interface 同一管线).
3. `PublicPresentationPage` 成功分支挂 `<PresentationOverlay>` 全屏视图 (`fixed inset-0 z-[9999]`), 复用主人侧的 filter/font-size UI, onExit 跳 `/` (匿名无 chat 回退面).

至此 §2.1#2 / §8 (内容颗粒度过滤发生在前端) 的契约由端到端实现完整覆盖.
