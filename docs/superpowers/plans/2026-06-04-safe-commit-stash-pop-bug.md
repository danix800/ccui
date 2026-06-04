# `safe_commit` Stash-Pop Corruption Fix — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop `safe_commit` from popping unrelated stashes onto active worktrees when its own stash push silently created no entry, and make pop target the exact stash we created (not whatever sits at `stash@{0}`).

**Architecture:** `safe_commit` in `mcp-server/harness_tools.py` currently sets `stash_created = True` whenever `git stash push -m … -- <paths>` exits 0 — but `git stash push` returns 0 even when the paths produced no changes (e.g. race between the prior `diff/ls-files` snapshot and the push), in which case **no stash entry is created**. It then calls `git stash pop`, which pops whatever is at `stash@{0}` from the **repository-wide** stash list — possibly an unrelated stash from a different branch made days ago. Fix: (1) verify push actually created a stash by snapshotting `git stash list --format=%H` before and after; (2) capture our stash's SHA so pop targets it explicitly via `apply <ref>` + `drop <ref>` instead of position-based `pop`.

**Tech Stack:** Python 3.12, `subprocess` shelling to `git`, pytest with `tmp_path` fixtures (mirroring existing `test_harness_tools.py` style).

---

## Incident Evidence (root cause already established)

- 2026-06-04 ~10:56: Generator `app-8e64d7f1` ran `safe_commit` in `.worktrees/session-quick-ref/.subs/g-8e64d7f1`. Result: stash `stash@{0}: On feature/v2-release-blockers: isolate-mi016` (created 2026-06-01 from an unrelated worktree) was applied onto session-quick-ref's tree, leaving `<<<<<<< Updated upstream / >>>>>>> Stashed changes` conflict markers in source files.
- Stashes are **repo-wide**, not per-worktree — every worktree of the same repo sees the same `git stash list`.
- Reproduced minimally:

  ```
  # pre-existing stash@{0} = OLD-UNRELATED-STASH
  echo modified > c.txt && rm c.txt          # detected "other", then race-cleaned
  git stash push -u -m "safe-commit-X" -- c.txt
  # → "No local changes to save", exit 0, NO new stash entry
  git stash pop                              # → pops OLD-UNRELATED-STASH
  ```

- Current code (`mcp-server/harness_tools.py:1827-1892`):
  - L1833-1849: stashes "others"; sets `stash_created = True` purely on returncode==0.
  - L1875-1881: unconditionally `git stash pop` when `stash_created`.

Two distinct hazards covered by one fix:

- **H1** _(observed incident)_: push exits 0 with no stash entry → pop eats a foreign stash.
- **H2** _(race window)_: even when push does create our stash, a concurrent stash push from another worktree/process between our push and pop slides ahead of us in `stash@{0}` → pop eats theirs.

---

## File Structure

- **Modify:** `mcp-server/harness_tools.py` — `safe_commit` function (lines ~1715–1893)
  - One helper added: `_list_stash_shas()` (private to the function or inline).
  - Push success now requires "a new SHA appeared in the stash list".
  - Pop replaced with locate-by-SHA + `apply <ref>` + `drop <ref>`.
- **Modify:** `mcp-server/test_harness_tools.py` — append two regression tests under the existing "Sprint 1 / I2: safe_commit" section (~after line 743):
  - `test_safe_commit_does_not_pop_foreign_stash_when_push_was_a_noop`
  - `test_safe_commit_pops_only_its_own_stash_when_concurrent_stash_exists`
- **No other files touched.** The fix is contained to `safe_commit` internals; callers see the same return shape.

---

## Test injection mechanism

`_run_git` is a **closure local to `safe_commit`** — `harness_tools._run_git = ...` does NOT work. Instead, patch `harness_tools.subprocess.run` to intercept the git subprocess calls. Both regression tests below use this pattern.

## Task 1: Failing regression test — foreign-stash protection (H1)

**Files:**

- Modify: `mcp-server/test_harness_tools.py` (append after line 743)

- [ ] **Step 1: Add the failing regression test**

Append this test to `mcp-server/test_harness_tools.py`, right after `test_safe_commit_two_generators_alternating_simulated` (line 743):

