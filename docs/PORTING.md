# What changed, file by file

Dechord is BitChord-PC with the **YouTube Music client removed** and the
**ordinary YouTube web client** put underneath, plus Android and Windows build
paths. This file is the map: what was replaced, what was kept, and what has been
verified versus what still needs a device.

## The one-line architecture change

```
BitChord:  app UI → data/music/api.ts → youtubei.js → music.youtube.com (WEB_REMIX/YTMUSIC) → account
Dechord:   app UI → data/music/api.ts → data/music/yt/source.ts → www.youtube.com (WEB)        → no account
                       └────────────→ data/music/local.ts    (likes, history, playlists on the device)
```

`api.ts` kept every exported name and signature, so **no page, component, route
or player file had to be rewritten**. That is deliberate: a port that touches
500 files is a port that can't be checked.

## New files

| File | What it is |
|---|---|
| `app/src/data/music/yt/client.ts` | Dechord's InnerTube client: session bootstrap from `/sw.js_data`, simple `text/plain` requests, tolerant JSON readers (`findAll`, `text`, `bestThumbnail`, `continuationOf`), and error sentences. |
| `app/src/data/music/yt/extract.ts` | YouTube's response JSON → `MusicItem` / `Track` / `Shelf` / header view models. Reads both the old renderers and the new `lockupViewModel` generation, in document order. Unknown shapes are skipped, never fatal. |
| `app/src/data/music/yt/source.ts` | The catalogue: search, playlists (an "album" on YouTube is a playlist), channels (an "artist" is a channel), radio (`/next`), video facts, suggestions, genre rows. |
| `app/src/data/music/local.ts` | The library on the device: likes, play history, playlists, saved lists. No account, no network. |
| `app/src/shell/native.ts` | Android shell hook: asks the APK for its loopback proxy port and patches `fetch`/`XHR` so YouTube requests carry the headers a WebView cannot set. |
| `android/` | Capacitor shell + `MediaProxy.java` (on-device pass-through proxy), `DechordProxyPlugin.java`, `MainActivity.java`, Gradle config: **minSdk 31 (Android 12)**, targetSdk 36. |
| `.github/workflows/android.yml` | Builds the web app, syncs it into the shell, and uploads `Dechord-*-debug.apk`; release builds attach a signed APK when the keystore secrets exist. |
| `docs/MISTAKES.md` | The post-mortem: Morphe/ReVanced failure modes, BitChord's four hard dependencies, and the measurements the design is built on. |

## Rewritten files

| File | Change |
|---|---|
| `app/src/data/music/api.ts` | Same exports, new source: `fetchHome`, `fetchSearch`, `fetchAlbum`, `fetchArtist`, `fetchPlaylist`, `fetchBrowse`, `fetchLibrary`, `fetchRadio`, likes, playlists, `fetchAudioVersion`, `findArtistPageId`, `fetchLastPlayedFromYouTube`. Sections YouTube can't fill (`albums` in search, "trending") return empty rather than a dead card. |
| `app/src/data/music/library.ts` | Sections describe the on-device library; the `FEmusic_*` browse ids are gone. |
| `app/src/data/music/queries.ts` | `useSignedIn()` is always true (the library is local); `useYouTubeReady()` no longer demands the extension in the desktop app or the Android shell. |
| `app/src/playback/historyReporting.ts` | Was: three `videostats*` pings per track into the signed-in YouTube Music history. Now: records each play in the device library. Same settings hook, so Settings → Playback still compiles. |
| `app/src/playback/youtube/resolver.ts` | Client order is `WEB → MWEB → VISIONOS`. `YTMUSIC`/`WEB_REMIX` are gone: they are the identities that only exist off the music host. |
| `app/src/playback/youtube/innertube.ts` | One client, `www.youtube.com`. `getMusicClient()` returns it; `browseAsAndroidMusic()` (the music host's Android client, used for timed lyrics) is removed. |
| `app/src/lyrics/providers.ts` | The YouTube Music lyrics provider is retired (returns null); caption tracks now ask the `WEB` client. LRCLIB/Apple sources are untouched. |
| `app/src/data/music/songInfo.ts` | `YTMUSIC` → `WEB`; the music-only credits endpoint degrades to "no credits" instead of failing the panel. |
| `extension/lib/rules.ts`, `ytFetch.ts`, `ytAuth.ts`, `wxt.config.ts` | Every `music.youtube.com` host, rule and origin is now `www.youtube.com`. The extension is still useful in a **browser** (headers + CORS), and is no longer required by the desktop app or the APK. |
| Share links (`TrackMenu`, `AlbumActions`, `ArtistPage`, Discord presence) | `music.youtube.com/watch?v=` etc. → `youtube.com/watch?v=`, `youtube.com/playlist?list=`, `youtube.com/channel/`. |
| `app/vite.config.ts` | A missing `VITE_PARTY_SERVER_URL` warns instead of failing the build; Listen Together's settings row hides itself when it isn't configured. |
| `desktop/electron-builder.yml`, `.github/workflows/desktop.yml` | Windows NSIS `.exe` (x64) unchanged in shape; the release gate that demanded a party-server secret is removed. |

## Verified, and how

Run in Node against the live endpoints (2026-12-18), with the same modules the
app imports:

| Behaviour | Result |
|---|---|
| `search('amapiano')` | 18 songs, 12 artists, 12 playlists, 2 top cards, durations and channel names populated |
| `playlist('PL…')` | 73 tracks, header title/count/artwork, durations and artists per row |
| `artist('UC…')` (channel) | name, description, hero image, 20 uploads, 7 shelves |
| `genreShelf('Afrobeats')` / genre page | 20 items, "See all" link resolves to a search page |
| `radio('dQw4w9WgXcQ')` | 20 queue rows from `/next` |
| `videoFacts` | correct title/author via `/next`, oEmbed fallback |
| `suggestions('amapi')` | 10 real suggestions |
| bad playlist id | a readable error (`YouTube didn't recognise that request`), not a crash |

Not verified here (no device, no Windows runner in this environment):

- **The Android APK end to end.** The Gradle project, manifest, minSdk and proxy
  compile-check is what CI does; install it on the OnePlus 7T and if audio
  stalls, `MediaProxy.java` is the file to look at.
- **The Windows `.exe`.** Built by `.github/workflows/desktop.yml` on
  `windows-latest`; download it from the workflow run's artifacts.
- **The browser extension after the host rename** — it needs a load in Chrome.

## Building

```bash
pnpm install

# The web app, for a browser (needs the extension for YouTube headers)
pnpm --filter @dechord/app dev

# Windows/macOS/Linux installers (electron-builder)
pnpm --filter @dechord/desktop dist

# The APK
pnpm --filter @dechord/app build
cd android && npm install && npx cap sync android && npx cap open android
# or, headless:
cd android/android && ./gradlew assembleDebug
```

Or let CI do it: push to GitHub and download `Dechord-*.exe` from the Desktop
workflow's artifacts and `Dechord-*-debug.apk` from the Android workflow's.
