---
kind: plan
status: done
owner: dingfei
created: 2026-03-31
updated: 2026-03-31
archived_from: docs/plans/2026-03-31-editor-connection-mode-plan.md
---

# Editor Connection Mode Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a configurable toggle to switch between proxy mode (current) and direct mode (zero-proxy) for the code-server iframe connection.

**Architecture:** localStorage stores `editorConnectionMode` (`'proxy'` | `'direct'`). EditorPanel reads this and builds the iframe `src` accordingly — either `/api/editor/proxy/?folder=...` or `http://127.0.0.1:${port}/?folder=...`. Backend adds `--trusted-origins` to code-server startup args to allow direct-mode WebSocket connections. A custom event `editorConnectionModeChanged` synchronizes the setting between the Settings modal and EditorPanel.

**Tech Stack:** React, localStorage, Express, code-server CLI flags, i18n (react-i18next)

---

### Task 1: Add `--trusted-origins` to code-server startup

**Files:**

- Modify: `server/editor/manager.ts:300-316` (spawn args array)

**Step 1: Add the flag to spawn args**

In `server/editor/manager.ts`, inside the `doStart()` function, add `'--trusted-origins', '*'` to the spawn args array. Insert after `'--disable-workspace-trust'` (line 309):

```typescript
const child = spawn(
  binary,
  [
    '--auth',
    'none',
    '--bind-addr',
    `127.0.0.1:${port}`,
    '--disable-telemetry',
    '--disable-update-check',
    '--disable-workspace-trust',
    '--trusted-origins',
    '*',
    '--user-data-dir',
    getUserDataDir(),
    '--extensions-dir',
    join(getUserDataDir(), 'extensions'),
    '--session-socket',
    getSessionSocketPath(),
    process.cwd(),
  ]
  // ...
);
```

**Step 2: Verify code-server still starts**

Run: `npm run typecheck`
Expected: PASS (no type changes, just a string added to array)

**Step 3: Commit**

```bash
git add server/editor/manager.ts
git commit -m "feat: add --trusted-origins to code-server startup for direct mode support"
```

---

### Task 2: Add i18n keys for the new setting

**Files:**

- Modify: `src/i18n/locales/en/settings.json:131-135` (inside `appearanceSettings.codeEditor`)
- Modify: `src/i18n/locales/zh-CN/settings.json:131-135` (inside `appearanceSettings.codeEditor`)

**Step 1: Add English translations**

In `src/i18n/locales/en/settings.json`, inside the `appearanceSettings.codeEditor` object (after `fontSize` at line 133), add:

```json
"connectionMode": {
  "label": "Connection Mode",
  "description": "Direct mode connects to the editor without proxy for better performance",
  "proxy": "Proxy",
  "direct": "Direct"
}
```

The resulting `codeEditor` object should end:

```json
"fontSize": {
  "label": "Font Size",
  "description": "Editor font size in pixels"
},
"connectionMode": {
  "label": "Connection Mode",
  "description": "Direct mode connects to the editor without proxy for better performance",
  "proxy": "Proxy",
  "direct": "Direct"
}
```

**Step 2: Add Chinese translations**

In `src/i18n/locales/zh-CN/settings.json`, same location inside `appearanceSettings.codeEditor`, add:

```json
"connectionMode": {
  "label": "连接模式",
  "description": "直连模式绕过代理直接连接编辑器，性能更好",
  "proxy": "代理",
  "direct": "直连"
}
```

**Step 3: Verify JSON validity**

Run: `npx prettier --check src/i18n/locales/en/settings.json src/i18n/locales/zh-CN/settings.json`
Expected: PASS (valid JSON)

**Step 4: Commit**

```bash
git add src/i18n/locales/en/settings.json src/i18n/locales/zh-CN/settings.json
git commit -m "feat: add i18n keys for editor connection mode setting"
```

---

### Task 3: Add connection mode setting to AppearanceTab

**Files:**

- Modify: `src/features/settings/components/AppearanceTab.tsx:7-35` (props interface and destructuring)
- Modify: `src/features/settings/components/AppearanceTab.tsx:232-262` (after Font Size section, before closing `</div>`)
- Modify: `src/features/settings/components/Settings.tsx:356-372` (AppearanceTab props)

**Step 1: Add props to AppearanceTab**

In `src/features/settings/components/AppearanceTab.tsx`, add to the `AppearanceTabProps` interface (after line 13 `codeEditorWordWrap`):

```typescript
editorConnectionMode?: string;
setEditorConnectionMode?: (mode: string) => void;
```

Add to the destructured props (after line 33 `setCodeEditorFontSize`):

