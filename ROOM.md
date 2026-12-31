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


## 13. Current product priority — Apple Music × BitChord × Anora player fusion

**Priority: high. This is the next product implementation after the current playback-stability work is preserved.**

Danny has specifically requested a complete, polished in-app music-player experience. This is not a request for a cosmetic mockup or a generic mini-player.

### Design and product direction

Build a cohesive Dechord player that deliberately combines:

- **Apple Music as the primary design and interaction reference:** immersive Now Playing, prominent album artwork, artwork-responsive/dynamic backgrounds, elegant typography, refined transitions, polished playback controls, beautiful lyrics presentation and a premium mobile experience.
- **BitChord as a feature and architecture reference:** inspect the actual BitChord implementation and retain/adapt its advanced player capabilities, playback controls, lyrics infrastructure, provider selection, synchronisation, queue behavior and settings.
- **Anora as an additional feature and design reference:** inspect the actual Anora implementation and bring across its strongest useful player features, enhancements and interaction patterns where compatible.

This must be a thoughtful fusion, not a literal clone of any one app. Use Apple's visual polish, BitChord's depth and Anora's best additions while preserving Dechord's identity and architecture. Where implementations overlap, select the strongest behavior or combine their advantages. Do not invent features based on screenshots or assumptions: inspect the source and verify what each reference actually implements.

### Required in-app experience

1. **Persistent responsive mini-player:** visible while browsing on Android, with artwork, track and artist, previous, play/pause and next controls. Tapping it opens the full player. Investigate the current small-screen visibility rules rather than simply hiding the existing desktop component.
2. **Full-screen Now Playing:** large artwork, adaptive background, track/artist/album metadata, smooth transitions, favorite, contextual actions and accessible touch targets.
3. **Complete playback controls:** accurate seek/progress, previous/next, shuffle, repeat modes, queue, playback speed where supported, volume/output controls where supported, playlist actions and track information. Every displayed control must work; unsupported controls must not be presented as functional.
4. **Lyrics experience:** synchronized line and word highlighting where provider data supports it, karaoke mode, translations/romanisation where available, manual source selection, provider priority and enable/disable settings, timing/offset adjustment, graceful no-lyrics states and provider attribution.
5. **Queue experience:** Up Next, reorder/remove/clear, play next, add to queue and correct queue continuity during navigation and playback.
6. **Premium refinements:** animated artwork where practical, immersive lyrics, useful metadata and artist/track context, gestures, responsive layouts and desktop keyboard/accessibility behavior where appropriate.

### Lyrics provider parity

Inspect the current Dechord and BitChord source and preserve/adapt the complete existing provider architecture. The provider inventory to verify includes:

- lrc.red
- BiniLyrics
- BetterLyrics
- BetterLyrics Portato
- LyricsPlus
- Unison
- YouTube captions
- YouTube Music
- KuGou
- LRCLIB
- Genius

Do not assume every provider is currently implemented, operational or legally/technically transferable. Verify each provider in source, document its actual status, preserve attribution and licensing constraints, and implement reliable fallback without silently removing existing providers. In particular, do not remove YouTube Music or YouTube captions merely because another source exists; preserve them where the current architecture and service access support them.

### Architecture and non-regression rules

- Reuse the existing Dechord playback engine and maintain one authoritative playback state.
- The mini-player, full-screen player, Android notification and lock-screen controls must remain synchronized.
- Do not introduce a second audio engine or duplicate playback state.
- Preserve the recently working Android media-session integration and playback-stability fix.
- Preserve Dechord's existing YouTube integration and native Android shell/proxy behavior.
- Do not regress playback, seeking, navigation, background audio, queue behavior or existing player capabilities.
- Keep the implementation responsive and accessible; test on Android 12 / OnePlus 7T class devices.
- Do not weaken TypeScript, lint, test or build checks to force a green result.

### Reference comparison and delivery

Before implementation, inspect the relevant source in Dechord, BitChord and Anora. Produce a concise feature-parity matrix showing: reference feature, source location, Dechord current status, planned adaptation and any blocker. Then implement in focused, reviewable commits.

