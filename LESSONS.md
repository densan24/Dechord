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
