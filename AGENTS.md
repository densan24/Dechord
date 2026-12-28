# Dechord — agent instructions

Before acting, read these project sources in order:
1. `ARENA_DECHORD_MASTER_HANDOFF.md` — authoritative product requirements and acceptance criteria.
2. `ROOM.md` — current priorities, roles, collaboration and verified status.
3. `LESSONS.md` — verified engineering discoveries and regressions.
4. Relevant subsystem docs, especially `docs/PORTING.md`, `docs/MISTAKES.md`, and the playback/account docs before touching those areas.

## Working rules
- Danny is product owner. Preserve his stated requirements; ask before changing product behavior, privacy, licensing, billing, signing, release policy or destructive data behavior.
- Work on a dedicated feature branch from the latest `main`. Never commit implementation changes directly to `main`.
- Check open PRs and active branches before starting. Do not duplicate or overwrite Arena's active work; coordinate through GitHub handoffs.
- Keep tasks scoped. Preserve the existing app architecture and real YouTube integration. Never add fake playback, fixtures masquerading as live results, or demo data to make a test pass.
- Do not modify credentials, signing material, repository secrets or CI security permissions. Never print or commit secrets.
- Do not merge PRs, force-push, rewrite history, delete branches, publish releases or spend money. Open a PR with evidence and wait for the authorized review/merge process.
- Do not claim real YouTube playback, Google sign-in, Android 12 / OnePlus 7T, or Windows-device validation unless it was actually performed on that live service/device. Clearly label mocks, stand-ins, emulators and automated tests.
- Run the full TypeScript type-check without suppressing errors, plus relevant tests and platform builds. Report exact commands and results; do not claim commands you did not run.
- After work, provide branch, exact commit SHA, changed files, test/build evidence, artifact links (or state none), known blockers and one next action.

## Collaboration
Arena remains the default implementation owner unless Danny explicitly assigns a task to another agent. OpenCode may implement a separate scoped task or act as a reviewer, but must not edit the same files concurrently with Arena. ChatGPT independently reviews changes and evidence. Use GitHub PRs as the durable handoff; do not assume private agent sessions can message each other.


## Shared development devkit
Before every development task, read `devkit/ACTIVATE.md` and the relevant skill card(s) in `devkit/skills/`. Adopt `devkit/agents/orchestrator.md` or another relevant specialist role when useful. Follow its TDD, root-cause debugging, independent-review, parallel-scope and evidence-before-completion rules. These shared cards apply to Arena, OpenCode, ChatGPT and any other agent working in this repository.

The devkit supplements this file; it does not override Dechord-specific requirements, Danny's instructions, agent ownership, security boundaries or GitHub authorization rules. The MCP registry is optional reference material, not an active connection or permission grant.