Required validation includes full TypeScript type-check, lint, relevant unit/integration tests, Android build and desktop build. Test in-app playback, system controls, seeking, track changes, shuffle/repeat, queue edits, lyrics source selection/fallback, navigation continuity and lock/unlock behavior.

Deliver:
- A fresh Android APK compatible with Android 12, with the actual artifact link and signing status.
- A fresh Windows EXE installer, with the actual artifact link and signing status.
- Screenshots or a short visual walkthrough of the mobile mini-player, full-screen player and lyrics/queue experiences.
- A feature-parity report, exact commit/PR links, test results and known limitations.

**Arena is the implementation owner. ChatGPT independently reviews the PR, architecture, test evidence and artifacts.** Preserve working code, avoid overlapping edits, and follow the existing review/merge protocol above. Do not claim completion until the actual feature and release artifacts have been built and verified.


## 14. Authoritative engineering handoff and current recovery status (24 Dec 2026)

**Master brief (read this first):** [ARENA_DECHORD_MASTER_HANDOFF.md](ARENA_DECHORD_MASTER_HANDOFF.md) — committed directly to `main`. It is the canonical product/engineering requirements document and supersedes fragmented chat instructions where they overlap.

**Operating rule:** durable strategic instructions and product decisions from Danny must be recorded on `main` (in this room or the master handoff). Implementation changes remain on focused review branches/PRs until independently reviewed and accepted. Every agent must read the master handoff and this room before acting. Never report emulator/stand-in results as real-device or live-service validation.

**PR #17:** [Playback recovery, Android media controls and phone navigation](https://github.com/densan24/Dechord/pull/17) remains OPEN and must not be merged without Danny's explicit acceptance. Latest observed head: `d0d4aed582b3b1cca8a4263bd2593dbca50eaeef`. The latest Android workflow run observed on 24 Dec 2026 (`51505855200`) completed with **failure**; treat earlier green checks and artifact links as stale until the current head has a complete green run. The PR's earlier report explicitly states that no real YouTube song, Android 12/OnePlus 7T, or Danny's Windows PC has been validated. Emulator streams were stand-ins.

**Immediate priorities:** (1) diagnose and fix the latest Android CI failure on the current PR head; (2) reconcile every master-handoff requirement against code and report implemented/partial/not implemented/blocked with evidence; (3) complete genuine Google OAuth/account integration and accurately document YouTube vs YouTube Music library/API limits; (4) validate playback/media controls/navigation on Android 12 OnePlus 7T and Windows with real YouTube playback; (5) produce verified installable Android and Windows release artifacts with a durable signing plan. TypeScript full type-check must pass without suppressing or weakening errors.

**Evidence discipline:** attach commit SHA, exact workflow run, test scope, and artifact provenance to every status claim. Separate automated tests, emulator tests, actual-device tests, and user acceptance. A passing workflow is not proof of real-service playback or device acceptance.

## 15. Requirement status (PR #17)

Against `ARENA_DECHORD_MASTER_HANDOFF.md`. **Nothing here has been seen on Danny's phone or PC, and no real YouTube song has played in any test**: YouTube refuses GitHub's runners, so songs came from a stand-in. "Emulator" is Android 14 and 16, never Android 12. Results for the newest commit are in the pull request's last review request.

