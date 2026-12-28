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

### 2026-12-21 — Android: plugin calls hardened via `nativePromise`; the APK gains a real media session
- **Area:** Android shell (`app/src/shell/native.ts`, `app/src/shell/nativeMedia.ts`, `android/`).
- **Symptom:** on the phone, no lock-screen / notification / quick-settings media player, and playback keeps failing.
- **Verified (static, shipped `Dechord-11-merge-debug.apk`):** the web bundle does not include `@capacitor/core` (no `registerPlugin`), so the page must reach plugins through the injected Capacitor bridge; and the APK had no `MediaSession`/foreground service/notification at all — the manifest declared the permissions only. That absence is the "no media player" gap.
- **Refuted by device evidence:** the claim that `Capacitor.Plugins.DechordProxy` was therefore `undefined`, so `installNativeShell()` returned null and the loopback proxy never installed. `window.dechordNative` is set only after `Plugins.DechordProxy.base()` resolves (`native.ts`), and native-shell detection was confirmed on a real phone with the PR #10 APK — that path did resolve. (Capacitor also injects per-plugin shims at runtime; they are generated in the dex, so a web-bundle grep cannot see them.)
- **Fix / decision:** reach plugins through `nativeCall`/`nativeListen` (`Capacitor.nativePromise` / `addListener`, keeping the `Plugins` path when present) as hardening for either layout; add `PlaybackService` (MediaSession + media notification, foreground service) and `DechordMediaPlugin`; request `POST_NOTIFICATIONS`; Back moves the task to background instead of finishing the activity.
- **Regression coverage:** `native.test.ts` covers the `nativePromise` path. Lock-screen behaviour is device-only; verify on a real phone.
- **Caveats:** Java was not compiled locally (no Android SDK); CI is the first compile. Audio still plays in the WebView.
- **Evidence:** branch `fix/android-media-session` (this PR).

### 2026-12-22 — A Tailwind class written against `${` is never generated
- **Area:** app styling.
- **Symptom:** on phones the full-screen player's artwork was tiny and the controls overflowed; the queue's bottom fade, the grabber cursor and the lyric-settings top padding were also missing.
- **Verified cause:** Tailwind scans source text; a class written directly before a template placeholder (`…max-md:[--art:…]${theater ? …}`) is read as part of one token, so no CSS is emitted. Typecheck, tests and build stay green.
- **Fix / decision:** always put a space before `${` in `className` templates.
- **Regression coverage:** `app/src/styles/classNames.test.ts` fails on a glued class.
- **Caveats:** for classes built at runtime, check the built CSS (`app/dist/assets/*.css`).
- **Evidence:** branch `arena/d334ca6d-dechord` (this PR).

### 2026-12-22 — Extension-only features fail silently in the APK
- **Area:** Android shell / data fetching.
- **Symptom:** KuGou and Genius lyrics and Apple artist art and animated artwork never appeared in the APK, with no error.
- **Verified cause:** hosts without CORS headers were only reachable through the browser extension (`lyrics.fetch`); the APK has no extension (`getBridge()` is null there), so each lookup returned null.
- **Fix / decision:** `lyricsGet` asks those hosts, and the direct lyric hosts the extension retries, with a native `CapacitorHttp` GET, from a fixed origin list only.
- **Regression coverage:** `app/src/lyrics/http.test.ts`.
- **Caveats:** not verified on a device or against the live hosts (no network to them in the build sandbox). Any new extension-only fetch needs its own native path.
- **Evidence:** branch `arena/d334ca6d-dechord` (this PR).

