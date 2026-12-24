# ARENA AI --- DECHORD ENGINEERING MASTER HANDOFF

**Audience:** Arena AI and any engineering agents working under Arena's
coordination\
**Owner / final acceptance:** Danny\
**Date:** 23 December 2026\
**Repository:** https://github.com/densan24/Dechord\
**Mobile design reference:** https://github.com/kushagrasinghx/BitChord\
**Coordination file:** `ROOM.md`

> **Instruction to Arena:** Read this document in full before making
> changes. Treat it as the consolidated source of Danny's requested
> fixes, improvements, engineering standards, and release requirements.
> Then inspect the live repository, `ROOM.md`, open issues, branches,
> pull requests, and current CI/build state. Do not assume that an item
> is fixed because it was previously attempted or because a build
> passed.

------------------------------------------------------------------------

## 0. Mission and expected outcome

Deliver a stable, polished Dechord music application for Android and
Windows.

Danny's current test device is an **Android 12 OnePlus 7T**. The current
installed Android build still has user-visible problems:

1.  Google / YouTube account connection does not complete; the UI still
    reports `ready · not signed in`.
2.  Android notification / Quick Settings previous, pause and next
    controls are visible but do not reliably control playback.
3.  The mini-player overlaps the Settings gear when full-screen /
    expanded navigation is enabled.
4.  Mobile navigation should be redesigned in the style and interaction
    spirit of the latest BitChord phone app.

There are also previously requested playback reliability, player, queue,
lyrics, integration, quality, and release requirements in this handoff.
Preserve working functionality while addressing them.

**This is an implementation and verification assignment, not a request
for another analysis-only report, mockup, or cosmetic patch.**

------------------------------------------------------------------------

## 1. P0 --- Fix Android media controls and background playback

### Current observed failure

Android displays a Dechord media card with track artwork, metadata,
progress, and previous / pause / next controls. However, pressing those
controls does not reliably affect the actual playback.

A visible media card is not proof that its controls work.

### Required investigation

Trace the complete event path:

`Android MediaSession callback → PlaybackService → DechordMediaPlugin → Capacitor event delivery → JavaScript player state/store → actual playback engine`

Inspect, test, and instrument:

-   MediaSession callback registration and active-session lifecycle.
-   `PlaybackService` callback forwarding.
-   `DechordMediaPlugin` listener registration and teardown.
-   Capacitor retained-event behaviour and listener registration timing.
-   WebView backgrounding/suspension and process lifecycle.
-   Static listener references that may point to destroyed or recreated
    plugin instances.
-   Whether JavaScript is available when Android dispatches an action.
-   Whether player-store actions actually command the audio engine.
-   Whether state updates are sent back to Android after every action.
-   Duplicate sessions, stale metadata, stale playback state, and race
    conditions.

Do not guess at the cause. Reproduce it, identify the failing link, and
document evidence.

### Acceptance criteria

-   Play works from Android system media controls.
-   Pause works from Android system media controls.
-   Next advances to the correct next queue item.
-   Previous returns to the correct previous item.
-   Controls work from Quick Settings / notification shade.
-   Controls work from the lock screen.
-   Controls work when Dechord is backgrounded.
-   Bluetooth/headset media buttons work where supported.
-   Metadata, artwork, duration, elapsed progress, and playback state
    remain synchronized.
-   The app resumes in a coherent state when brought back to the
    foreground.
-   No stale or duplicate media sessions remain.

If JavaScript cannot reliably process actions while the app is
backgrounded, implement a robust architecture that handles the lifecycle
correctly. Do not merely retry event delivery or add a visual
workaround.

### Tests and device verification

Add meaningful automated tests for action routing, plugin lifecycle,
event delivery, player-store handling, and synchronization. Run them,
build a fresh APK, and test on Danny's OnePlus 7T. Report emulator/CI
results separately from real-device results.

------------------------------------------------------------------------

## 2. P0 --- Google authentication and YouTube account/library integration

### Current observed failure

The app still shows `ready · not signed in`. Danny cannot connect his
Google / YouTube account.

The screenshot also shows `Browser only`. Establish exactly what this
status refers to before changing the implementation. It may describe an
extension/browser connection rather than Google authentication.

