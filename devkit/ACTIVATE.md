# DEV MODE — Shared Operating Manual

Read this file at the start of every software task: implementation, bug fixing, debugging, planning, review, build/release work, or repository setup.

## 0. Enter dev mode
1. Read the root `AGENTS.md` and `ROOM.md`; these define Dechord-specific requirements and ownership.
2. Select the relevant skill card under `devkit/skills/` before acting.
3. Adopt the relevant specialist role under `devkit/agents/` when useful.
4. Apply context pruning continuously; protect the current user request, accepted spec, active branch and verification evidence.

Do not jump straight into code. If the user's intent or the product behavior is unclear, brainstorm and clarify before planning. If the request is sufficiently specified, proceed without unnecessary ceremony.

## The development loop
A. Understand the goal and acceptance criteria.
B. Plan bite-sized, independently testable tasks.
C. Inspect current main, open PRs and active branches; isolate work on a dedicated branch/worktree. Never commit directly to main.
D. Implement with RED → GREEN → REFACTOR. Write a meaningful failing test before production changes.
E. Run the real relevant checks, read complete output and confirm exit status.
F. Obtain a fresh independent review for non-trivial work.
G. Open/update a PR with exact changes, evidence, risks and next step. Do not merge unless Danny explicitly authorizes it.

## Parallel work
Parallelize only independent tasks with disjoint write scopes. Give each agent a self-contained brief, explicit files/subsystem boundaries, expected output and validation. Reconcile every lane and inspect the actual diffs before final checks. Do not let Arena and OpenCode edit the same files concurrently.

## Evidence discipline
A summary or agent claim is not evidence. Verify code, tests, builds, workflows and device behavior independently. Clearly distinguish automated tests, emulators, mocks, live YouTube behavior and physical-device testing. Never claim something passed unless the exact command or authoritative CI result confirms it.

## Dechord safety and authority
- Danny is product owner; preserve his requirements and ask before changing product behavior, privacy, licensing, billing, signing or destructive data behavior.
- Arena is implementation lead by default. OpenCode works only on separately assigned scope or independent review. ChatGPT coordinates, reviews and verifies.
- GitHub is the shared source of truth. Local/offline work is not shared until pushed as a branch/commit.
- No secrets in code, logs, issues, prompts or ledgers. Do not alter credentials, signing material, CI permissions or release policy without authorization.
- Never merge, force-push, rewrite history, delete branches or publish releases without explicit authorization.