| Requirement | State | Evidence | Still open |
|---|---|---|---|
| §1 Android media controls | Implemented | Cause found: the listener was never registered in a WebView. Emulator: every button from the shade, over another app, the lock screen and a headset with the screen off. | Each button on the OnePlus 7T, also with the panel fully down and after a long pause. |
| §2 Google sign-in, YouTube library | Built, **blocked** | Emulator: the button reaches Google's own screen. The rest was tried with a stand-in for Google. | A Google Cloud project and the signing key, both Danny's (`docs/google-sign-in.md`, `docs/android-signing.md`). Then a real sign-in, restart and sign-out. |
| §3 Playback reliability | Implemented | Recovery at the same second, replay, rapid changes, queue ends, lost connection: automated tests. A new wallpaper, font size, display size or navigation mode ended the song in the Android app; it no longer should, and the `Devices` workflow tries each while a song plays. Windows app and emulators: songs play past the minute at which the stand-in cuts them. | Ten real songs past 70 seconds on Danny's PC, with the Debug log if one stops. The cause of his stops is likely, not confirmed. |
| §4 Player, queue | Implemented | Automated tests; what exists and what doesn't is in `docs/player-parity.md`. | Output device selection with real headphones on a PC. Equalizer and skip silence don't exist. |
| §5 Lyrics | Implemented, 10 of 11 providers | Fallback order, credits and waiting when told to: automated tests. What each provider answers and asks: `docs/lyrics.md`. | YouTube Music lyrics need `music.youtube.com` (§7). Genius's terms forbid automated collection: Danny's call. |
| §6 Phone navigation | Implemented | Emulator: every destination by touch, with gestures and with three buttons. | A look on the OnePlus 7T. |
| §7 Settings covered by the player | Implemented | Settings moved to the top bar. Emulator: nothing covers it and a finger opens it, with gestures and with three buttons. | The same. |
| §8 YouTube, YouTube Music, playback | Documented | `docs/google-sign-in.md`: YouTube's API gives playlists, likes and subscriptions, not the YouTube Music library. | YouTube's API policies don't allow an app that plays in the background or downloads. Danny's decision, in the same document. |
| §9 TypeScript, tests | Passing | `Checks` on the pull request: typecheck of all packages, unit tests. | — |
| §10 Android and Windows builds | Partial | APK and Windows installer built, installed and used by the `Devices` workflow. | The APK carries a key made afresh in each run until Danny's exists, so a new build can't be installed over an old one, and removing the app deletes the library on the phone. The Windows installer is unsigned. |

**Decisions waiting for Danny:** the Google Cloud project and signing key; whether to use YouTube's API at all; Genius; when to merge. Issues #15 and #16 stay open until he has checked the phone.

**Devices workflow.** `devices.yml` installs the built apps on Windows and Android and uses them. It is not a required check. `docs/youtube-playback.md`, "Checking a build on a real system", has the command for a real connection.


## 16. OpenCode agent integration (24 Dec 2026)

OpenCode is being added as an additional coding agent in the engineering system, **not as a runtime dependency in the Dechord player**.

- Integration guide: `docs/OPENCODE_INTEGRATION.md`.
- Project-wide agent instructions: `AGENTS.md`.
- OpenCode implementation profile: `.opencode/agents/dechord-engineer.md`.
- OpenCode read-only reviewer: `.opencode/agents/dechord-reviewer.md`.

**Operating model:** Arena remains the default implementation owner. OpenCode may take a separately assigned task or review in read-only mode; it must inspect open PRs first and must not overlap Arena's active work. All agents use feature branches and PRs, and GitHub remains the shared record. OpenCode must not merge, force-push, change credentials/secrets, or publish releases.

**Setup boundary:** these repository files configure OpenCode when it is installed and authenticated on a developer machine. They do not install OpenCode, create provider credentials, connect ChatGPT to a local OpenCode process, or deploy a hosted ACP coordinator. Those require separate user-side setup and security review.

**Current handoff:** PR #18 owns the playback-cutoff and Google sign-in follow-up. OpenCode must not start a competing fix for either issue unless Danny explicitly reassigns it. Danny's latest installed-build report still says songs stop around 30–60 seconds and Google sign-in is rejected; emulator/CI evidence is not a substitute for his device verification.

## 17. Danny's 24 Dec 2026 report — sign-in and 30 s / 60 s cutoffs

Two problems reported after PR #17 merged (`e34cb57`):

