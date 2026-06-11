---
kind: spec
status: accepted
owner: dingfei
created: 2026-02-01
updated: 2026-02-09
archived_from: docs/BUGFIX-INVESTIGATION.md
---

# Bug Investigation Report: localStorage Quota & Token-Usage API 404

## Overview

This document investigates two related issues in Claude Code UI:
1. **localStorage quota exceeded** - repeated console errors
2. **Token-usage API 404** - malformed URL causing 404 errors

---

## Issue 1: localStorage Quota Exceeded

### Symptoms
- Console repeatedly shows: `localStorage quota exceeded, clearing old data Error`
- May cause UI lag or data loss

### Root Cause Analysis

**Location**: `src/components/ChatInterface.jsx` (lines 167-232)

The `safeLocalStorage` utility attempts to handle quota errors, but has several issues:

#### Problem 1: Ineffective Cleanup Strategy
```javascript
// Current logic in setItem:
const chatKeys = keys.filter(k => k.startsWith('chat_messages_')).sort();
// Remove oldest chat data first, keeping only the 3 most recent projects
if (chatKeys.length > 3) {
  chatKeys.slice(0, chatKeys.length - 3).forEach(k => {
    localStorage.removeItem(k);
  });
}
```

**Issue**: The `.sort()` without a comparator sorts alphabetically by key name, NOT by age/timestamp. This means "oldest" is determined alphabetically, not chronologically.

#### Problem 2: No Proactive Size Management
The code only cleans up **after** the quota is exceeded, causing the error to appear repeatedly. There's no proactive monitoring of storage usage.

#### Problem 3: Large Data Being Stored
Chat messages are persisted too aggressively:
```javascript
// Lines ~2900-2910 in ChatInterface.jsx
useEffect(() => {
  if (selectedProject && chatMessages.length > 0) {
    // Limit to last 50 messages in localStorage to prevent storage bloat
    const messagesToStore = chatMessages.length > 50
      ? chatMessages.slice(-50)
      : chatMessages;
    safeLocalStorage.setItem(`chat_messages_${selectedProject.name}`, JSON.stringify(messagesToStore));
  }
}, [chatMessages, selectedProject]);
```

While this limits to 50 messages, the messages themselves can be large (containing full code blocks, tool outputs, etc.).

#### Problem 4: Command History Accumulation
Command history is stored per-project without size limits:
```javascript
// Lines ~2800-2830
const historyKey = `command_history_${selectedProject.name}`;
safeLocalStorage.setItem(historyKey, JSON.stringify(parsedHistory));
```

### Data Stored in localStorage

| Key Pattern | Description | Size Risk |
|------------|-------------|-----------|
| `chat_messages_{projectName}` | Chat message history | **HIGH** - can contain large code blocks |
| `draft_input_{projectName}` | Unsent message drafts | Low |
| `command_history_{projectName}` | Slash command usage counts | Low |
| `claude-settings` | Tool permissions, settings | Low |
| `cursor-tools-settings` | Cursor provider settings | Low |
| `codex-settings` | Codex provider settings | Low |
| `theme` | Dark/light mode | Minimal |
| `userLanguage` | i18n language preference | Minimal |
| `auth-token` | Authentication token | Minimal |

### Recommended Fix

1. **Add size-based cleanup**: Monitor total storage usage and proactively clean when approaching limit
2. **Sort by timestamp**: Store creation timestamp with each entry and sort by actual age
3. **Reduce message storage**: Limit message content size or store only message IDs
4. **Add storage quota monitoring**: Check usage before writing

---

## Issue 2: Token-Usage API 404 Error

### Symptoms
- Request to `/api/projects/.../token-usage` returns 404 Not Found
- URL appears malformed: `1317gai/projects/~-wadd/token=usasp=[]`

### Root Cause Analysis

**Frontend Location**: `src/components/ChatInterface.jsx` (around line 1950)