### Required investigation and implementation

1.  Find the exact component and state source responsible for
    `ready · not signed in` and `Browser only`.
2.  Establish whether Google sign-in is implemented, stubbed,
    extension-only, unavailable in the Android shell, or failing due to
    configuration/callback handling.
3.  Identify the intended user experience and the actual supported
    Google / YouTube APIs.
4.  Implement a supported OAuth flow for Android if account sign-in is
    intended to be supported.
5.  Use a secure system-browser authorization flow and a valid
    redirect/callback mechanism. Do not attempt unsupported Google OAuth
    inside an embedded WebView.
6.  Persist and refresh the session securely using supported platform
    mechanisms.
7.  Verify account status after sign-in and after app restart.
8.  Verify the intended YouTube account/library and playlist functions
    end-to-end.
9.  Clearly document required Google Cloud configuration, OAuth client
    setup, scopes, API enablement, consent-screen requirements, and any
    user action or credentials Danny must provide through a secure
    configuration process.

### Important API/product distinction

Signing into Google does **not** automatically provide a supported
YouTube Music API. Do not fake a signed-in state, claim unsupported
access, request that Danny paste passwords or tokens into an issue/chat,
or imply that YouTube Music playlist/library access is solved merely
because OAuth succeeds.

Document precisely which features work, which APIs/scopes they rely on,
and any remaining limitations.

### Acceptance criteria

-   Danny can complete the supported Google sign-in flow on Android.
-   The UI reports the real authenticated state.
-   Session persists appropriately across app restarts.
-   Sign-out and re-authentication behave correctly.
-   The intended YouTube account/library functionality is actually
    tested.
-   No credentials or tokens are exposed in logs, source control,
    issues, or chat.

------------------------------------------------------------------------

## 3. P1 --- Playback reliability and regression fixes

Danny previously reported that tracks which had played correctly before
can later stop or fail when replayed. The problem is not simply cycling
through the same song; it includes replaying a previously successful
track and having playback stop unexpectedly.

Investigate the complete playback lifecycle:

-   Selecting and replaying a track.
-   Reusing or replacing the active audio source.
-   Queue transitions and end-of-track handling.
-   Player state transitions and stale references.
-   Audio element / engine cleanup and reuse.
-   Network interruptions and recoverable source failures.
-   Background/foreground transitions.
-   Repeated play/pause and rapid track changes.
-   Error handling and recovery after a failed attempt.

### Acceptance criteria

-   A track that played successfully can be played again reliably.
-   Replaying the current track does not leave the player stuck.
-   Moving between tracks does not cause unexpected stops.
-   Recoverable failures have a sensible retry/recovery path.
-   Player state reflects actual audio output rather than optimistic UI
    state.
-   Regression tests cover repeated playback, source replacement, queue
    transitions, and recoverable errors.

Preserve the existing YouTube playback/proxy architecture and local
library. Do not remove features or introduce YouTube Music as a required
playback client to make a test pass.

------------------------------------------------------------------------

## 4. P1 --- Full player, mini-player, queue, and playback features

Preserve and improve the complete music-player experience.

Required functionality:

-   Mini-player with artwork, title, artist, and playback state.
-   Full-screen now-playing view.
-   Consistent state between mini-player, full player, queue, and
    Android media session.
-   Up Next queue display and queue management.
-   Working previous, play/pause, and next.
-   Shuffle and repeat controls with correct state.
-   Playback progress and seeking.
-   Playback speed controls, where supported.
-   Audio quality controls, where supported by the source.
-   Audio output/device selection where supported.
-   Reliable transitions between compact and expanded player.
-   Correct handling of loading, buffering, unavailable tracks, and
    playback errors.

Do not ship decorative controls that do not perform their advertised
actions. Clearly mark genuinely unsupported features rather than
pretending they work.

------------------------------------------------------------------------

## 5. P1 --- Lyrics system: providers, synchronization, and display

Danny wants a richer lyrics experience, including synchronized and
karaoke-style lyrics.

Investigate and, where technically and legally supported, integrate a
provider-based lyrics architecture with graceful fallbacks.
Providers/sources previously requested for investigation include:

1.  LRCLIB
2.  lrc.red
3.  BiniLyrics
4.  BetterLyrics
5.  BetterLyrics Portato
6.  LyricsPlus
7.  Unison
8.  YouTube captions
9.  YouTube Music lyrics
10. KuGou
11. Genius

Do not assume every source offers a public API or permits every form of
use. Verify provider availability, terms, attribution requirements, rate
limits, and technical feasibility before integration.

### Desired lyrics experience

-   Synchronized lyrics when timestamped data is available.
-   Word-by-word highlighting when word-level timing exists.
-   Line-level synchronization as a fallback.
-   Karaoke-style display.
-   Accurate seeking/offset adjustment where appropriate.
-   Source selection and provider fallback.
-   Translation and romanization when data is available.
-   Graceful unavailable/no-lyrics state.
-   Lyrics timing remains aligned when playback is paused, resumed,
    seeked, or changes speed.

Do not fabricate word-level timestamps from line-level lyrics. Preserve
attribution and provider requirements.

------------------------------------------------------------------------

## 6. P1 --- Mobile navigation redesign inspired by BitChord Mobile

### Reference

Use the current **BitChord phone application**, not the BitChord-PC
desktop application:

https://github.com/kushagrasinghx/BitChord

Study these reference implementations:

-   https://github.com/kushagrasinghx/BitChord/blob/main/app/src/main/java/com/music/bitchord/ui/components/GlassNavBar.kt
-   https://github.com/kushagrasinghx/BitChord/blob/main/app/src/main/java/com/music/bitchord/ui/components/FloatingBottomBar.kt
-   https://github.com/kushagrasinghx/BitChord/blob/main/app/src/main/java/com/music/bitchord/ui/components/MiniPlayer.kt
-   https://github.com/kushagrasinghx/BitChord/blob/main/app/src/main/java/com/music/bitchord/ui/components/floatingtabbar/FloatingTabBar.kt

Study the current source before implementation. These are Kotlin/Android
references; build an idiomatic React/TypeScript/Capacitor equivalent for
Dechord rather than blindly copying platform-specific code.

### Requested design direction

-   Floating, translucent/glass-style bottom navigation.
-   Mini-player integrated into the navigation composition.
-   Expanded now-playing/player accessory above the tab bar.
-   Compact/inline player state when navigation collapses.
-   Smooth, restrained expand/collapse transitions.
-   Scroll-aware behaviour: scrolling down can compact the
    player/navigation; scrolling up or tapping can reveal it.
-   Search is easy to reach.
-   Settings and account access remain obvious and accessible.
-   Respect Android gesture navigation and three-button navigation safe
    areas.
-   Maintain Dechord's visual identity; use BitChord as an
    interaction/layout reference, not a branding copy.

### Preserve all existing destinations

-   Home
-   New / Explore
-   Search
-   Recently Played
-   Artists
-   Saved
-   Liked Songs
-   Made for You
-   Downloads
-   Playlists
-   Settings
-   Account controls

Do not silently remove routes or make important library sections
unreachable. If destinations are grouped, provide a clear and
discoverable route to every one.

### Scope

Keep desktop navigation unchanged unless a shared change is demonstrably
safe and beneficial. Prioritize phone/native responsive breakpoints.

------------------------------------------------------------------------

## 7. P1 --- Fix Settings gear being obscured by mini-player

### Confirmed user report

When full-screen / expanded navigation is enabled, the mini-player
overlaps the Settings gear at the bottom of the mobile sidebar. The gear
becomes difficult or impossible to access.

### Current areas to inspect

Previously inspected Dechord structure included:

-   `app/src/shell/AppShell.tsx`
-   `app/src/shell/Sidebar.tsx`
-   `app/src/shell/MiniPlayer.tsx`

Re-check the current branch before relying on these paths or
assumptions.

### Required fix

-   Settings must remain visible and tappable whenever the
    drawer/navigation is open.
-   Navigation content should scroll independently.
-   Footer actions should be pinned in a reserved, safe-area-aware
    region.
-   Reserve sufficient space for the mini-player and bottom navigation.
-   Correct stacking, layout sizing, pointer/touch hit targets, and
    safe-area insets together.
