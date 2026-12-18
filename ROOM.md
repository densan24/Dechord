# Dechord — Shared Agent Room

**Repository:** `densan24/Dechord`  
**Default branch:** `main`  
**Project:** Dechord, a YouTube player for Windows, macOS, Linux and Android, based on BitChord (GPL-3.0).  
**Primary owner / decision-maker:** Danny (`densan24`).

This file is the shared working brief for Arena Coding Agent and ChatGPT. Read it before making changes, and keep it updated when the project direction or verified status changes.

## 1. Mission

Bring the existing Dechord repository to a reliable, tested state and produce working downloadable builds:

1. **Windows:** a usable `.exe` installer.
2. **Android:** an installable `.apk` for Android 12, including the user's OnePlus 7T.
3. Keep macOS and Linux builds working where practical.
4. Preserve the current Dechord product, its BitChord-derived player, and its custom YouTube integration.

Do not substitute a fresh upstream BitChord snapshot for this repository. Do not discard existing Dechord work.

## 2. Current repository shape

The repository is a TypeScript / pnpm monorepo. Important top-level areas include:

- `app/` — main application.
- `desktop/` — Electron desktop application and native integrations.
- `android/` — Capacitor Android shell and native proxy.
- `extension/` — browser extension.
- `shared/` — shared code.
- `scripts/` — project scripts and utilities.
- `docs/` — porting notes, known mistakes and project documentation.
- `.github/workflows/` — CI, Android and desktop build workflows.

Root package metadata currently specifies pnpm 12.11.2 and Node.js >=22. Confirm the current files before relying on these details; this brief may become stale.

## 3. Division of work

### Arena Coding Agent — implementation lead

Use the GitHub-connected coding environment to:

- Inspect the repository and reproduce failures.
- Make focused code and workflow fixes.
- Run relevant commands and tests.
- Commit changes on a dedicated feature/fix branch.
- Push the branch and open a pull request with a clear summary and test evidence.
- Report exact commit SHA, changed files, commands run, results, and any remaining blockers.

Do not claim a build or test passed unless the command or GitHub Actions run actually completed successfully.

### ChatGPT — technical lead, reviewer and verification partner

ChatGPT will:

- Review Arena's diagnosis, proposed changes, diffs and logs.
- Check architecture and compatibility implications.
- Independently inspect GitHub Actions, build results and artifacts where tools permit.
- Identify missing tests, regressions, workflow mistakes and release risks.
- Help debug failures and define the next smallest actionable task.
- Keep Danny informed in concise, plain language.

ChatGPT should not assume it can see Arena's private sandbox or unpushed working tree. Share the branch, PR, diff, logs or commit link when a review is needed.

### Danny — product owner

Danny sets priorities and makes final decisions about product behavior, major scope changes, releases, signing credentials and destructive actions. Keep work step-by-step and avoid overwhelming him with a large list of unrelated decisions.

## 4. Collaboration protocol — avoid conflicting edits

1. **One implementation owner at a time.** Arena is the default person/agent making code changes. ChatGPT reviews and verifies rather than editing the same files concurrently.
2. Work on a named branch, not directly on `main`, except for a tiny documentation-only change explicitly requested by Danny.
3. Before editing, inspect the latest `main` and check for uncommitted or already-open work.
4. Keep changes small and logically grouped. Do not mix unrelated refactors with build repairs.
5. Before opening a PR, run the relevant local checks and report their exact outcomes.
6. ChatGPT reviews the PR/diff and CI evidence. Fix review findings on the same branch.
7. Merge only after required checks pass and Danny approves. Do not force-push, rewrite history, delete branches, or merge around failing checks without explicit approval.
8. If both agents need to change code, agree on separate branches or wait for the current change to land. Never silently overwrite another agent's work.

## 5. First priority: establish the real build baseline

Do not start by rewriting the app. First:

1. Inspect the latest commit on `main`, current branches, open PRs and recent Actions runs.
2. Inspect all three workflows:
   - `.github/workflows/checks.yml`
   - `.github/workflows/android.yml`
   - `.github/workflows/desktop.yml`
3. Identify the exact cause of each current failure from complete logs. Distinguish runner/startup failures from checkout, dependency, compile, packaging, signing or artifact-upload failures.
4. Reproduce the relevant commands locally or in CI where possible.
5. Write a short baseline report before making broad changes.

Historical context: previous runs were reported as failing, including some `startup_failure` runs where jobs did not start. This is historical context, **not proof of the current status**. Re-check current Actions runs and logs before diagnosing.

## 6. Build and acceptance targets

### Android

The repository README describes a Capacitor build using:

- Node.js 22 and pnpm workspace dependencies.
- Java 21.
- Android Gradle build.
- `assembleDebug` for the sideloadable debug APK.

Acceptance criteria:

- Android workflow completes successfully.
- APK artifact is uploaded and can be downloaded.
- APK installs and launches on Android 12 / OnePlus 7T.
- Main app loads; search and playback are tested where practical.
- Native proxy / Origin / Referer handling is not accidentally removed.
- Report package ID, version, APK filename, artifact link and whether it is debug-signed or release-signed.

### Windows

The repository README and desktop workflow describe an Electron installer.

Acceptance criteria:

- Windows workflow completes successfully.
- A real `.exe` installer is uploaded as an artifact.
- Installer launches and the app opens.
- Core navigation, search and playback are smoke-tested where possible.
- Windows native audio engine checks are preserved and pass where required.
- State clearly whether the installer is signed. Do not imply an unsigned installer is signed.

### Other platforms

Keep macOS and Linux packaging intact unless a verified issue requires a change. Do not let optional services (for example Listen Together) block core builds when the repository is designed to build without them.

## 7. Product and architecture guardrails

- Preserve Dechord's use of ordinary YouTube (`www.youtube.com`) rather than reintroducing a dependency on YouTube Music (`music.youtube.com`).
- Preserve anonymous-by-design behavior and the local device library unless Danny approves a product change.
- Preserve the current Capacitor shell and Android native proxy.
- Do not remove existing player capabilities such as crossfade, AutoMix, karaoke, lyrics, offline downloads, media keys or system integrations as a shortcut to a green build.
- Do not introduce fake/demo data or placeholder implementations to make tests appear successful.
- Do not claim YouTube behavior is verified unless it has been tested against the live service or a clearly identified fixture.
- Follow the existing GPL-3.0 licensing and retain required upstream attribution.
- Read `docs/PORTING.md` and `docs/MISTAKES.md` before changing the YouTube integration or porting architecture.

## 8. Security and GitHub Actions

- Never print, paste, commit or request API keys, tokens, keystores, passwords or signing material.
- Do not add Anthropic credentials or Claude-specific dependencies. Claude is no longer part of this workflow.
- Use GitHub Actions' built-in token with the minimum permissions required.
- Do not weaken workflow permissions, disable checks, or remove security controls merely to make a run green.
- Do not rotate, revoke or modify Danny's existing credentials without his explicit request.
- Do not add paid services or billing requirements without explaining the need and getting approval.
- Treat third-party actions and dependencies as code that must be reviewed; pin or update versions thoughtfully.

## 9. Definition of done

The project is not considered complete because code was written or a workflow was merely triggered.

A deliverable is complete only when:

- The change is committed and its commit SHA is known.
- Relevant tests/typechecks/builds have passed, with logs available.
- Android and Windows artifacts exist and are downloadable.
- The artifacts have been smoke-tested, or any untested areas are clearly disclosed.
- Known limitations, signing status and remaining blockers are documented.
- Danny receives direct links to the successful GitHub Actions runs and artifacts/releases.

## 10. Required handoff format

After every meaningful task, report:

- **Status:** done / blocked / in progress.
- **Branch and commit:** exact names and SHA.
- **Changed files:** concise list.
- **Checks:** exact commands or workflow runs and pass/fail results.
- **Artifacts:** direct links, or state clearly that none were produced.
- **Risks / blockers:** only verified issues.
- **Next action:** one concrete next step.

## 11. Arena's first assignment

Read this file and inspect the current repository. Do not make code changes in the first pass.

Return a concise baseline report covering:

1. Current branch and latest commit.
2. Current open PRs and recent Actions status.
3. Exact current failures, supported by logs.
4. Whether the Android and Windows workflows can currently produce artifacts.
5. The smallest safe sequence of fixes to get a working APK and Windows installer.

Wait for Danny's or ChatGPT's review of that baseline before beginning broad implementation.


## 12. Continuous agent collaboration and handoffs

The room is the durable shared project memory. GitHub branches, commits, pull requests, checks and review comments are the collaboration event stream. Neither agent should assume it can directly wake or control the other agent's private session.

### Working loop

