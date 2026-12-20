# Dechord — Shared Engineering Lessons

This is the durable technical learning log for Arena and ChatGPT. Record verified, reusable discoveries; do not treat guesses or unverified reports as facts. Keep entries concise and link relevant PRs/commits when available. Never include secrets or credentials.

## Entry format

### YYYY-MM-DD — Short title
- **Area:** subsystem or workflow.
- **Symptom:** what was observed.
- **Verified cause:** evidence-backed root cause; write “not yet confirmed” if unresolved.
- **Fix / decision:** what changed or what should be done.
- **Regression coverage:** test or check that prevents recurrence.
- **Caveats:** remaining limitations.
- **Evidence:** PR, commit, CI run, or source paths.

---

## Initial notes

### 2026-12-18 — Keep agent handoffs tied to exact GitHub revisions
- **Area:** collaboration workflow.
- **Symptom:** review requests and implementation updates can become ambiguous when agents work from different snapshots.
- **Verified cause:** GitHub branch heads can move while a review is in progress; a room document alone does not synchronize private agent sessions.
- **Fix / decision:** every Arena handoff and ChatGPT review must identify the exact branch and head SHA. ChatGPT must use the reviewed SHA as the expected head SHA when merging, and re-review if the head moved.
- **Regression coverage:** PR handoff includes head SHA; merge operation uses expected head SHA; post-merge main checks are inspected.
- **Caveats:** GitHub comments and ROOM.md provide durable handoffs but do not automatically wake or control Arena's private session.
- **Evidence:** ROOM.md section 12, added 2026-12-18.

### 2026-12-20 — Same-directory filenames must not differ only by case
- **Area:** build tooling / cross-platform CI.
- **Symptom:** Desktop macOS and Windows failed with `[MISSING_EXPORT] "Banner" is not exported by "../app/src/shell/Banner.ts"` while Linux and Checks stayed green on the same commit (`4af2e24`).
- **Verified cause:** a new `app/src/shell/banner.ts` collides case-insensitively with the existing `Banner.tsx`. On case-insensitive filesystems, `import … from './Banner'` resolved to `banner.ts` (`.ts` is tried before `.tsx`), which does not export `Banner`. Linux runners are case-sensitive, so they resolved `Banner.tsx` correctly — which is exactly why local Linux verification could not catch it.
- **Fix / decision:** renamed to `bannerKind.ts` (`6912691`). New filenames must be checked against existing basenames lowercased, in the same directory, before committing. A same-dir check script: group paths by `dirname|lowercase(basename)` and assert no duplicates.
- **Regression coverage:** CI Desktop matrix (Windows/macOS/Linux) on every PR — never treat Linux-only green as sufficient for a new file.
- **Caveats:** imports themselves are case-correct; the failure only appears on case-insensitive hosts, so typecheck/tests on Linux stay green.
- **Evidence:** PR #10, commits `4af2e24` (red) → `6912691` (green), run 50640732330.
