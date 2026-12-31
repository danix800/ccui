<div align="center">
  <img src="public/logo.svg" alt="Claude Code UI" width="64" height="64">
  <h1>Claude Code UI</h1>
  <p>A local and remote web UI for <a href="https://docs.anthropic.com/en/docs/claude-code">Claude Code</a>, <a href="https://docs.cursor.com/en/cli/overview">Cursor CLI</a>, <a href="https://developers.openai.com/codex">Codex</a>, <a href="https://opencode.ai">OpenCode</a> and DeepSeek Harness (DSH).</p>
</div>

[English](./README.md) | [中文](./README.zh-CN.md)

> [!IMPORTANT]
> **Unofficial fork.** This repository (`ccui`) is an independent fork of [siteboon/claudecodeui](https://github.com/siteboon/claudecodeui) (CloudCLI / Claude Code UI), based on the upstream **v1.16.3** snapshot (GPL-3.0). It has been deeply rewritten since: the backend is TypeScript, agent execution runs through a provider abstraction, and the database schema, API surface, UI and test infrastructure have all diverged. Its git history was **squashed and rebuilt**, so it shares no commits with upstream.
>
> It is **not** a drop-in replacement for upstream, and upstream features added after v1.16.3 are not automatically included (for example, the Electron desktop app, plugin system, Browser Use and the Antigravity provider are not present here). For the official project, go to [siteboon/claudecodeui](https://github.com/siteboon/claudecodeui).
>
> This fork is not affiliated with or endorsed by Siteboon AI B.V.

## Highlights

### Agents and sessions

- **DeepSeek Harness (DSH) provider (PoC)** — use DSH through the same chat UI: ACP-driven interactive sessions, DSH permission modes mapped onto its sandbox policy, discovery of historical DSH sessions, and outline views.
- **Five-provider abstraction** — Claude Code, Cursor CLI, Codex, OpenCode and DSH share the session and chat layer under `server/providers/`.
- **Session outline** for Claude, OpenCode and DSH sessions.

### Sharing

- **Public session sharing (MVP)** — create a read-only public link to a session. Tokens are 128-bit, links expire after 7 days, and can be rotated or revoked; public pages are marked `noindex`.

### Triage and automation

- **Conductor Hub, Triage Inbox and Scheduler** — collect stuck-session signals, triage them from the Inbox, and schedule or automate work from the UI. Hub and Inbox are standalone pages (`/hub`, `/inbox`).

### Workspace

- **Floating workbench** — Notebook, Canvas, Memory, Hub, Scheduler and Terminal panels available beside the chat.
- **Chat add-ons** — turn review cards, bookmarks and text-to-speech.

### Knowledge and agent tooling

- **Bundled Python MCP server** (`mcp-server/`) — exposes session, scheduling, knowledge, archaeology, code-intelligence, harness, notebook and notification tools to external agents.
- **Knowledge consolidation, code intelligence and archaeology** — built-in tooling for retaining and querying project knowledge.
- **DingTalk notifications** — send notifications to DingTalk.

### Engineering

- **TypeScript backend rewrite** — the baseline's JavaScript server was rewritten in TypeScript; the project now has 2,075 tracked files (baseline: 167) and a 27-table SQLite schema (baseline: 3).
- **Test infrastructure** — Jest (backend), Vitest (frontend), Playwright E2E, plus natural-language E2E suites in `nl-tests/`.
- **Safer defaults** — the HTTP server binds `127.0.0.1` by default and uses structured logging.
- **Development harness** — worktree-based dev manager, AI Master, and a feature-list driven Generator/Evaluator/Validator orchestration harness (`server/harness`).

## How it differs from upstream

Compared with the upstream v1.16.3 snapshot:

| | Upstream v1.16.3 | This fork |
| --- | --- | --- |
| Git history | upstream commits | squashed and rebuilt; no shared commits |
| Backend | JavaScript | TypeScript rewrite |
| Agent providers | Claude Code, Cursor CLI, Codex | adds OpenCode and DeepSeek Harness (PoC) |
| SQLite schema | 3 tables | 27 tables |
| Tracked files | 167 | 2,075 |
| New capabilities | — | public session sharing, Conductor Hub / Triage Inbox / Scheduler, outline and floating workbench, knowledge/MCP tooling, and more |
| License | GPL-3.0 | GPL-3.0 (same `LICENSE`) |

Not included from newer upstream releases: the Electron desktop app, the plugin system, Browser Use, the Antigravity provider, and the multi-language UI/README set (this fork ships English and Simplified Chinese). Cursor CLI, Codex, MCP and TaskMaster AI support are retained.

Some features, including the DSH provider and public session sharing, are marked PoC/MVP above.

## Screenshots

> [!NOTE]
> These screenshots are from the upstream v1.16.3 baseline and have not been refreshed for this fork; newer views such as Hub, Inbox and session sharing are not shown.

<div align="center">

<table>
<tr>
<td align="center">
<h3>Desktop View</h3>
<img src="public/screenshots/desktop-main.png" alt="Desktop Interface" width="400">
<br>
<em>Chat and project overview</em>
</td>
<td align="center">
<h3>Mobile Experience</h3>
<img src="public/screenshots/mobile-chat.png" alt="Mobile Interface" width="250">
<br>
<em>Responsive mobile layout</em>
</td>
</tr>
</table>

</div>

## Requirements

- **Node.js 20 or newer** (see `.nvmrc`)
- **Python 3.10+ or `uv`** for the bundled MCP server setup that runs during `npm install`
- At least one configured agent CLI:
  - [Claude Code](https://docs.anthropic.com/en/docs/claude-code)
  - [Cursor CLI](https://docs.cursor.com/en/cli/overview)
  - [Codex](https://developers.openai.com/codex)
  - [OpenCode](https://opencode.ai)
  - DeepSeek Harness (DSH) — experimental; set `DSH_CLI_PATH` if `dsh` is not on `PATH`

## Quick Start

```bash
git clone https://github.com/danix800/ccui.git
cd ccui
npm install
cp .env.example .env
npm run dev
```

`npm run dev` starts the backend and the Vite dev server, picks free ports starting at 3000 (backend) and 5173 (frontend), and prints the URLs. For a production build served without Vite, run `npm start` (it builds the frontend first). Stop with `npm run dev:stop` or `npm run prod:stop`, and check status with `npm run dev:status`.

> [!WARNING]
> This fork is not published on npm. Do not install it with `npx @siteboon/claude-code-ui`, `npm install -g @siteboon/claude-code-ui`, or update it with `cloudcli update` — those commands fetch the **upstream** package.

## Configuration

Configuration is read from `.env` (copy `.env.example`). The server binds to `127.0.0.1` by default; set `HOST=0.0.0.0` only when you intend to expose it. `npm run dev` and `npm start` choose the first free port starting at 3000 and print the resulting URLs. See `.env.example` for the other settings (database path, logging, speech-to-text, agent CLI paths, etc.). The DSH provider additionally honors `DSH_CLI_PATH` and `DSH_DEFAULT_PROVIDER`.

## Security

- Tool access starts with an empty allowlist; enable only the tools you need in **Tools Settings**.
- The HTTP server binds to `127.0.0.1` by default. Set `HOST=0.0.0.0` only if you understand the exposure and put authentication and a reverse proxy in front.
- Public session share links are read-only, tokenised, expire after 7 days, and can be rotated or revoked; public pages are `noindex`. Still share only sessions you are comfortable making public.
- DSH permission modes are mapped onto the DSH sandbox policy; verify the mapping for your environment before using bypass modes.

## Core features carried over from upstream

- Multi-agent chat with streaming and tool/permission prompts
- Shell terminal, file explorer/editor and Git integration
- Session management and history
- MCP server management in the UI
- Optional TaskMaster AI integration
- Responsive mobile/PWA experience

## Architecture

- **Frontend** — React 18, Vite, Tailwind CSS, CodeMirror (`src/`)
- **Backend** — Node.js, Express, WebSocket, SQLite via `better-sqlite3` (`server/`, TypeScript)
- **Agent providers** — `server/providers/{claude,cursor,codex,opencode,dsh}`
- **MCP server** — Python (`mcp-server/`)
- **Tests** — Jest + Vitest + Playwright, plus `nl-tests/`

## Development

```bash
npm run check      # typecheck + lint + prettier check
npm test           # backend (Jest) + frontend (Vitest)
npm run e2e        # Playwright
```

See `AGENT.md` and `docs/` for the fork's development workflow and conventions.

## License

GNU General Public License v3.0 — see [LICENSE](LICENSE).

Claude Code UI / CloudCLI was originally developed by Siteboon AI B.V. and contributors at [siteboon/claudecodeui](https://github.com/siteboon/claudecodeui). This fork is based on upstream v1.16.3 and keeps the same GPL-3.0 license. The `package.json` license metadata has been set to `GPL-3.0-only` to match the `LICENSE` file.

Upstream versions since v1.27.1 are licensed under AGPL-3.0-or-later with additional terms (see upstream's LICENSE and NOTICE). This fork is based on the GPL-3.0 v1.16.3 snapshot; if you import newer upstream code, review and update the license accordingly.

## Credits

- [siteboon/claudecodeui](https://github.com/siteboon/claudecodeui) — original project
- Claude Code, Cursor CLI, Codex, OpenCode and DeepSeek Harness — agent CLIs
- React, Vite, Tailwind CSS, CodeMirror and TaskMaster AI — libraries and integrations

## Contributing & support

This fork is maintained independently and does not track upstream. Issues and pull requests are welcome at [danix800/ccui](https://github.com/danix800/ccui). Please do not report fork-specific issues to the upstream project.