### 2026-12-23 — YouTube caps some sessions at about a minute, and the session outlives a restart
- **Area:** playback (`app/src/playback/youtube/`).
- **Symptom:** on Windows, songs stop from a few seconds to about a minute in (PR #14 comments).
- **Verified cause:** not yet confirmed on an affected PC. Other projects measured it: some visitors are put in an experiment (`fexp=52227522` in the stream URL) whose VISIONOS URLs answer 403 past about the first minute, and the assignment follows the visitor data. YouTube.js keeps one visitor in IndexedDB, so a capped one was reused for every song and every start. What is verified here: a single 403, 404 or expired URL ended the song on the old code.
- **Fix / decision:** URLs carrying the experiment are refused and resolved again with a new visitor; a failed segment is retried, then the stream is resolved again and carries on from the same second, within a budget (`streamHealth.ts`, `resolveStream.ts`, `engine.ts`).
- **Regression coverage:** `streamHealth.test.ts`, `resolveStream.test.ts`, `engineRecovery.test.ts` (17 of its 19 tests fail on the old code).
- **Caveats:** measured against a stand-in for the server, in the installed Windows app and in the APK, not against YouTube. If every visitor is capped the song still ends with an error.
- **Evidence:** PR #17; OpenTubeX PR 4325; `docs/youtube-playback.md`, "When a stream stops".

### 2026-12-23 — Android's WebView has no `navigator.mediaSession`
- **Area:** Android media controls (`app/src/state/player.ts`).
- **Symptom:** the Quick Settings card showed the song, but its buttons did nothing (#15).
- **Verified cause:** the listener for the native buttons was registered after `if (!('mediaSession' in navigator)) return;`. WebView never has that API (Chromium switches it off there), so the listener was never registered in the app, while metadata, sent from elsewhere, still arrived.
- **Fix / decision:** native listeners are registered before any browser feature check. Never put native code behind a web API's presence.
- **Regression coverage:** `playerMediaKeys.test.ts` runs with `mediaSession` deleted from `navigator`.
- **Caveats:** pressed for real on Android 14 and 16 emulators (`scripts/devices/android.mjs`): the shade, the lock screen, a headset's button with the screen off. Not yet on the OnePlus 7T.
- **Evidence:** PR #17.

### 2026-12-23 — A z-index can't lift anything out of a transformed layer
- **Area:** phone navigation.
- **Symptom:** the mini-player covered the Settings gear at the foot of the drawer (#16).
- **Verified cause:** the drawer was inside AppShell's page layer, which has a `transform` and so is a stacking context of its own. The mini-player is a later sibling of that layer, so it painted over the drawer whatever z-index the drawer had.
- **Fix / decision:** no drawer. Whatever must stay above the page belongs beside that layer (`PhoneDock`), and page content is padded by `--phone-dock-height`.
- **Regression coverage:** `PhoneDock.test.tsx`, `styles/phoneDock.test.ts`.
- **Caveats:** happy-dom has no layout; overlap is measured on Android 14 and 16 emulators, with gestures and with three buttons (`scripts/devices/android.mjs`).
- **Evidence:** PR #17.

### 2026-12-23 — "Sign in to confirm" is two different refusals
- **Area:** playback (`app/src/playback/youtube/resolver.ts`).
- **Symptom:** every song reported as age-restricted, and not asked for again for ten minutes.
- **Verified cause:** YouTube answers `LOGIN_REQUIRED` both for an age gate ("Sign in to confirm your age") and for a connection it takes for a bot ("Sign in to confirm you’re not a bot"). The age gate's pattern matched the words they share. Seen in the installed Windows app on a GitHub runner, whose address YouTube refuses; a new visitor is refused there too.
- **Fix / decision:** `BotCheckError`: never remembered against the song, one new visitor, then the signed-in session if there is one, then a message that says what it is. Match a refusal on the words that set it apart.
- **Regression coverage:** `resolverRefusals.test.ts`, `resolveStream.test.ts`, `engineRecovery.test.ts`.
- **Caveats:** the reasons are matched in English, as YouTube.js asks for them.
- **Evidence:** PR #17, Devices run 51410451320.

### 2026-12-23 — Test the built app from outside, and suspect the test first
- **Area:** CI (`.github/workflows/devices.yml`, `scripts/devices/`).
- **Symptom:** presses of Next in Quick Settings had no effect in the emulator, though Play and Pause worked.
- **Verified cause:** the test. With Quick Settings pulled out to full size its footer covered the card's lower half, and the tap opened the power menu. Counting the presses that reach the page showed it: those never did, while twelve sent straight to the media session all counted.
- **Fix / decision:** drive the installed app over DevTools and replace only YouTube's answers (`youtube.mjs`), so the shipped build is what runs. When a press fails, first find out whether it arrived.
- **Regression coverage:** the Devices workflow, on pull requests that touch it and by hand.
- **Caveats:** `uiautomator dump` describes nothing while the card's clock runs: pause before reading the screen. YouTube refuses GitHub's addresses, so real songs need a person's own connection.
- **Evidence:** PR #17.

### 2026-12-23 — A reloaded page can lose the phone's first answer
- **Area:** Android start (`app/src/shell/native.ts`).
- **Symptom:** once, on the Android 16 emulator, a page loaded afresh stayed empty for a minute.
- **Likely cause, from reading the source:** nothing is drawn until the proxy's address is known, and that call had no time limit. Capacitor 7 hands a page's first call to its worker before it stores which page to answer (`MessageHandler.java`), so a quick answer can go to the page before it. The app never reloads itself, so a normal start isn't affected.
- **Fix / decision:** ask again after a second, and draw the app without a proxy after fifteen. Nothing that holds up the first drawing may wait without a limit.
- **Regression coverage:** `native.test.ts` (a lost first answer; a phone that never answers).
- **Caveats:** the Devices workflow reports "Answers lost on the way to a page"; the cause is confirmed only if one shows up there.
- **Evidence:** PR #17, Devices run 51427792674.

### 2026-12-24 — An Android WebView may call a touch screen a mouse
- **Area:** phone interface (`app/src/styles/global.css`, `app/src/shell/native.ts`).
- **Symptom:** on the Android 14 emulator the ⋯ button on each song stayed hidden, as it does until a mouse hovers; on Android 16 it showed.
- **Verified cause:** that WebView (Chrome 113) reports `pointer: fine, any-pointer: fine`, so `@media (pointer: coarse)` never applied.
- **Fix / decision:** the Android app marks its page with `data-touch`, and the `pointer-coarse:` variant follows that too. In the app, don't ask a media query whether there is a finger.
- **Regression coverage:** `native.test.ts`; the Devices workflow taps a song's ⋯ and reports what the WebView says of its pointer.
- **Caveats:** seen in the emulator; what the OnePlus 7T's WebView says isn't known.
- **Evidence:** PR #17, Devices runs 51505855131 and 51509092783.

### 2026-12-24 — A failing song and a missing connection need different answers
- **Area:** queue (`app/src/state/player.ts`), lyrics (`app/src/lyrics/repository.ts`).
- **Symptom:** with the connection gone, the player ran through the whole queue and stopped; lyrics looked up then stayed "none" for twelve hours.
- **Verified cause:** both took "couldn't ask" for "doesn't exist".
- **Fix / decision:** the player keeps the song and waits for YouTube to answer, up to ten minutes; at most ten songs in a row are skipped. "No lyrics" is believed for two minutes and asked again when the connection is back.
- **Regression coverage:** `playerQueue.test.ts`, `fallback.test.ts`.
- **Caveats:** a downloaded song further down the queue isn't played instead.
- **Evidence:** PR #17, commits `19bbbdf`, `25c5325`.

### 2026-12-24 — A Java unit test must not load Play services classes
- **Area:** Android build.
- **Symptom:** the Android run on `d0d4aed` failed in its unit tests, after compiling.
- **Likely cause, from reading the source:** the test called a helper in `GoogleAccountPlugin`, whose static fields build Google Play services objects as the class loads, and those need Android itself. The run's own message couldn't be read then; it passed once the helper had moved.
- **Fix / decision:** the helper moved to a class that needs only the JDK. `scripts/gradle-ci.sh` puts Gradle's reason on the run's page, where agents without log access can read it.
- **Evidence:** PR #17, runs 51505855200 (failed) and 51509092725 (passed).

### 2026-12-24 — A new wallpaper ends the song in an app whose page is the player
- **Area:** Android shell (`AndroidManifest.xml`, `MainActivity.java`).
- **Symptom:** on the Android 14 emulator the app lost its page seconds after its first start, twice, with no crash and no ended process on record.
- **Cause:** Android builds an activity anew for every change of configuration its manifest doesn't claim, and with it the WebView and whatever plays in it. Capacitor's own list leaves out font size, display size and `assetsPaths`: from Android 12 a new wallpaper recolours the system, which counts as the last. At the first start Android was finishing the update of its WebView, which counts as the same change. The page has stayed since the manifest claims it, so that is the likely cause there; the first-start check prints which changes came.
- **Fix / decision:** the manifest claims them all. `assetsPaths` can be named since API 36 and works on Android 14 and 16; it was the same bit in Android 12, where it is untested. The WebView's text size is set by hand when the font size changes.
- **Regression coverage:** the Devices workflow, "a song plays on while the phone's look changes".
- **Caveats:** Android can still end the app for want of memory.
- **Evidence:** PR #17, Devices runs 51509092783 and 51514395704 (page lost), 51518059693 (all 38 checks passed on Android 14).


### 2026-12-28 — electron-builder reads packaging assets that were never committed
- **Area:** desktop build (`desktop/electron-builder.yml`, `.github/workflows/desktop.yml`).
- **Symptom:** the Desktop workflow's macOS **Package** step failed on main pushes `51971503307` (2026-12-26) and `51830744342` (2026-12-25) and on dispatch `51659238200`, while pull-request runs of the identical desktop tree passed; Windows and Linux packaged fine on every run. The merge tree and the passing PR head tree differ only in app/account/playback files (compare API), so the desktop inputs were identical — the failures track the event/runner, not the code. Run logs could not be read from the sandbox (artifact/log storage host blocked by egress policy) and check annotations only say "exit code 1", so the precise Package failure inside electron-builder is **unproven**.
- **Verified cause (a real defect regardless):** `desktop/build/` did not exist in the repo. `electron-builder.yml` sets `buildResources: build`, ships `build/icon.png` and `build/tray*.png`, and points macOS entitlements at `build/entitlements.mac.plist` — none of which were committed, even though `scripts/icon.mjs` says "The PNG is committed" and `desktop/.gitignore` already un-ignores `build/`. electron-builder falls back to the default Electron icon (a warning) on Windows/Linux, but feeds the missing icon/entitlements to the macOS packaging tools.
- **Fix / decision:** generated the icons with `pnpm --filter @dechord/desktop icon` (1024×1024 app icon; 16/32/48 tray) and committed them with a standard Electron `entitlements.mac.plist`; added a **Check packaging assets** step to `desktop.yml` so a future missing asset fails with a plain message before Package instead of inside electron-builder; pinned the macOS matrix runner to `macos-15` (from floating `macos-latest`) to stop the runner-image lottery while the exact Package cause is unisolated. Revisit the pin once macOS Package is green on the newer image.
- **Regression coverage:** the new CI guard step; a green Desktop run on the fixing branch is the packaging evidence.
- **Caveats:** whether the missing assets were the (only) cause of the main-push Package failures is not proven — the PR-vs-push pattern with identical trees suggests runner-pool variance may also be involved. electron-builder packaging was not run locally (Electron download is egress-blocked in the sandbox); CI is the check.
- **Evidence:** runs `51971503307`, `51830744342`, `51659238200` (failed at Package), `51969317308`, `51826372431` (passed); tree compare `6ff35d7...cabbb1a`.

### 2026-12-28 — actionlint (shellcheck) gates every `run:` script in Checks
- **Area:** CI (`.github/workflows/checks.yml` "Lint workflows").
- **Symptom:** Checks run `52316780254` failed at the lint step on a workflow whose YAML was valid and whose script ran correctly locally; the failure message exists only in the run log.
- **Verified cause:** actionlint's shellcheck integration flags the script — parsing `ls` output in `$(...)` (SC2012) and an unquoted array expansion — and actionlint exits non-zero on findings.
- **Fix / decision:** write guard-step scripts shellcheck-clean from the start (no `$(ls ...)`, quote `"${#arr[@]}"`, plain echo loops), and execute the extracted script locally both ways (pass and fail branches) before pushing.
- **Regression coverage:** the Checks lint step itself; run `52319099755` green after the rewrite.
- **Evidence:** PR #25, runs `52316780254` (failed) and `52319099755` (passed).