```typescript
editorConnectionMode,
setEditorConnectionMode,
```

**Step 2: Add the Connection Mode UI**

After the Font Size `</div>` (line 261) and before the closing `</div>` of the Code Editor section (line 262), add:

```tsx
{
  /* Connection Mode */
}
<div className="bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-lg p-4">
  <div className="flex items-center justify-between">
    <div>
      <div className="font-medium text-foreground">
        {t('appearanceSettings.codeEditor.connectionMode.label')}
      </div>
      <div className="text-sm text-muted-foreground">
        {t('appearanceSettings.codeEditor.connectionMode.description')}
      </div>
    </div>
    <select
      value={editorConnectionMode || 'proxy'}
      onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
        setEditorConnectionMode?.(e.target.value)
      }
      className="text-sm bg-gray-50 dark:bg-gray-800 border border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100 rounded-lg focus:ring-blue-500 focus:border-blue-500 p-2 w-24"
    >
      <option value="proxy">{t('appearanceSettings.codeEditor.connectionMode.proxy')}</option>
      <option value="direct">{t('appearanceSettings.codeEditor.connectionMode.direct')}</option>
    </select>
  </div>
</div>;
```

**Step 3: Wire up props in Settings.tsx**

In `src/features/settings/components/Settings.tsx`, find where `useCodeEditorSettings()` is called (around line 16 import, usage around line 50-60). Note: the connection mode uses its own localStorage key, separate from the code editor hook. Add local state in the Settings component:

```typescript
const [editorConnectionMode, setEditorConnectionModeState] = useState(
  () => localStorage.getItem('editorConnectionMode') || 'proxy'
);
const setEditorConnectionMode = (mode: string) => {
  setEditorConnectionModeState(mode);
  localStorage.setItem('editorConnectionMode', mode);
  window.dispatchEvent(new CustomEvent('editorConnectionModeChanged', { detail: mode }));
};
```

Then pass to AppearanceTab (after line 370):

```tsx
<AppearanceTab
  // ... existing props ...
  editorConnectionMode={editorConnectionMode}
  setEditorConnectionMode={setEditorConnectionMode}
/>
```

**Step 4: Verify**

Run: `npm run typecheck && npm run lint`
Expected: PASS

**Step 5: Commit**

```bash
git add src/features/settings/components/AppearanceTab.tsx src/features/settings/components/Settings.tsx
git commit -m "feat: add editor connection mode setting to AppearanceTab"
```

---

### Task 4: Implement connection mode in EditorPanel

**Files:**

- Modify: `src/features/chat/components/EditorPanel.tsx:12-16` (imports)
- Modify: `src/features/chat/components/EditorPanel.tsx:38-44` (state declarations)
- Modify: `src/features/chat/components/EditorPanel.tsx:46-74` (ensureEditor callback — store port)
- Modify: `src/features/chat/components/EditorPanel.tsx:100-116` (theme sync — handle cross-origin reload)
- Modify: `src/features/chat/components/EditorPanel.tsx:120-124` (iframe URL construction)
- Modify: `src/features/chat/components/EditorPanel.tsx:287-294` (iframe element — add key prop)

**Step 1: Add state for port and connection mode**

After existing state declarations (line 43), add:

```typescript
const [editorPort, setEditorPort] = useState<number | null>(null);
const [connectionMode, setConnectionMode] = useState(
  () => localStorage.getItem('editorConnectionMode') || 'proxy'
);
const [iframeKey, setIframeKey] = useState(0);
```

**Step 2: Listen for connection mode changes**

Add a useEffect to listen for the custom event and storage changes:

```typescript
useEffect(() => {
  const handleModeChange = (e: Event) => {
    const mode = (e as CustomEvent).detail as string;
    setConnectionMode(mode);
    setIframeKey((k) => k + 1); // Force iframe remount
  };
  const handleStorage = (e: StorageEvent) => {
    if (e.key === 'editorConnectionMode' && e.newValue) {
      setConnectionMode(e.newValue);
      setIframeKey((k) => k + 1);
    }
  };
  window.addEventListener('editorConnectionModeChanged', handleModeChange);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener('editorConnectionModeChanged', handleModeChange);
    window.removeEventListener('storage', handleStorage);
  };
}, []);
```

**Step 3: Store port from ensureEditor response**

In the `ensureEditor` callback, after `res.ok` check (around line 66), parse and store the port:

```typescript
const data = (await res.json()) as { port: number };
setEditorPort(data.port);
setStatus('ready');
```

Note: the current code doesn't parse the response body on success (line 68 just calls `setStatus('ready')`). We need to add the JSON parsing.

