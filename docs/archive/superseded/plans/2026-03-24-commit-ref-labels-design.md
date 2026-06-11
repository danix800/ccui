---
kind: plan
status: done
owner: dingfei
created: 2026-03-24
updated: 2026-03-24
archived_from: docs/plans/2026-03-24-commit-ref-labels-design.md
---

# Commit Ref Labels in Git History

## Summary

Add VS Code-style colored badges to commits in the Source Control History view, showing branch pointers, tags, HEAD, and remote tracking refs. Currently the history only shows hash, message, author, and date — no ref decorations.

## Decisions

- **Visual style**: VS Code-style compact colored badges (not plain text)
- **Colors**: HEAD = orange, local branch = green, tag = yellow, remote = blue
- **Placement**: Between commit message and short hash, inline
- **Data source**: git log `%D` format specifier (ref names without parentheses)

## Architecture

```
Backend (server/routes/git/commits.ts):
  git log --pretty=format:'%H|%an|%ae|%ad|%s|%D' --date=relative
  → Parse %D into RefInfo[] per commit
  → Return refs[] in API response

Frontend (CommitHistoryItem.tsx):
  commit.refs?.map(ref => <Badge type={ref.type} name={ref.name} />)
```

### RefInfo Type

```typescript
interface RefInfo {
  type: 'head' | 'branch' | 'remote' | 'tag';
  name: string; // e.g. "main", "origin/main", "v1.0"
}
```

### Parsing Logic

`%D` outputs like: `HEAD -> main, origin/main, tag: v1.0`

- `HEAD -> X` → two refs: `{ type: 'head', name: 'HEAD' }` + `{ type: 'branch', name: 'X' }`
- `origin/X` → `{ type: 'remote', name: 'origin/X' }`
- `tag: X` → `{ type: 'tag', name: 'X' }`
- Other → `{ type: 'branch', name: 'X' }`

### Badge Styles (Tailwind)

| Type   | Color  | Classes                                                 |
| ------ | ------ | ------------------------------------------------------- |
| HEAD   | Orange | `bg-orange-500/20 text-orange-400 border-orange-500/30` |
| Branch | Green  | `bg-green-500/20 text-green-400 border-green-500/30`    |
| Tag    | Yellow | `bg-yellow-500/20 text-yellow-400 border-yellow-500/30` |
| Remote | Blue   | `bg-blue-500/20 text-blue-400 border-blue-500/30`       |

Common: `text-xs px-1.5 py-0.5 rounded border font-mono inline-flex items-center gap-1`

## Files to Modify

| File                                                | Change                                 |
| --------------------------------------------------- | -------------------------------------- |
| `server/routes/git/commits.ts`                      | Add `%D` to git log format, parse refs |
| `src/components/git/GitHistoryView.tsx`             | Add `refs` field to `Commit` interface |
| `src/features/git/components/CommitHistoryItem.tsx` | Render ref badges                      |

## Details

- Empty `%D` (most commits) → `refs: []`, no badges rendered
- Refs are trimmed and deduplicated
- No new dependencies needed
- Performance: `%D` adds negligible overhead to git log
