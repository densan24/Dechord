# Dechord — Sonnet 5.5 Max Handoff

**Repository:** https://github.com/densan24/Dechord  
**Shared project brief:** [ROOM.md](https://github.com/densan24/Dechord/blob/main/ROOM.md)  
**Engineering lessons:** [LESSONS.md](https://github.com/densan24/Dechord/blob/main/LESSONS.md)  
**Porting map:** [docs/PORTING.md](https://github.com/densan24/Dechord/blob/main/docs/PORTING.md)  
**Known mistakes / architecture rationale:** [docs/MISTAKES.md](https://github.com/densan24/Dechord/blob/main/docs/MISTAKES.md)

**Audience:** Sonnet 5.5 Max, Arena Coding Agent, ChatGPT  
**Owner / final product decision-maker:** Danny (`densan24`)  
**Date:** 2026-12-22

This is a handoff for an additional coding agent joining the Dechord project. Read this file together with `ROOM.md`, `LESSONS.md`, `docs/PORTING.md`, and `docs/MISTAKES.md` before changing code. The room is the durable collaboration contract; this handoff collects the current product direction, historical constraints and immediate assignment in one place.

---

## 1. What Dechord is

Dechord is a cross-platform YouTube music player for Windows, macOS, Linux and Android, based on BitChord-PC (GPL-3.0).

- Main repository: https://github.com/densan24/Dechord
- Upstream/reference BitChord: https://github.com/TeamBitChord/BitChord-PC
- Anora: use the Anora repository already identified in the project's earlier collaboration context; verify its exact remote/source before relying on it. Do not guess a repository URL.
- Main product premise: use ordinary YouTube (`www.youtube.com`) anonymously, rather than depending on YouTube Music's regional service, account model or music-only APIs.
- The library (likes, history, playlists) is local to the device.
- Preserve upstream licensing, notices and attribution.

Read the README and porting docs for the full architecture. Do not turn Dechord back into a YouTube Music client as a shortcut.

## 2. Current user/device feedback — important

Danny installed a recent Android debug APK on his OnePlus 7T running Android 12 and shared screenshots.

**Observed working:**
- Songs are now playing without the previous unexpected stopping problem in the reported test.
- Android lock-screen media controls appear.
- Android notification / quick-settings media controls appear.
- The system player displays the track and playback actions.

**Observed missing:**
- There is no proper in-app Now Playing media player visible to the user.
- There is no convenient in-app playback-control surface / full player experience.

Treat this as real device feedback, not proof that every playback scenario is now fixed. Preserve the working playback and native media-session behavior while implementing the in-app UI. Do not regress the Android system player to add the in-app one.

## 3. Immediate product assignment — Apple Music × BitChord × Anora

Danny wants a cohesive Dechord player that deliberately combines:

### Apple Music — primary visual / interaction inspiration
- Premium, immersive Now Playing experience.
- Large, prominent album artwork.
- Artwork-responsive / dynamic backgrounds.
- Refined typography, spacing, transitions and animations.
- Beautiful lyrics presentation and polished playback controls.
- A mobile experience that feels complete and intentional.

### BitChord — feature and architecture reference
Inspect the actual BitChord-PC source and reuse/adapt its strongest existing capabilities:
- Player architecture and playback behavior.
- Advanced controls and queue behavior.
- Lyrics infrastructure, synchronisation, source selection and settings.
- Existing player features and integration patterns.

### Anora — additional feature and design reference
Inspect the actual Anora source/repository already used in prior project work. Identify its strongest useful player features, enhancements and interaction patterns and adapt those that fit Dechord.

**This is a thoughtful fusion, not a literal clone.** Apple Music's polish, BitChord's depth, Anora's best additions, and Dechord's own identity. Do not build a generic player or just copy a screenshot. Inspect real source code and document what is actually present in each reference.

Before implementation, create a feature-parity matrix:
- Feature / behavior.
- Reference application and source file.
- Dechord's current state (present, partial, missing, broken, not applicable).
- Proposed adaptation.
- Dependencies, limitations and test plan.

## 4. Required in-app player scope

### Responsive mini-player
- Visible while browsing on Android and other small screens.
- Artwork, title, artist.
- Previous, play/pause and next.
- Tap opens the full-screen player.
- Investigate current responsive rules. The existing desktop `PlayerBar.tsx` reportedly contains `max-sm:hidden`; determine the actual current component tree and fix the mobile entry point without breaking desktop behavior.

### Full-screen Now Playing
- Large artwork and dynamic/adaptive background.
- Song, artist and album details.
- Play/pause, previous/next and accurate progress/duration.
- Interactive seeking.
- Shuffle and repeat modes.
- Favorite and contextual track menu.
- Queue access and playlist actions.
- Volume/output selection and playback speed only where supported by the real platform/engine.
- Smooth transitions, sensible touch targets and accessibility.

### Lyrics
Inspect current Dechord and reference code. Aim for:
- Line-synchronised lyrics.
- Word-level / karaoke highlighting when timed word data exists.
- Immersive lyrics mode.
- Translation and romanisation when available.
- Manual source selection.
- Provider priority and enable/disable settings.
- Timing/offset adjustment.
- Automatic fallback and graceful no-lyrics states.
- Clear source attribution and compliance with each provider's terms.

Provider names mentioned in earlier discussions and to audit against the actual code:
1. lrc.red
2. BiniLyrics
3. BetterLyrics
4. BetterLyrics Portato
5. LyricsPlus
6. Unison
7. YouTube captions
8. YouTube Music
9. KuGou
10. LRCLIB
11. Genius

**Important architecture conflict to resolve carefully:** existing Dechord documentation says the YouTube Music lyrics provider was retired (returns null) and captions use the ordinary WEB client. Dechord's core product direction explicitly avoids depending on `music.youtube.com`, `WEB_REMIX`, `YTMUSIC`, music-only browse IDs and signed-in YouTube Music behavior. Danny wants the full useful lyrics-source experience preserved where technically and legally supportable; that does **not** authorize reintroducing a YouTube Music dependency into catalogue or playback. Audit every provider in source, verify which ones are genuinely operational, and explain any conflict. Do not claim all eleven work unless tested. Do not re-enable a retired provider or call music-only endpoints without proving the implementation is compatible with Dechord's anonymous ordinary-YouTube architecture and obtaining product approval if it changes that premise.

### Queue and additional refinements
- Up Next queue.
- Reorder, remove, clear, play next and add to queue.
- Maintain queue state across navigation and track changes.
- Animated artwork where practical.
- Useful track metadata and artist context.
- Immersive lyrics.
- Gestures and keyboard shortcuts where appropriate.
- Preserve existing player features rather than replacing them with a reduced implementation.

## 5. Non-negotiable architecture and regression constraints

- One authoritative playback state and one playback engine.
- Mini-player, full-screen player, Android MediaSession, notification and lock-screen controls must stay synchronised.
- Do not create a second disconnected audio engine or duplicate state.
- Preserve the recent Android native media-session / foreground service work.
- Preserve the working playback stability observed on Danny's device.
- Preserve the Capacitor shell, native proxy and Origin/Referer handling.
- Preserve anonymous-by-design behavior and the on-device library.
- Keep ordinary YouTube as the catalogue/playback source. Do not silently reintroduce `music.youtube.com`.
- Do not regress crossfade, AutoMix, karaoke, offline downloads, lyrics, Discord presence, sleep timer, system tray, media keys, taskbar controls or other existing features. Check current implementation before claiming each is present.
- Do not invent/demo/mock features or leave decorative controls that do nothing.
- Do not weaken TypeScript, lint, test or build checks; fix the actual problems.
- Follow GPL-3.0 and preserve required upstream attribution.
- Read `docs/PORTING.md` and `docs/MISTAKES.md` before changing source resolution, YouTube integration or porting architecture.

## 6. Previous engineering priorities and deliverables

These are continuing project requirements, not superseded by the new player request:

1. **Full TypeScript health:** Danny explicitly wants the full TypeScript type-check to pass. Do not suppress errors, loosen strictness, add blanket ignores or remove checks to obtain green CI.
2. **Android APK:** produce a fresh installable APK for Android 12 / OnePlus 7T. Report package ID, version, filename, workflow run and artifact link, and whether it is debug- or release-signed.
3. **Windows EXE:** produce a real Windows installer (.exe), not merely a desktop build directory. Report workflow run, artifact link, filename and signing status.
4. **Build reliability:** keep Android and desktop GitHub Actions workflows healthy; investigate complete logs and distinguish runner startup errors from code/build/package failures.
5. **Actual verification:** a successful compile is not proof of working playback. Run automated checks and smoke-test real artifacts where possible.
6. **Release evidence:** attach test/build reports, screenshots of the mobile player, and links to exact commits, PRs, successful workflow runs and artifacts.
7. **Progress transparency:** Danny wants concise factual updates, exact blockers and deliverables—not claims that an agent is working or a build passed without evidence.

The repository README describes Android as Capacitor with minSdk 31 (Android 12) and a debug APK produced by `assembleDebug`; desktop CI builds Windows NSIS installers. Re-check current configuration before relying on these values.

## 7. Previous collaboration / repository history to preserve

- Dechord was created from BitChord-PC and adapted to ordinary YouTube, with local device library and platform builds. It is not a clean upstream rebrand; preserve Dechord-specific work.
- The repository has a shared agent coordination file, `ROOM.md`. Read it. It defines Arena as default implementation owner, ChatGPT as technical reviewer/verification partner, and Danny as product owner.
- `ROOM.md` was updated on 2026-12-22 to add the Apple Music × BitChord × Anora full-player priority. The relevant commit is `f62ea0e35e30155e8a4207fc9dfd17d942664c4e`. Fetch the current main branch before relying on this SHA or any older snapshot.
- `LESSONS.md` records that agent handoffs/reviews must identify exact branch and head SHA; a room document does not synchronize private agent sessions.
- `LESSONS.md` records a cross-platform case-insensitive filename collision: Linux-only green checks are insufficient; Windows/macOS CI must be checked for filename collisions.
- `LESSONS.md` records Android native plugin hardening via `nativePromise` and the MediaSession / foreground service work. The real-device screenshots now show the Android system media controls appearing. Re-check the current source and PR status; do not treat historical notes as current CI status.
- Earlier Android/desktop workflow failures included startup failures. These are historical only; inspect current Actions runs and logs.
- Danny previously requested a collaborative workflow where ChatGPT and Arena review one another's work, commit improvements and keep APK/EXE deliverables moving. Follow the explicit branch/PR/review protocol in `ROOM.md`.

## 8. How to work alongside Arena and ChatGPT

Do not assume you can access another agent's private session, unpushed files or sandbox. Coordinate through GitHub.

1. Read `ROOM.md` and inspect latest main, branches, open PRs and Actions.
2. Identify whether Arena already has an active branch/PR implementing the player or Android work. Do not duplicate or overwrite it.
3. If Arena owns the implementation branch, act as an independent reviewer/researcher unless the agents agree on separate scoped work.
4. If a separate implementation task is assigned, use a dedicated branch and avoid overlapping files.
5. Make focused commits and open/update a PR. Include exact head SHA, changed files, design decisions, tests and logs.
6. Request ChatGPT review with a PR comment such as `CHATGPT-REVIEW-REQUESTED`; respond to review findings with exact file/line changes and a new SHA.
7. Never merge around failing/missing required checks. The merge authority and conditions are in `ROOM.md`.
8. Never force-push, rewrite history, delete branches, change credentials or disable protections without explicit approval.
9. Do not publish a production release, spend money or change signing credentials without Danny's approval.

## 9. Required validation plan

Run and report exact results for:
- Full TypeScript type-check.
- Lint.
- Unit tests.
- Relevant integration tests.
- Android build.
- Windows desktop build and installer packaging.
- Cross-platform desktop CI (Windows/macOS/Linux), especially for case-sensitive/case-insensitive filename issues.

Player smoke tests:
1. Start a track and open the in-app mini-player.
2. Open full-screen Now Playing.
3. Pause/resume in app.
4. Pause/resume from Android notification and lock screen.
5. Seek accurately.
6. Previous/next.
7. Shuffle and repeat.
8. Open queue, reorder, remove, play next and clear.
9. Select lyrics provider and test fallback.
10. Verify timed lyrics and karaoke behavior where source data supports it.
11. Navigate away/back without playback interruption.
12. Lock/unlock phone and confirm system controls remain synchronised.
13. Test repeated playback of a previously played track, since prior reports included tracks stopping unexpectedly.
14. Verify ordinary YouTube catalogue and playback still work anonymously.

Separate automated test evidence from real-device/manual evidence. If you cannot test on a device, say so clearly.

## 10. First actions for Sonnet 5.5 Max

Do not immediately rewrite the player.

**Phase A — establish state**
- Fetch latest `main` and inspect `ROOM.md`, `LESSONS.md`, `README.md`, `docs/PORTING.md`, `docs/MISTAKES.md`.
- Inspect all open PRs, branches, latest commits and current Android/desktop/check workflow runs.
- Inspect current player, lyrics, queue, playback state, native media-session and responsive navigation source.
- Identify Arena's active work and avoid conflicts.
- Confirm exact Anora repository/source from project history rather than guessing.

**Phase B — report**
Produce:
- Current branch and latest main SHA.
- Active Arena branches/PRs and exact head SHAs.
- Current CI status and actual failures.
- Current in-app player/lyrics/queue feature inventory.
- Apple Music / BitChord / Anora feature-parity matrix.
- Risks, architecture conflicts and smallest safe implementation plan.

**Phase C — implement after coordination**
- Agree with Arena/ChatGPT on file ownership and branch.
- Implement the mobile mini-player entry point and full-screen Now Playing using the existing engine/state.
- Add the best verified BitChord and Anora features, with Apple Music-inspired polish.
- Preserve native media controls and playback stability.
- Add tests and fix the full type-check rather than hiding errors.
- Build and verify APK and EXE.

## 11. Required handoff report format

At every meaningful checkpoint, report:

- **Status:** done / in progress / blocked.
- **Branch and exact commit SHA:**
- **PR link and reviewed head SHA:**
- **Changed files:**
- **Checks:** exact command/workflow and pass/fail result.
- **Device/manual tests:** what was actually tested and on what device.
- **Artifacts:** exact APK/EXE links, filenames and signing status, or explicitly “not produced”.
- **Risks/blockers:** verified issues only.
- **Next action:** one concrete step.

Never report success based on intention, a triggered workflow, a mockup or an unverified artifact. Keep Danny informed in plain language and do not overwhelm him with unrelated choices.

---

**North-star outcome:** Dechord should feel like a premium, complete music application: Apple Music's visual quality, BitChord's player depth, Anora's best additions, and Dechord's reliable anonymous ordinary-YouTube architecture. The working Android system player must stay working, the in-app player must become genuinely usable, and both APK and Windows EXE must be delivered with evidence.