```javascript
const fetchInitialTokenUsage = async () => {
  try {
    const url = `/api/projects/${selectedProject.name}/sessions/${selectedSession.id}/token-usage`;
    const response = await authenticatedFetch(url);
    // ...
  }
};
```

**Backend Location**: `server/index.js`

```javascript
app.get('/api/projects/:projectName/sessions/:sessionId/token-usage', authenticateToken, async (req, res) => {
  const { projectName, sessionId } = req.params;
  // ...
});
```

#### Problem 1: Missing URL Encoding

The `selectedProject.name` is used directly in the URL without `encodeURIComponent()`.

Project names are derived from file paths (e.g., `/Users/john/my-project` becomes `-Users-john-my-project`), which may contain:
- Tilde (`~`) for home directory shortcuts
- Dashes that could conflict with path separators
- Unicode characters
- Special characters that need URL encoding

#### Problem 2: Inconsistent Encoding/Decoding

The backend's `extractProjectDirectory()` function decodes project names using simple dash replacement:
```javascript
// Fallback in extractProjectDirectory (server/projects.js line 294)
extractedPath = projectName.replace(/-/g, '/');
```

But this doesn't handle URL encoding, so a URL-encoded project name might be double-decoded or not decoded at all.

#### Problem 3: The Garbled URL Mystery

The example URL `1317gai/projects/~-wadd/token=usasp=[]` suggests:
- The URL might be getting corrupted by client-side code
- There may be character encoding issues
- Special characters like `~` are not being handled correctly

### How Project Names Work

1. **Project path**: `/Users/dingfei/my-project`
2. **Encoded name (in .claude/projects/)**: `-Users-dingfei-my-project`
3. **URL construction**: Should be `/api/projects/-Users-dingfei-my-project/sessions/xxx/token-usage`
4. **URL with encoding**: `/api/projects/%2DUsers%2Ddingfei%2Dmy-project/sessions/xxx/token-usage`

### Recommended Fix

1. **Frontend**: Always use `encodeURIComponent()` for project names in URLs
2. **Backend**: Use `decodeURIComponent()` on the projectName parameter
3. **Validation**: Add validation to reject malformed project names early

---

## Implementation Plan

### Phase 1: Fix localStorage Quota Issue

1. Create a new `storageManager.js` utility with:
   - Storage usage monitoring
   - Proactive cleanup with proper age-based sorting
   - Size estimation before writes
   - Configurable limits

2. Update `ChatInterface.jsx` to use the new utility

3. Add storage usage indicator to settings (optional)

### Phase 2: Fix Token-Usage API 404

1. Update frontend URL construction:
   ```javascript
   const url = `/api/projects/${encodeURIComponent(selectedProject.name)}/sessions/${encodeURIComponent(selectedSession.id)}/token-usage`;
   ```

2. Update backend route handler:
   ```javascript
   const projectName = decodeURIComponent(req.params.projectName);
   const sessionId = decodeURIComponent(req.params.sessionId);
   ```

3. Add validation middleware for project name format

### Phase 3: Testing

1. Test localStorage with large chat histories
2. Test token-usage API with various project name formats
3. Test edge cases: paths with ~, unicode characters, spaces

---

## Files to Modify

| File | Changes |
|------|---------|
| `src/components/ChatInterface.jsx` | Update localStorage usage, URL encoding |
| `src/utils/storageManager.js` | **NEW** - Storage management utility |
| `server/index.js` | Update route handlers with URL decoding |
| `server/projects.js` | Improve project name handling |

---

## Risk Assessment

| Fix | Risk Level | Notes |
|-----|------------|-------|
| localStorage cleanup | Low | Improves stability, backwards compatible |
| URL encoding | Medium | Requires coordinated frontend/backend changes |
| Project name validation | Low | Additional safety layer |

---

## Next Steps

1. Implement localStorage fix first (lower risk)
2. Test thoroughly with multiple projects
3. Implement URL encoding fix
4. Run full E2E tests
5. Create PR for review