-   Respect both Android gesture navigation and three-button navigation.
-   Do not use a z-index-only fix that draws the gear above the player
    while leaving it obstructed or untappable.
-   Avoid changing desktop layout unnecessarily.

### Acceptance tests

Test at a phone-sized viewport around 360 × 800 and on the OnePlus 7T.
Verify with mini-player visible/hidden, expanded/collapsed navigation,
and full-screen navigation enabled. Confirm the Settings control can
actually be tapped.

------------------------------------------------------------------------

## 8. P1 --- YouTube Music removal/client impact and playlist retrieval

Danny specifically raised the concern that YouTube Music was removed as
a client and asked whether playlist retrieval could be obtained through
YouTube itself.

Investigate this separately from ordinary playback:

-   Identify what was removed and why.
-   Determine whether the app uses YouTube Music as a source, client,
    library provider, or metadata provider.
-   Check whether ordinary YouTube account/API functionality can support
    the intended playlist retrieval.
-   Identify the supported authorization scopes and API limitations.
-   Preserve the existing playback path.
-   Do not reintroduce an unstable or unsupported client without
    demonstrating why it is necessary.
-   Document the difference between YouTube playlists, YouTube Music
    library/liked songs, and music playback.

The desired outcome is a reliable, maintainable account/library
integration without destabilizing the playback engine.

------------------------------------------------------------------------

## 9. P1 --- TypeScript, tests, code quality, and collaboration

These are standing engineering requirements from Danny:

-   Full TypeScript type-check must pass.
-   Do not weaken, bypass, or suppress errors merely to get a green
    check.
-   Fix the underlying type problems.
-   Run the full relevant test suite.
-   Add regression tests for every reported bug.
-   Run Android and desktop builds.
-   Preserve existing functionality and compatibility.
-   Review current PRs and branches before duplicating work.
-   Avoid conflicting parallel implementations.
-   Coordinate through `ROOM.md`.
-   Keep `ROOM.md` current with decisions, task ownership, changed
    files, test evidence, blockers, and handoffs.
-   Commit meaningful, working changes.
-   Open focused PRs with clear descriptions and test evidence.
-   Review other agents' work and contribute improvements where useful.
-   Do not merge untested or conflicting changes.
-   Keep issue/PR status honest. CI passing is not the same as device
    acceptance.

### Agent collaboration

Arena should coordinate other available coding agents for independent
investigation, implementation, and review where useful. Split work into
clear ownership areas, avoid two agents editing the same files without
coordination, and reconcile changes before merging.

------------------------------------------------------------------------

## 10. P1 --- Release deliverables: Android APK and Windows EXE

Danny explicitly wants both release artifacts.

### Android

-   Produce a fresh installable release APK.
-   Maintain Android 12 compatibility.
-   Validate installation and launch on the OnePlus 7T.
-   Test Google authentication, playback, notification controls,
    lock-screen controls, navigation, Settings access, and safe-area
    layout on the actual device.
-   Provide the actual artifact link and build/version information.

### Windows

-   Preserve the Windows desktop application.
-   Produce a working Windows EXE/release package.
-   Verify the desktop build and core functionality.
-   Do not let Android-only navigation or native changes break desktop.
-   Provide the actual artifact link and build/version information.

Do not claim either deliverable exists until the artifact has actually
been built and its location/link verified.

------------------------------------------------------------------------

## 11. Required test matrix

At minimum, report the following separately:

  -----------------------------------------------------------------------
  Area                                Required evidence
  ----------------------------------- -----------------------------------
  TypeScript                          Full type-check command and result

  Unit/integration tests              Commands, pass/fail counts,
                                      relevant failures

  Android build                       Build command, variant, result

  Android installation                Actual install and launch on
                                      Android 12

  Media controls                      Previous/play/pause/next from shade
                                      and lock screen

  Background playback                 App backgrounded and screen locked

  Playback reliability                Replay and repeated track-change
                                      regression tests

  Authentication                      Sign-in, callback, session
                                      persistence, sign-out

  YouTube integration                 Actual account/library/playlist
                                      behaviour and API limitations

  Navigation                          Every destination reachable

  Settings overlap                    Gear visible and tappable in the
                                      reported layout

  Lyrics                              Provider fallback and
                                      synchronization tests

  Windows                             EXE/package built and launched

  Release artifacts                   Verified downloadable APK and EXE
                                      links
  -----------------------------------------------------------------------