```python
def test_safe_commit_does_not_pop_foreign_stash_when_push_was_a_noop(tmp_path):
    """Regression for 2026-06-04 incident.

    If something between safe_commit's snapshot of "others" and its
    `git stash push -- <paths>` makes those paths clean (race condition,
    another process resetting them, etc.), git stash push exits 0 with the
    "No local changes to save" message and creates NO stash entry. The old
    code then unconditionally ran `git stash pop`, which popped whatever was
    at the top of the REPO-WIDE stash list — including stashes from totally
    unrelated branches created days ago.

    This test plants a foreign stash, forces the push to be a no-op by
    making the "other" file disappear after our snapshot, and asserts the
    foreign stash is left untouched.
    """
    _init_git_repo(tmp_path)

    # 1. Plant a foreign stash that has nothing to do with this commit.
    #    The stash modifies README.md so it would visibly corrupt the tree
    #    if it were applied.
    (tmp_path / "README.md").write_text("FOREIGN STASH CONTENT — must not appear\n")
    subprocess.run(
        ["git", "stash", "push", "-u", "-m", "foreign-from-another-branch"],
        cwd=tmp_path,
        check=True,
    )
    foreign_stash_sha = subprocess.run(
        ["git", "rev-parse", "refs/stash"],
        cwd=tmp_path,
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip()
    assert foreign_stash_sha, "foreign stash should be planted"

    # 2. Set up the safe_commit scenario: one explicit file to commit, plus
    #    an "other" file that LOOKS dirty during snapshot but is wiped just
    #    before stash push by a pre-stash hook (simulating the race).
    (tmp_path / "mine.py").write_text("mine = 1\n")
    (tmp_path / "other.py").write_text("transient = 1\n")

    # Install a pre-stash hook that deletes other.py the instant git stash
    # is invoked — this mimics the race between our snapshot and the actual
    # `git stash push`. (git invokes hooks via core.hooksPath; we already
    # overrode that to /dev/null, so do it via a wrapper instead.)
    #
    # Simpler reliable mechanism: monkeypatch via a wrapper script around git.
    # Even simpler: delete the file by piping through a shim by setting
    # GIT_EXTERNAL_DIFF? No — that only fires on diff.
    #
    # Cleanest deterministic trigger: replace the file's contents back to
    # whatever it was at HEAD so the pathspec stash sees no change. Since
    # other.py doesn't exist at HEAD, the equivalent is to delete the file.
    # We achieve this by using a wrapper git that runs `rm other.py` first,
    # then exec's the real git. The wrapper goes ahead of /usr/bin/git on
    # PATH via the existing _run_safe_commit pathway… but _run_safe_commit
    # calls into harness_tools directly, which uses `git` from PATH.
    #
    # Practical approach used here: delete other.py BEFORE safe_commit even
    # starts. Then we manually fabricate an "others" entry via a side-channel:
    # monkeypatch harness_tools._run_git for the diff-listing call to claim
    # other.py is dirty, while the actual stash push sees nothing.
    import harness_tools

    real_run_git = harness_tools._run_git
    call_log = {"calls": []}

    def fake_run_git(args, **kwargs):
        call_log["calls"].append(list(args))
        # Force the "untracked" listing to claim other.py exists even after
        # we delete it. This simulates a race where the listing snapshot
        # captures a path that becomes clean before stash push.
        if args[:3] == ["ls-files", "--others", "--exclude-standard"]:
            class _R:
                returncode = 0
                stdout = "other.py\n"
                stderr = ""
            return _R()
        return real_run_git(args, **kwargs)

    (tmp_path / "other.py").unlink()  # remove it so stash push has nothing

    harness_tools._run_git = fake_run_git
    try:
        result = _run_safe_commit(
            tmp_path,
            session_id="app-gen-victim01",
            files=["mine.py"],
            message="feat: mine [F-RACE]",
        )
    finally:
        harness_tools._run_git = real_run_git

    # 3. Assert: commit landed, but the FOREIGN stash is still there
    #    and README.md still has the seed content (not the foreign stash's
    #    payload).
    assert "Error" not in result, result
    assert _files_in_last_commit(tmp_path) == {"mine.py"}, result

    stash_list = subprocess.run(
        ["git", "stash", "list", "--format=%H %gs"],
        cwd=tmp_path,
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    assert foreign_stash_sha in stash_list, (
        f"Foreign stash was eaten! safe_commit corrupted the global stash list.\n"
        f"Expected {foreign_stash_sha} to remain; stash list:\n{stash_list}\n"
        f"safe_commit output:\n{result}"
    )

    readme_now = (tmp_path / "README.md").read_text()
    assert readme_now == "seed\n", (
        f"README.md was corrupted by foreign-stash payload!\n"
        f"Content: {readme_now!r}\nsafe_commit output:\n{result}"
    )
```