1. **"Google doesn't recognize this build of Dechord; it should be in Google Cloud first."**
   - **Diagnosis (CI evidence):** Android run `51581865912` (#77, `main`) and every earlier run back to #48 had **Configure signing** succeed immediately with no `SIGNED=true` and **Assemble the release APK skipped**. No `ANDROID_KEYSTORE_*` secrets have ever been set, so every APK from CI is signed with a fresh throwaway debug key. Google Play services refuses it with `DEVELOPER_ERROR` / `UNREGISTERED_ON_API_CONSOLE`, which `GoogleProblem.of` maps to `NOT_REGISTERED`. The message is accurate, not a bug in the sign-in screen.
   - **What changed:** `GoogleAccountControls.tsx` now shows the installed build's package name and SHA-1 with Copy buttons, a direct Google Cloud Credentials link, and the key/setup steps; `google.ts` states the cause plainly; `.github/workflows/android.yml` warns clearly when no release key is configured and writes an APK/SHA-1 table to the run summary; `docs/google-sign-in.md` adds a step-by-step troubleshooting section for this exact error.
   - **Blocked on Danny (cannot be done from a public repo):** run `bash scripts/android-key.sh` once to create the persistent key and store the four GitHub secrets, and add the printed package name + SHA-1 as an Android OAuth client in his Google Cloud project (with YouTube Data API v3 and consent screen enabled). No credentials or keys in chat, issues or commits.

2. **"Songs won't play past 30 seconds for MVs and past 60 seconds for quieter, audio-only MVs."**
   - **Diagnosis:** the ~1 MB byte wall of the `52227522` experiment on VISIONOS direct URLs: higher-bitrate MV audio reaches ~1 MB in ~30 s, quieter audio-only in ~60 s. When every freshly drawn VISIONOS visitor is in the experiment, the previous code had no full-length client to move to, and a recovery at 30 s could restart on URLs already known to be capped (`fromSec <= CAPPED_SECONDS`).
   - **What changed:** `resolver.ts` adds the tokenless `TV` (`TVHTML5`) direct client as a fallback (uncapped in live measurements by volturra/vibecast #11/#13), raises `CLIENT_ATTEMPTS` to 4, and checks every adaptive format for the experiment mark; `resolveStream.ts` asks TV before starting a known-capped stream when all visitor draws are capped; `engine.ts` skips capped URLs on recovery even at 30 s. Regression tests cover the TV fallback, capped format detection, and a 30 s music-video wall.
   - **Evidence:** automated tests and local typecheck only. **Not** validated on the OnePlus 7T or against live YouTube from this sandbox.


## Shared agent devkit (28 Dec 2026)
- All agents (Arena, OpenCode, ChatGPT and future coding agents) must read `devkit/ACTIVATE.md` at the start of development tasks and load the relevant skill cards.
- The devkit establishes a common loop: understand → plan → isolate → TDD → verify → independent review → PR handoff.
- Parallel work is allowed only for independent tasks with disjoint write scopes. Arena and OpenCode must not edit the same files concurrently.
- Evidence is mandatory: inspect diffs and exact test/build/CI output; do not treat agent summaries as proof.
- The MCP registry under `devkit/mcps/` is opt-in documentation. It does not mean an MCP is active in every agent environment. Each agent must configure and verify compatible connections independently.
- Existing role division remains unchanged: Arena implementation lead; OpenCode separately scoped implementation/review; ChatGPT technical lead and independent reviewer; Danny product owner and final authority.

## 18. Danny's 30/31 Dec 2026 report — 59–60 s Windows jam, slow start, Android variants, sign-in

**Status check performed:** no `STATUS.md` in repo. `main` = `5628a18` (PR #30 merged). Open PRs: #25, #8, #7 (draft), #6, #5, #4, #3, #2. Merged: #30, #27 (`e468ac9` playhead preservation), #24, #23, #18, #17. `main` CI: Android/Checks green, Desktop failure (run 52699845438).

**Windows Debug log (`nBtDsQ4fhXY`, Major Lazer – Cold Water), exact cause found:**
- `WEB SABR` hit Shaka 3016 at 5.7 s → recovered on `MWEB SABR`; from `+1271s` to `+1343s` Shaka emitted ~24 critical `1002 Empty response with no redirect information` errors (~3 s apart). `onShakaError` treated them as debug-only (not `isRefusal`, `gone` or `mediaDeath`), and `onSegmentFailure` never fired (`maxAttempts = 1`). The stall watchdog fired only at `+1346s` (`buffered to 60.0s`), chose `same-client` and retried the dead MWEB for ~18 s until `no audio within 15s`; VISIONOS (400), TV (page needs reload) then anonymous VISIONOS direct finally picked up at `61.8s` after ~20.7 s of silence.
- **Fix (OpenCode, branch `opencode/audio-only-default`, RED→GREEN):** `app/src/playback/youtube/streamHealth.ts` adds `EMPTY_RESPONSE_LIMIT = 3`; `app/src/playback/youtube/engine.ts` counts 3 consecutive critical Shaka `HTTP_ERROR` 1002 adapter responses (`data[0] === 'Empty response with no redirect information'`, offline drops excluded) while buffered audio is not advancing, logs a warning and forces a next-client recovery (or fails a starting load immediately); `onSegmentFailure` ignores the dual-dispatched empty response so no stale segment retry timer is armed. `app/src/playback/youtube/engineRecovery.test.ts` adds 5 regression tests (including offline critical network drop and dual error path). Evidence: `pnpm -C app exec vitest run src/playback/youtube src/state --reporter=verbose` → 12 files / 107 tests passed; `pnpm -r typecheck` → pass. **Automated only; real Windows/live YouTube verification still needed from a build containing this fix.**
- Note: `+1368s I video: 144p avc1.4D400C (mini 144p)` shows Danny's current EXE is `main`-based; the audio-only default branch (`f5fb8aa`) is not merged yet.

**Audio-only default (`f5fb8aa`, pushed to `origin/opencode/audio-only-default`, PR not created/merged) + slow-start root cause (pending fix):** `videoOn` default off (`dechord:video-on`) + `VideoSurface` gating achieves audio-only without touching the audio pipeline; full-screen Audio/quality menu opts into video. `f5fb8aa` also set `preferMusicOnly` default true with a one-time migration (`dechord:audio-only-default-v1`), which **caused the slow-start regression**: `startAt()` (`app/src/state/player.ts:1495-1505`) awaited `convertMusicOnly()` → `musicOnlyCut` dynamic `import('@/data/music/api')` + `queryClient.fetchQuery` before `getDecks()`, while `fetchAudioVersion()` (`app/src/data/music/api.ts:661-663`) is a stub returning `null`. It broke 15/17 `playerQueue.test.ts` tests in isolation (3 in the full suite due to import-cache timing). Fix on `opencode/audio-only-default` (uncommitted): revert `preferMusicOnly` default to `false` and remove the migration; `app/src/state/playerSettings.test.ts` now verifies audio-only picture off + explicit music-only choice persisted. Evidence: `pnpm -C app exec vitest run src/state/playerQueue.test.ts src/state/playerSettings.test.ts --reporter=verbose` → 2 files / 19 tests passed.

**Android "variants from other accounts" after the searched song:** not caused by `f5fb8aa` (`fetchAudioVersion` returns `null`). Autoplay/radio (`app/src/state/player.ts:1890-1946` `refillAutoplay`) seeds `/next` watch-queue rows (`app/src/data/music/yt/source.ts:260-270`); `isUnwantedCandidate` (`app/src/playback/queue/quality.ts:10-42`) does not reject plain `(Remix)`/`(Cover)`/`(Lyrics)` or same-title other-channel uploads, `scoreCandidate` (+4 matching title) ranks them first, and `isSameRecording` (`app/src/playback/queue/builder.ts:57-65`) requires a shared artist, so other uploaders survive dedupe. Candidate fixes with tests: tighten `BAD_TITLE`/`BAD_ARTIST` and `isSameRecording` for same-title other-uploader variants, or let Danny turn Autoplay off.

**Android sign-in:** unchanged from §17 — blocked on Danny-owned Google Cloud project, persistent signing key and SHA-1 registration (`ANDROID_KEYSTORE_*` secrets, `scripts/android-key.sh`, `docs/google-sign-in.md`). UI diagnostics and error text can be improved in code; credentials/secrets cannot.

**Next actions:** Arena/ChatGPT to review `opencode/audio-only-default` (`f5fb8aa` + 1002 empty-response fix + slow-start revert) and decide on merging; Danny to build/install a build containing these fixes and provide a fresh Debug log for the 59–60 s repro and slow start; then address autoplay variant filtering and sign-in config separately. Full app suite evidence for these fixes: `pnpm -C app test` → 115 files / 746 tests passed; `pnpm -r typecheck` → pass. Real Windows/Android/live-YouTube validation not yet performed.


## 19. Cross-track playback reliability investigation — updated 31 Dec 2026

**Scope correction:** This is one system-wide playback-reliability problem, not a bug belonging to any one song and not a reason to create an issue per log. Issue #20 is the single parent record. Logs from different tracks and sessions are separate reproductions/evidence for the same investigation. The Windows EXE's ~59–60 s cutoff is the clearest current reproduction; Android playback stops/queue problems are related observations to compare, but must not be assumed to share the same cause. Investigate the entire playback lifecycle: resolver/client selection, WEBPO/SABR and direct-stream route changes, URL refresh/expiry, buffering and byte delivery, Shaka/media pipeline errors, retries and recovery budgets, decoder/audio-element lifecycle, crossfade/dual-deck prefetch, playhead continuity, and track-end/AutoPlay handoff. Fix the underlying reliability model and add cross-track regression coverage; do not patch individual video IDs or titles.

**Merge status:** PR #31 (SABR empty-response recovery + audio-only default) merged at `f80f8e65fb2701d2b3f591d60bff03b24ee1d0f6`; PR #32 (same-title re-upload filter for AutoPlay) merged at `9900d5152afe539cc5b2b345a738b5764b571cf0`. PR head CI was green for both. This merge status is not evidence of live playback correctness. PR #31's push-triggered main workflows were cancelled; PR #32's push-triggered Checks and Android passed, Windows desktop passed, and the aggregate Desktop workflow failed only in the out-of-scope macOS Package job.

**Danny's Windows test of the PR #31 installer failed:** playback still jams. Treat the Windows 59–60 s issue as unresolved; do not call PR #31 a successful fix or close Issue #20.

**New Debug excerpt — Calvin Harris, “Acceptable in the 80's” (`dOV5WXISM24`):**
- `+43.022s`: signed-in WEB SABR began, first audio after 2.636 s.
- `+49.267s`: Shaka 3016 at playhead 5.7 s, buffer 0.0 s, readyState 1.
- `+49.268s`: PR #31's media-death recovery moved to the next client and excluded signed-in WEB.
- `+49.964s`: signed-in MWEB SABR began and picked up at 5.7 s.
- `+110.974s`: version scan log; Stats for Nerds still reports MWEB SABR, Opus 143 kbps.

**Interpretation:** PR #31's 3016 recovery path is active, but signed-in client order is `WEB → MWEB → VISIONOS → TV` (`resolver.ts`, `SIGNED_ORDER`). WEB and MWEB are both WebPO/SABR clients. The observed WEB→MWEB handoff therefore does not leave the SABR family that later failed in the earlier log.

**Not yet established by this excerpt:** it contains no later Shaka 1002 lines, no visible empty-response counter/threshold log, and no explicit final recovery/fatal event. It ends around the reported 0:59 point. We cannot determine from this excerpt alone whether the three-error predicate fired, whether the live 1002 error shape failed the exact predicate, or whether a different failure stopped playback.

**New cross-track clue from Danny's complete `dOV5WXISM24` log:** the same exact video ID is loaded twice. The first `loading at 0.0s` at +40.386s is the foreground `startAt()` load. After it begins playing at +43.022s, another `loading at 0.0s` starts at +44.570s and completes with `prefetched next track ready` at +45.903s. Code trace: `afterTrackStarted()` schedules next-track prefetch after `PREFETCH_GRACE_MS = 1500`; `runNextPrefetch()` loads `planNext(true)` onto `decks[1 - active]` with `prefetch: true`. Since that log carries the same `dOV5WXISM24` ID, the next queue entry at that moment also has the exact same video ID as the current track. The log does not tell us why that duplicate is in the queue: it may be a retained user-queued item, a duplicate context/playlist row, or another queue mutation. Radio extension's `extendStation()` is intended to filter a track already in the existing queue, so do not assume AutoPlay caused it.

This means two independent YouTubeEngine/Shaka sessions for the same video ID may be active on the two decks at once, each resolving signed WEB SABR. The later `3016` at 5.7s and `picked up at 5.7s via MWEB` do not identify which deck emitted/recovered the error because current logs carry video ID but no deck identity. Media-time alignment suggests the foreground deck, but this is not proven. +110.974s is about 61 seconds after the MWEB handoff at +49.964s, close to the recurring failure window; the supplied excerpt contains no explicit later 1002/error/stop entry, so the detector outcome remains unknown.

**Additional system-level investigation:** instrument active/spare deck identity and queue tier/entry ID for load, prefetch, Shaka error, recovery and promotion events (never tokens/cookies/URLs). Add a guard so the spare deck does not prefetch the exact same video ID that is currently playing; preserve an explicitly repeated item in the queue if the user requested it, but load it only when its turn arrives. Add regression tests for duplicate IDs in retained user queues and duplicate playlist/context rows, for no simultaneous same-ID active/prefetch loads, and for correct deck attribution when either engine fails. This is a cross-track dual-deck/prefetch reliability concern, not a song-specific fix.

**Third independent track reproducing the same initial failure — KAYTRANADA, “Intimidated” (`MK9hxakQMN8`):** At +1053.470s signed-in WEB SABR starts (140 kbps Opus; first audio after 1.347s). At +1059.631s, about 6.16 seconds later, Shaka 3016 occurs at 6.0s with 0.0s buffered and readyState 1. Recovery excludes WEB and selects signed-in MWEB; MWEB starts at +1060.316s and resumes at 6.0s. At +1149.718s, 89.402s after MWEB start, the log reports only `versions: video; no official pair`; Stats for Nerds still identifies MWEB SABR. This is not a stop/error event and does not prove MWEB ended. No later 1002, empty-response counter, fatal callback or explicit playback-stop event is present in the supplied excerpt.

Together with the Major Lazer and Calvin Harris traces, **three distinct tracks reproduce the same signed-WEB SABR → Shaka 3016 at approximately six seconds → signed-MWEB SABR recovery**. This strongly supports a systemic Windows WEB/SABR media-pipeline problem, not a recording-specific defect. The new KAYTRANADA excerpt does not show a same-ID second prefetch load, so it does not independently confirm that separate dual-deck clue. Compare the signed WEB and MWEB adapter/media-pipeline behaviour across recordings and establish whether MWEB is stable or merely postpones the failure.

**Required next investigation (Windows first):**
1. Capture the complete Debug log through and after the 0:59 failure, including the first Shaka error after MWEB starts.
2. Add privacy-safe diagnostics for every candidate 1002: error code, severity, whether `data[0]` exactly matches the adapter message, buffered end, counter before/after, online status, and whether the threshold triggers. Do not log stream URLs, tokens or cookies.
3. Verify that recovery after a dead MWEB stream excludes MWEB for this track and actually selects the next viable signed route; preserve playhead and age-restricted playback where possible. Do not simply force anonymous VISIONOS as a blanket workaround.
4. Test the merged main build on Danny's Windows PC with several real songs past 90 seconds. CI/unit tests are necessary but not sufficient.

**Separate full-screen regression:** the Audio selector and the full-screen layout still have inconsistent state inputs: `VideoQuality` reads persisted `videoOn`, while `FullScreenPlayer` derives `video` from `useHasVideo` and `theater` from `video && !showQueue`. Danny's screenshot shows the wrong full-screen presentation after installing PR #31. Track this separately in Issue #28; Audio mode must immediately render the audio-player layout and keep title, scrubber and transport visible in a Windows desktop viewport.

**Issue records:** [Issue #20 post-merge playback failure and new trace](https://github.com/densan24/Dechord/issues/20#issuecomment-8254563861); [Issue #28 full-screen Audio/layout regression](https://github.com/densan24/Dechord/issues/28#issuecomment-8254501016).


**Fourth independent recording — Metro Boomin, Future & Travis Scott, “CINDERELLA (RL LA 2024)” (\`aOKBxZ23hV4\`) — 31 Dec 2026:**
- \`+1296.063s\`: signed-in WEB SABR starts (itag 251, Opus 135 kbps); first audio after 2.998 s.
- \`+1302.292s\`: Shaka **3014** at playhead 5.6 s, buffered 0.0 s, readyState 1; WEB is refused and skipped.
- \`+1304.417s\`: signed-in MWEB SABR begins and resumes at 5.6 s.
- \`+4742.184s\`: later version-scan diagnostic; the accompanying Stats for Nerds snapshot still identifies MWEB SABR, Opus 135 kbps. This is 3,437.767 s (about 57m18s) after the MWEB handoff. It may indicate the player was still on MWEB at the later snapshot, but does **not** prove this exact recording played continuously for that whole interval; no explicit playback-state or track-transition events are included.

**Important new error distinction:** Shaka's official error reference defines 3014 as \`MEDIA_SOURCE_OPERATION_FAILED\`; \`error.data[0]\` is the media element's \`MediaError\` code and \`error.data[1]\` is the segment URI, if any. 3016 is a different code, \`VIDEO_ERROR\`. See [Shaka error reference](https://shaka-player.github.io/shaka-player-release/docs/api/shaka.util.Error.html). This is the fourth distinct recording showing early signed-WEB SABR failure and recovery to signed MWEB, but this trace's 3014 means the evidence now spans at least two Shaka media-pipeline error paths (3014 and 3016). The excerpt omits the raw \`error.data\`, so the underlying browser media error and triggering segment are unknown.

As with the earlier traces, this excerpt does not show a later 1002, the PR #31 empty-response counter/threshold, a fatal MWEB error, deck identity, or an explicit playback-stop event. **Next diagnostic requirement:** retain the structured Shaka error payload safely—3014 \`data[0]\` MediaError code and \`data[1]\` segment identity (redacted/hashed, never the private URI), plus 3016's browser error details—alongside deck, source/client, buffer and recovery state. Do not infer the root cause from the error number alone.

**Arena playback branch audit — 31 Dec 2026 (reviewed against current main):**
- Arena's remote branch arena/cb5c7f1a-dechord points to 547dfce098d1599478036c2c6b627386ea317d30. There is no PR for it and no GitHub Actions run associated with that head (checked both push and pull_request events). Arena reports local verification of 120 test files / 777 tests, typecheck and build; these results are agent-reported, not independently evidenced by GitHub CI.
- At this audit, main is f650ab4a87d05fa7b0eb0462a6f69b77a2c39ba4. Its resolver.ts still uses per-video/per-signed excludeClient only; its media-death recovery therefore excludes the failed client for the current track, not across subsequent tracks. Arena's 547dfce adds a 10-minute per-identity client cooldown that moves a media-death client to the back of the next resolver walk, retaining it as fallback. The code-level rationale is plausible and fits the repeated signed-WEB → signed-MWEB pattern, but it is a mitigation, not proof of why WEB's MSE/media pipeline fails.
- The branch comparison against current main is 5 commits ahead / 10 behind / diverged, with five unique commits: 5c7da3f (playlist/album routing and Innertube extractor; broader/non-playback scope), ad4e222 (SABR empty-response recovery and repeated Shaka error log suppression), 1f96548 (stalled-playhead watchdog), c74267a (page-wide Shaka scheme dispatcher routing requests to their owning deck), and 547dfce (cross-track client cooldown). Do not merge the diverged branch as-is. Rebase/port onto current main and keep the unrelated playlist/extractor work in a separate PR.
- The Cinderella excerpt has no 'prefetched next track ready' line; it does not independently support the two-deck scheme-registry race as the cause of that particular failure. The earlier Calvin Harris trace did show a same-ID spare-deck prefetch, so the dispatcher fix remains a separate evidence-backed investigation item, not a universal explanation for all four traces.
- Required integration check: current main includes PR #31's thresholded Shaka 1002 empty-response recovery. Arena's new coolClient call is only made for isMediaDeath (3014/3015/3016); the branch predates PR #31 and does not yet demonstrate that a thresholded, zero-buffer-progress 1002 failure on MWEB also cools that client across subsequent tracks. After rebasing, preserve PR #31's detector and cool the client only when the threshold declares the stream dead (not for ordinary SABR pacing). Add tests for WEB→MWEB and MWEB→next-client across consecutive tracks, signed/anonymous separation, cooldown expiry, and fallback when other clients refuse.
- Do not ship or mark fixed until the rebased PR has CI evidence and the resulting Windows build is tested with live YouTube playback across multiple tracks. Record whether later songs lead with MWEB/direct clients, whether 1002 recurs, and whether playback continues past 90 seconds. The underlying WEB 3014/3016 cause still needs the raw structured Shaka payload (data[0], plus safely redacted segment identity from data[1]).