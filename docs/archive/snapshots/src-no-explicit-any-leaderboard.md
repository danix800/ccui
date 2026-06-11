---
kind: spec
status: accepted
owner: dingfei
created: 2026-02-26
updated: 2026-02-26
archived_from: src/no-explicit-any-leaderboard.md
---

# `@typescript-eslint/no-explicit-any` Leaderboard (src/)

This file tracks the worst offenders for `@typescript-eslint/no-explicit-any` warnings in `src/`.

Reproduce:

```bash
npx eslint src --format json --max-warnings 99999 > /tmp/eslint-src.json
node -e "const fs=require('fs');const r=JSON.parse(fs.readFileSync('/tmp/eslint-src.json','utf8'));const msgs=r.flatMap(f=>(f.messages||[]).map(m=>({...m,file:f.filePath})));const any=msgs.filter(m=>m.ruleId==='@typescript-eslint/no-explicit-any');console.log('total',any.length);const by={};for(const m of any){by[m.file]=(by[m.file]||0)+1;}const top=Object.entries(by).sort((a,b)=>b[1]-a[1]).slice(0,20);for(const [f,c] of top){console.log(c,f.replace(process.cwd()+'/', ''));}"
```

## Snapshot (2026-02-26 12:52:28)

Total warnings: **387**

| Warnings | File                                                      |
| -------: | --------------------------------------------------------- |
|       16 | `src/components/ProjectWizard/WorkspaceConfiguration.tsx` |
|       15 | `src/components/ProjectWizard/FolderBrowserModal.tsx`     |
|       12 | `src/AppContent.tsx`                                      |
|       12 | `src/components/Sidebar.tsx`                              |
|       12 | `src/components/SplitSessionView.tsx`                     |
|       12 | `src/features/chat/hooks/useSessionLoader.ts`             |
|       11 | `src/components/MainContent.tsx`                          |
|       11 | `src/features/taskmaster/components/PRDEditorHeader.tsx`  |
|       10 | `src/features/chat/components/ChatInput/index.tsx`        |
|       10 | `src/handlers/messageHandlers/contractEventHandler.ts`    |
|        9 | `src/features/settings/components/McpServerFormModal.tsx` |
|        8 | `src/components/ContentPanels.tsx`                        |
|        8 | `src/components/ProjectWizard/ConfirmationStep.tsx`       |
|        8 | `src/hooks/usePathSuggestions.ts`                         |
|        7 | `src/components/split-view/SessionPanel.tsx`              |
|        7 | `src/features/chat/hooks/useAppWebSocket.ts`              |
|        7 | `src/features/shared/utils/validators.ts`                 |
|        7 | `src/features/taskmaster/hooks/useTaskOperations.ts`      |
|        7 | `src/hooks/usePermissions.ts`                             |