Clearly label results as: - Automated test - Emulator test - Local
build - Actual-device test - User acceptance test

Do not conflate these categories.

------------------------------------------------------------------------

## 12. Existing GitHub tracking

Repository: https://github.com/densan24/Dechord

Existing issues created for Danny:

-   **Issue #15 --- Android sign-in and media controls:**
    https://github.com/densan24/Dechord/issues/15
-   **Issue #16 --- Mobile navigation redesign and Settings gear
    overlap:** https://github.com/densan24/Dechord/issues/16

Check the current live state of these issues and existing PRs before
opening more. Update the existing issues or split work only when that
improves tracking. Do not create duplicate tickets for the same bug.

Previously discussed Android media-session work includes merged PR #13;
verify the actual current repository history and implementation rather
than assuming the old implementation is still unchanged.

------------------------------------------------------------------------

## 13. Execution order

Use this order unless repository evidence reveals a dependency that
requires a different sequence. If changing the order, document why.

1.  Inspect repository, `ROOM.md`, current branches, PRs, issues, and
    CI.
2.  Reproduce and diagnose Android media-control failure.
3.  Reproduce and diagnose playback stopping/replay failure.
4.  Diagnose Google sign-in and YouTube account/library integration.
5.  Fix native media-session action routing and background lifecycle.
6.  Fix Settings gear overlap and safe-area layout.
7.  Implement BitChord-inspired mobile navigation while preserving all
    routes.
8.  Improve full player, mini-player, queue, and lyrics integration.
9.  Run full TypeScript type-check and fix all errors.
10. Run regression tests and Android/Windows builds.
11. Produce APK and EXE artifacts.
12. Validate on the OnePlus 7T and Windows environment.
13. Update `ROOM.md`, issues, PRs, and final engineering report.

Parallelize independent investigations if helpful, but coordinate file
ownership and integration.

------------------------------------------------------------------------

## 14. Required progress reports

For each meaningful update, report:

1.  What was investigated.
2.  What was actually changed.
3.  Root cause discovered, if known.
4.  Commit SHA and PR/issue links.
5.  Tests/builds executed and exact results.
6.  Remaining failures and blockers.
7.  Whether the result is CI-only, emulator-tested, or device-tested.
8.  Next concrete task.

At final handoff, include:

-   Root cause and fix for every reported bug.
-   Changed files and relevant commits.
-   PR links and merge status.
-   Full TypeScript result.
-   Test results and remaining failures.
-   Android APK link.
-   Windows EXE link.
-   Actual-device validation results.
-   Known API/provider limitations.
-   Remaining work, if any.

------------------------------------------------------------------------

## 15. Definition of done

Dechord is not done merely because it compiles or displays a polished
interface.

Danny must be able to:

1.  Install the Android APK on his OnePlus 7T.
2.  Connect his supported Google account.
3.  Access the intended YouTube account/library and playlist
    functionality.
4.  Play music reliably, including replaying previously played tracks.
5.  Control playback from Quick Settings, notifications, lock screen,
    and supported headset controls.
6.  Use the mini-player, full player, queue, and lyrics features without
    state inconsistencies.
7.  Navigate all mobile sections using the redesigned navigation.
8.  Open Settings without the mini-player obstructing it.
9.  Use the Windows release without regressions.
10. Receive real APK and EXE artifacts.

**Final acceptance belongs to Danny after he installs and tests the
deliverables. Keep unresolved work visible; never report a requested
feature as complete without evidence.**

------------------------------------------------------------------------

# ARENA --- FIRST ACTION

Read this handoff and `ROOM.md`. Inspect the live GitHub repository,
existing PRs/issues, and current builds. Reconcile this document with
the actual current implementation, then begin execution.

Do not reply with only a summary of this document. Use it as the working
engineering brief, update `ROOM.md`, assign clear ownership, and deliver
tested commits and release artifacts.

**Primary goal: a reliable Dechord release for Android and Windows ---
not just a green CI badge.**