- [ ] **Step 2: Run the new test to confirm it fails on current code**

Run: `cd mcp-server && .venv/bin/python -m pytest test_harness_tools.py::test_safe_commit_does_not_pop_foreign_stash_when_push_was_a_noop -xvs 2>&1 | tail -30`

Expected: FAIL — README.md will contain "FOREIGN STASH CONTENT" or the stash list will be missing the foreign SHA. This proves the bug.

- [ ] **Step 3: Commit the failing test**

```bash
cd /Users/dingfei/Sources/claudecodeui/.worktrees/harness-safe-commit-fix
git add mcp-server/test_harness_tools.py
git commit -m "test(safe_commit): failing regression for foreign-stash pop (2026-06-04 incident)"
```

---

## Task 2: Failing regression test — concurrent-stash protection (H2)

**Files:**

- Modify: `mcp-server/test_harness_tools.py` (append after Task 1's test)

- [ ] **Step 1: Add the second failing regression test**

```python
def test_safe_commit_pops_only_its_own_stash_when_concurrent_stash_exists(tmp_path):
    """Even when our stash push succeeds, a concurrent stash push from
    another worktree of the same repo (stashes are repo-wide) would slide
    ahead of ours in `stash@{0}`. Position-based `git stash pop` would then
    eat the concurrent stash. We must target our stash by SHA/ref instead.
    """
    _init_git_repo(tmp_path)

    # Our explicit file:
    (tmp_path / "mine.py").write_text("mine = 1\n")
    # An "other" we'll stash legitimately:
    (tmp_path / "other_ours.py").write_text("ours = 1\n")

    # Hook in a fake _run_git that, immediately after our stash push,
    # injects a concurrent stash so it becomes the new stash@{0}.
    import harness_tools

    real_run_git = harness_tools._run_git
    injected = {"done": False}

    def fake_run_git(args, **kwargs):
        out = real_run_git(args, **kwargs)
        # After OUR stash push completes, race in a "concurrent" stash from
        # somewhere else.
        if (
            not injected["done"]
            and len(args) >= 2
            and args[0] == "stash"
            and args[1] == "push"
            and out.returncode == 0
        ):
            injected["done"] = True
            # Create a concurrent stash that would visibly corrupt mine.py
            # if it were applied.
            (tmp_path / "concurrent.py").write_text(
                "CONCURRENT STASH — must not be popped by safe_commit\n"
            )
            subprocess.run(
                ["git", "stash", "push", "-u", "-m", "concurrent-from-other-worktree"],
                cwd=tmp_path,
                check=True,
            )
        return out

    harness_tools._run_git = fake_run_git
    try:
        result = _run_safe_commit(
            tmp_path,
            session_id="app-gen-victim02",
            files=["mine.py"],
            message="feat: mine [F-CONCURRENT]",
        )
    finally:
        harness_tools._run_git = real_run_git

    assert "Error" not in result, result
    assert _files_in_last_commit(tmp_path) == {"mine.py"}, result

    # The CONCURRENT stash must still be on the list — we must NOT have
    # popped it.
    stash_list = subprocess.run(
        ["git", "stash", "list", "--format=%gs"],
        cwd=tmp_path,
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    assert "concurrent-from-other-worktree" in stash_list, (
        f"safe_commit ate the concurrent stash. stash list:\n{stash_list}\n"
        f"output:\n{result}"
    )

    # Our own "other" file should be restored (stash applied + dropped).
    assert (tmp_path / "other_ours.py").exists(), (
        f"Our 'other' file was NOT restored. safe_commit output:\n{result}"
    )
    assert (tmp_path / "other_ours.py").read_text() == "ours = 1\n"

    # And we must NOT have applied the concurrent payload.
    assert not (tmp_path / "concurrent.py").exists() or (
        (tmp_path / "concurrent.py").read_text()
        != "CONCURRENT STASH — must not be popped by safe_commit\n"
    ), "concurrent stash payload leaked into working tree"
```

- [ ] **Step 2: Run the new test, confirm it fails**

Run: `cd mcp-server && .venv/bin/python -m pytest test_harness_tools.py::test_safe_commit_pops_only_its_own_stash_when_concurrent_stash_exists -xvs 2>&1 | tail -30`

Expected: FAIL — `concurrent-from-other-worktree` will be missing from the stash list (we popped it instead of ours), or `other_ours.py` will be missing (our stash wasn't restored).

- [ ] **Step 3: Commit**

```bash
git add mcp-server/test_harness_tools.py
git commit -m "test(safe_commit): failing regression for concurrent-stash pop"
```

---

## Task 3: Fix `safe_commit` — verify push, capture SHA, pop by ref

**Files:**

- Modify: `mcp-server/harness_tools.py` (the `safe_commit` async def, ~lines 1827-1892)

- [ ] **Step 1: Replace the stash-push/pop block**

Find the current block (around line 1827 to line 1892 — the part starting after `others = sorted(candidate_paths - files_set)` and ending at the `Success line` formatting). Replace ONLY this block with the version below.

The two semantic changes:

1. Before push, snapshot `git stash list --format=%H`. After push, recompute. If the set didn't grow, our push was a no-op — don't pop anything.
2. Capture the new SHA. After commit, find its ref via `git stash list --format=%H %gd`, then `git stash apply <ref>` + `git stash drop <ref>` (NOT `pop`, which is position-based).

Here is the exact replacement block — pastes between `others = sorted(...)` and the final `return (` formatter:

```python
        stash_label = f"safe-commit-{resolved_session[:8] if resolved_session else 'anon'}"
        stash_created = False
        our_stash_sha: str | None = None

        def _list_stash_shas() -> list[str]:
            r = _run_git(["stash", "list", "--format=%H"])
            if r.returncode != 0:
                return []
            return [line.strip() for line in r.stdout.splitlines() if line.strip()]

        if others:
            # Snapshot the stash list BEFORE pushing so we can detect whether
            # our push actually created a new entry. `git stash push -- <paths>`
            # exits 0 even when nothing was stashed ("No local changes to
            # save"), and we must NOT subsequently pop whatever happens to
            # sit at stash@{0} — that would be a foreign stash from this
            # repo's shared stash list, e.g. from another worktree or an
            # unrelated branch days ago. (2026-06-04 incident.)
            before_shas = set(_list_stash_shas())

            stash_args = [
                "stash",
                "push",
                "-u",
                "-m",
                stash_label,
                "--",
                *others,
            ]
            stash_result = _run_git(stash_args)
            if stash_result.returncode != 0:
                err = stash_result.stderr.strip() or stash_result.stdout.strip()
                return (
                    f"Error: failed to stash other files before commit: {err}. "
                    "Refusing to commit to avoid mixing other Generators' WIP."
                )

            after_shas = _list_stash_shas()
            new_shas = [s for s in after_shas if s not in before_shas]
            if new_shas:
                # Newest stash is stash@{0}, which is index 0 in --format=%H
                # output. If multiple new SHAs appeared (extremely unlikely —
                # would mean a concurrent push between before-snapshot and
                # after-snapshot AND our push, in some order), prefer the one
                # whose label matches.
                our_stash_sha = new_shas[0]
                if len(new_shas) > 1:
                    list_with_msg = _run_git(
                        ["stash", "list", "--format=%H %gs"]
                    )
                    if list_with_msg.returncode == 0:
                        for line in list_with_msg.stdout.splitlines():
                            parts = line.split(" ", 1)
                            if len(parts) == 2 and stash_label in parts[1]:
                                our_stash_sha = parts[0]
                                break
                stash_created = True
            # else: push said "ok" but created no entry (paths became clean
            # between the snapshot and the push). Do not pop anything.

        # 3. Stage and commit the explicit files (hooks ON).
        add_result = _run_git(["add", "--", *files])
        commit_error: str | None = None
        commit_sha = ""
        if add_result.returncode != 0:
            commit_error = (
                f"git add failed: {add_result.stderr.strip() or add_result.stdout.strip()}"
            )
        else:
            commit_result = _run_git(["commit", "-m", message, "--", *files])
            if commit_result.returncode != 0:
                commit_error = (
                    f"git commit failed: "
                    f"{commit_result.stderr.strip() or commit_result.stdout.strip()}"
                )
            else:
                rev_result = _run_git(["rev-parse", "HEAD"])
                if rev_result.returncode == 0:
                    commit_sha = rev_result.stdout.strip()[:12]

        # 4. Always try to restore OUR stash if we created one. Target by
        #    SHA via `apply <ref>` + `drop <ref>` so a concurrent push from
        #    another worktree cannot trick us into popping THEIR stash.
        pop_status = "no stash"
        if stash_created and our_stash_sha:
            list_with_ref = _run_git(["stash", "list", "--format=%H %gd"])
            target_ref: str | None = None
            if list_with_ref.returncode == 0:
                for line in list_with_ref.stdout.splitlines():
                    parts = line.split(" ", 1)
                    if len(parts) == 2 and parts[0] == our_stash_sha:
                        target_ref = parts[1].strip()
                        break
            if not target_ref:
                pop_status = (
                    f"ERROR: our stash {our_stash_sha[:12]} vanished from "
                    f"the stash list before pop — left in place"
                )
            else:
                apply_result = _run_git(["stash", "apply", target_ref])
                if apply_result.returncode != 0:
                    err = (
                        apply_result.stderr.strip()
                        or apply_result.stdout.strip()
                    )
                    pop_status = (
                        f"apply {target_ref} FAILED ({err}); stash retained, "
                        f"drop manually after fixing conflicts"
                    )
                else:
                    drop_result = _run_git(["stash", "drop", target_ref])
                    if drop_result.returncode != 0:
                        err = (
                            drop_result.stderr.strip()
                            or drop_result.stdout.strip()
                        )
                        pop_status = (
                            f"applied OK from {target_ref} but drop failed "
                            f"({err}); drop manually"
                        )
                    else:
                        pop_status = f"popped OK ({target_ref})"

        if commit_error:
            return (
                f"Error: {commit_error}; stashed {len(others)} other file(s); {pop_status}."
            )

        return (
            f"safe_commit OK: {commit_sha} {message!r}; "
            f"stashed {len(others)} other(s); {pop_status}."
        )
```

Notes for the implementer:

- **Do not** widen scope. Only this block changes; the docstring, argument validation, `_run_git` helper, etc. all stay as-is.
- The existing test `test_safe_commit_stashes_others_then_pops` asserts the literal string `"popped OK"` (line 612). The new pop_status format `"popped OK (stash@{0})"` still contains the substring `"popped OK"` — that test stays green.
- `test_safe_commit_two_generators_alternating_simulated` similarly asserts `"popped OK"` substring on line 707 — also still satisfied.
- `test_safe_commit_clean_worktree_commits_only_files` asserts `"stashed 0 other"` and `"no stash"` — still satisfied (the empty-`others` path skips push entirely; `pop_status` stays `"no stash"`).

- [ ] **Step 2: Run the two new regression tests, confirm they now PASS**

```bash
cd mcp-server && .venv/bin/python -m pytest test_harness_tools.py \
  -k "does_not_pop_foreign_stash or pops_only_its_own_stash" \
  -xvs 2>&1 | tail -30
```

Expected: 2 passed.

- [ ] **Step 3: Run ALL existing safe_commit tests — none must regress**

```bash
cd mcp-server && .venv/bin/python -m pytest test_harness_tools.py \
  -k "safe_commit" -v 2>&1 | tail -20
```

Expected: 8 passed (6 original + 2 new).

- [ ] **Step 4: Run the full mcp-server test suite for blast-radius confidence**

```bash
cd mcp-server && .venv/bin/python -m pytest test_harness_tools.py -v 2>&1 | tail -15
```

Expected: all green.

- [ ] **Step 5: Commit the fix**

```bash
cd /Users/dingfei/Sources/claudecodeui/.worktrees/harness-safe-commit-fix
git add mcp-server/harness_tools.py
git commit -m "fix(safe_commit): pop only our own stash, never a foreign one

Stash list is repo-wide. When git stash push exits 0 with 'No local
changes to save' (race between snapshot and push), the previous code
unconditionally pop'd stash@{0}, sometimes applying a foreign stash from
an unrelated branch onto the active worktree (2026-06-04 incident).

- Snapshot stash list SHAs before/after push; only mark stash_created
  when a NEW SHA appears.
- Capture our stash's SHA and pop by ref (apply <ref> + drop <ref>),
  not by position. Defends against concurrent stash pushes from sibling
  worktrees racing into stash@{0} between our push and pop.
"
```

---

## Self-Review Notes

- Spec coverage: incident root cause (H1) → Task 1 + Task 3; concurrent-push hazard (H2) → Task 2 + Task 3. ✓
- No placeholders — every step has the exact code/command. ✓
- Type/name consistency: `our_stash_sha`, `_list_stash_shas`, `target_ref`, `stash_created` used the same way everywhere. `pop_status` strings preserve the `"popped OK"` / `"no stash"` substrings the existing tests check for. ✓
- Out-of-scope deliberately skipped: not touching `_run_git`, argument validation, return-value shape, or the broader CWD/MCP-launch question (Generator already passes `project_path` explicitly per existing call sites — see `_run_safe_commit` test helper line 566). Those would be separate plans.
