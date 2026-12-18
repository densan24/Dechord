# Dechord — Release Readiness Audit

**Audit date:** 2026-12-18  
**Audited base:** `main` at `abe210263aefe337f6413eaa5c1acfe6d67c086f`  
**Purpose:** Record verified release blockers and acceptance evidence for the first Windows and Android release. This is an audit checklist, not authorization to publish.

## Current release gate

Do not publish a release until the full application checks pass, the Android and desktop packaging workflows produce real artifacts, and the artifacts have been inspected. A green Vite build alone is not a release build.

## Verified findings

### 1. Root TypeScript check fails on the base branch

- `app/src/playback/historyReporting.ts` reads `state.track`.
- The `PlayerState` interface in `app/src/state/player.ts` has no `track` property. It exposes `nowPlaying` and the selected track through `queue[index].track`.
- The same failure is present on the audited base branch: Checks run `50366890754` on `main` failed at the Typecheck step. PR #3's Checks run `50372840346` also failed at Typecheck.
- This is a source-level type mismatch, not evidence that TypeScript should be weakened.
- Required resolution: use the authoritative typed player state, preserve history semantics, and add regression tests. Do not use `any`, unsafe casts, blanket suppressions, skipped packages, or relaxed compiler settings.

### 2. Android release signing is not wired into Gradle

- `.github/workflows/android.yml` writes `android/android/keystore.properties` when Android signing secrets are present.
- `android/android/app/build.gradle` currently defines a `release` build type but does not load `keystore.properties`, declare a `signingConfig`, or assign one to the release build type.
- The workflow then attempts to copy both `app-release-unsigned.apk` and `app-release.apk` with `|| true`. This can conceal the absence of the expected signed APK.
- Required resolution: make Gradle consume signing configuration safely when all required secrets are present; fail clearly on incomplete/misconfigured signing; distinguish signed and unsigned output explicitly; never upload an unsigned file under a signed-looking name. Keep a debug APK for sideload testing.

### 3. Android proxy redirect validation needs hardening

- `MediaProxy.java` validates the initial target URL as HTTPS and checks its host against `ALLOWED_SUFFIXES`.
- It then calls `connection.setInstanceFollowRedirects(true)`, allowing the HTTP client to follow a redirect without application-level revalidation of each destination.
- Required resolution: reject redirects or handle them manually with HTTPS/host validation on every hop and a strict redirect limit. Add a regression test for an allowed YouTube host redirecting to a disallowed host.
- The manifest also sets `android:usesCleartextTraffic="true"`. Review whether cleartext can be restricted to the local loopback proxy while preserving the app's required networking behavior.

### 4. Windows installer needs artifact-level proof

- `.github/workflows/desktop.yml` builds the Windows NSIS installer and uploads `desktop/release/*.exe`.
- On Windows, the workflow explicitly checks that `desktop/out/wasapi_exclusive.node` exists after the native build step.
- Required evidence: a completed Windows workflow, a downloadable `.exe`, a successful native-module check, and installer smoke testing. Do not infer installer success from a web-app build.

### 5. Android compatibility target

- `android/android/variables.gradle` sets `minSdkVersion = 31`, `compileSdkVersion = 36`, and `targetSdkVersion = 36`.
- The Android workflow builds the web app, syncs the Capacitor shell, and runs Gradle packaging.
- Required evidence: a completed APK workflow, inspectable APK artifact and package/version metadata, successful install/launch on Android 12, and practical playback/proxy smoke testing. CI cannot substitute for a physical-device test.

## Release acceptance checklist

- [ ] Root `pnpm typecheck` passes without weakening TypeScript.
- [ ] Root `pnpm test` passes; any unavailable external fixtures are explicitly identified and not silently skipped.
- [ ] Root `pnpm build` passes.
- [ ] Android debug APK artifact exists and is downloadable.
- [ ] Android release signing is correctly wired and the artifact's signing status is verified.
- [ ] APK installs and launches on Android 12; core navigation, search and playback/proxy are smoke-tested.
- [ ] Windows desktop workflow succeeds on `windows-latest`.
- [ ] Windows `.exe` exists, is downloadable, and includes the required native audio module.
- [ ] Windows installer launches and core navigation/search/playback are smoke-tested.
- [ ] macOS and Linux packaging remain green.
- [ ] Release notes state known limitations and whether each platform's installer is signed.
- [ ] Checksums are generated and match the actual release assets.
- [ ] Final release tag and publication are approved by the product owner.

## Workflow

1. Fix source and CI failures on reviewable feature branches.
2. Independently review diffs and require passing checks before merge.
3. Merge only the reviewed head SHA.
4. Run the Android and desktop packaging workflows on the integrated commit and inspect artifacts.
5. Prepare a release candidate and notes.
6. Ask the product owner before publishing the GitHub release.

## Evidence references

- [Main Checks run 50366890754](https://github.com/densan24/Dechord/actions/runs/50366890754)
- [PR #3 Checks run 50372840346](https://github.com/densan24/Dechord/actions/runs/50372840346)
- [PR #3 — native initialization and offline library](https://github.com/densan24/Dechord/pull/3)
- Source paths: `app/src/playback/historyReporting.ts`, `app/src/state/player.ts`, `android/android/app/build.gradle`, `android/android/app/src/main/java/in/dechord/app/MediaProxy.java`, `android/android/variables.gradle`, `.github/workflows/android.yml`, `.github/workflows/desktop.yml`.