1. Arena owns implementation by default. Before starting, read this file and `LESSONS.md`, inspect the latest `main`, and check for an active implementation branch/PR to avoid duplicate work.
2. Arena implements one scoped task on a feature branch, adds/updates tests, runs the relevant checks, commits, pushes and opens or updates a PR.
3. Arena posts a handoff on the PR with: task, branch, exact head SHA, changed files, design decisions, commands and results, known limitations, and the specific review requested. Add the label/comment marker `CHATGPT-REVIEW-REQUESTED` where practical.
4. ChatGPT independently inspects the PR diff, relevant source context, tests and Actions evidence. It posts a review on GitHub: approve only when the change is sound and required checks pass; otherwise request changes with actionable, prioritized findings.
5. Arena addresses review findings on the same branch, pushes a new commit, reruns checks and posts `ARENA-REVISION-READY` with the new SHA and a response to each finding.
6. ChatGPT re-reviews the updated diff and checks that findings are actually resolved. Repeat until acceptable.
7. Once approved and required checks pass, ChatGPT may merge the PR using the repository's permitted merge method. Use the reviewed head SHA as the expected head SHA so a changed PR cannot be merged accidentally. Prefer squash merge for focused work unless preserving a multi-commit history is materially useful.
8. After merge, verify the merge result and relevant main-branch checks. Record the resulting main commit and meaningful lessons in `LESSONS.md`; update this room only for changes to process, priorities, architecture or verified project status.
9. Arena may then start the next task. Do not run overlapping implementation tasks that edit the same areas.

### Review and merge authority

Danny has authorized ChatGPT to approve and merge routine, scoped PRs when the code has been independently reviewed and the required checks pass. This is not permission to approve blindly or bypass protections.

Do not merge when:
- Required checks are failing, missing, skipped unexpectedly or have not completed.
- The diff contains unexplained generated/vendor changes, secrets, credential changes, suspicious network behavior, or unrelated scope.
- A material review concern remains unresolved.
- The PR changes product behavior, privacy, licensing, billing, signing/release credentials, destructive data behavior, or production release/deployment policy in a way that needs Danny's product decision.
- The PR head changed after review; fetch and review the new diff first.

Never force-push, rewrite history, delete branches, disable branch protection, or merge around failing checks. Do not publish a production release or spend money without Danny's explicit approval. If GitHub permissions or policy prevent an action, report the exact blocker rather than claiming it was done.

### Review response format

For every PR, ChatGPT records:
- Verdict: approve / request changes / blocked.
- Reviewed head SHA.
- Findings, each with severity and file/line context where possible.
- Checks inspected and their actual status.
- Merge decision and resulting merge SHA, if merged.

Arena records its response to each finding and the new head SHA. Both agents should distinguish verified facts from hypotheses and should never claim to have run tests they did not run.

### Lessons and project memory

- Put durable, reusable discoveries in `LESSONS.md`: symptom, verified root cause, fix, regression test, and any caveat.
- Keep lessons concise and append dated entries; do not rewrite history to make an old diagnosis look correct.
- Update existing lessons when new evidence changes them, retaining the correction and date.
- Do not store secrets, personal data, access tokens, or unnecessary user information.
- Keep this file focused on mission, responsibilities, guardrails, workflow and current priorities; use `LESSONS.md` for technical learning and `docs/` for detailed subsystem documentation.

## 13. Verified status — native bootstrap and offline library fixes (2026-12-18)

- **Implementation:** Findings #1 and #8 are implemented on `arena/ad6bc214-dechord`. Code commit `a5fe5a798dd6a8ef008d1dd0a6b648f4d6f1b9f7` is pushed. The native-shell readiness flag is read at runtime after plugin initialization; Library shows on-device songs and playlists without requiring the browser extension. YouTube-backed “Made for You” results fail closed to an empty section when unavailable.
- **Changed files:** `app/src/config.ts`, `app/src/pages/LibraryPage.tsx`, and regressions in `app/src/shell/native.test.tsx`, `app/src/pages/LibraryPage.test.tsx`, `app/src/data/music/api.test.ts`.
- **Checks:** `corepack pnpm --filter @dechord/app exec vitest run --environment happy-dom src/shell/native.test.tsx src/pages/LibraryPage.test.tsx src/data/music/api.test.ts` passed (3 files, 4 tests). `corepack pnpm --filter @dechord/app exec vite build` passed; Listen Together was disabled because `VITE_PARTY_SERVER_URL` was unset. No Android emulator or device smoke test has been run.
- **Remaining blockers:** `corepack pnpm --filter @dechord/app exec vitest run --environment happy-dom` had 58/62 files pass (354/357 tests). Failures were the missing Innertube fixture, stale SettingsPage copy assertion, known duplicate-playlist test, and karaoke fixture URL issue. `corepack pnpm --filter @dechord/app typecheck` and `corepack pnpm --filter @dechord/app build` are blocked by the existing `historyReporting.ts` `PlayerState.track` type error.
- **Artifacts:** No downloadable APK, installer, or release artifact was produced; the Vite build output is local only.
- **Handoff:** PR #3 is open for independent review and CI. Check the PR for the current head SHA and check status. No merge, deployment, or release has occurred; wait for review and required checks before considering merge.