**Step 4: Update iframe URL construction**

Replace lines 121-124:

```typescript
const editorUrl =
  status === 'ready' && workspacePath
    ? connectionMode === 'direct' && editorPort
      ? `http://127.0.0.1:${editorPort}/?folder=${encodeURIComponent(workspacePath)}`
      : `/api/editor/proxy/?folder=${encodeURIComponent(workspacePath)}`
    : null;
```

**Step 5: Handle cross-origin theme reload**

In the theme sync useEffect (lines 100-116), replace the `contentWindow.location.reload()` with iframe key bump, since in direct mode the iframe is cross-origin:

```typescript
useEffect(() => {
  if (status !== 'ready') return;
  void authenticatedFetch('/api/editor/theme', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ isDark: isDarkMode }),
  }).then(() => {
    if (themeSyncedRef.current) {
      setIframeKey((k) => k + 1); // Works for both proxy and direct mode
    }
    themeSyncedRef.current = true;
  });
}, [isDarkMode, status]);
```

**Step 6: Add key prop to iframe**

Update the iframe element to include `key`:

```tsx
{
  editorUrl && (
    <iframe
      key={iframeKey}
      ref={iframeRef}
      src={editorUrl}
      className={`w-full h-full border-0${isResizing && !isFullscreen ? ' pointer-events-none' : ''}`}
      title="VS Code Editor"
      allow="clipboard-read; clipboard-write"
    />
  );
}
```

**Step 7: Verify**

Run: `npm run typecheck && npm run lint`
Expected: PASS

**Step 8: Commit**

```bash
git add src/features/chat/components/EditorPanel.tsx
git commit -m "feat: implement proxy/direct connection mode switching in EditorPanel"
```

---

### Task 5: Add quick toggle button to EditorPanel toolbar

**Files:**

- Modify: `src/features/chat/components/EditorPanel.tsx:12` (imports — add Lucide icons)
- Modify: `src/features/chat/components/EditorPanel.tsx:157-173` (toolbar buttons area — add toggle)

**Step 1: Add Lucide imports**

Add to imports at top of file:

```typescript
import { Cable, Zap } from 'lucide-react';
```

**Step 2: Add the toggle button**

In the toolbar `<div className="flex items-center gap-1">` (line 157), insert before the "Open in new tab" button (line 159):

```tsx
{
  /* Connection mode toggle */
}
{
  status === 'ready' && (
    <button
      onClick={() => {
        const newMode = connectionMode === 'proxy' ? 'direct' : 'proxy';
        setConnectionMode(newMode);
        localStorage.setItem('editorConnectionMode', newMode);
        window.dispatchEvent(new CustomEvent('editorConnectionModeChanged', { detail: newMode }));
        setIframeKey((k) => k + 1);
      }}
      className="p-1 rounded hover:bg-gray-700 text-gray-400 hover:text-gray-200 transition-colors"
      title={
        connectionMode === 'direct'
          ? 'Direct mode (click for proxy)'
          : 'Proxy mode (click for direct)'
      }
    >
      {connectionMode === 'direct' ? (
        <Zap className="w-4 h-4 text-yellow-400" />
      ) : (
        <Cable className="w-4 h-4" />
      )}
    </button>
  );
}
```

**Step 3: Verify**

Run: `npm run typecheck && npm run lint`
Expected: PASS

**Step 4: Commit**

```bash
git add src/features/chat/components/EditorPanel.tsx
git commit -m "feat: add connection mode quick toggle to editor toolbar"
```

---

### Task 6: Final verification

**Step 1: Run full checks**

Run: `npm run check`
Expected: typecheck + lint + format all PASS

**Step 2: Fix any issues**

If format check fails, run: `npm run format`
If lint warnings, run: `npm run lint:fix`

**Step 3: Manual testing checklist**

Start the dev server (`npm run dev`) and verify:

1. Open Settings → Appearance → Code Editor section → "Connection Mode" dropdown visible
2. Default is "Proxy"
3. Switch to "Direct" → dropdown updates
4. Open the editor panel → iframe loads via `http://127.0.0.1:PORT/?folder=...`
5. Toolbar shows yellow Zap icon (direct mode indicator)
6. Click Zap icon → switches to Cable icon (proxy mode), iframe reloads via `/api/editor/proxy/...`
7. Theme toggle still works in both modes (iframe reloads to apply theme)
8. Close and reopen editor → connection mode persists from localStorage

**Step 4: Final commit if any fixes were needed**

```bash
npm run check
git add -A
git commit -m "fix: address lint/format issues from editor connection mode feature"
```
