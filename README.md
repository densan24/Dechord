<div align="center">

<br/>

<img src="Logo.png" alt="Dechord app icon" width="160" />

# Dechord

### A player for YouTube — Windows, macOS, Linux and Android

<br/>

Built on [BitChord](https://github.com/TeamBitChord/BitChord-PC) (GPL-3.0).
Dechord keeps BitChord's interface and player, and takes **YouTube Music out of
the middle of it**.

<br/>

[**Why**](#why-this-exists) · [**What works**](#what-works) · [**Install**](#install) · [**Build it yourself**](#build-it-yourself) · [**What changed**](docs/PORTING.md) · [**The post-mortem**](docs/MISTAKES.md)

</div>

---

## Why this exists

BitChord is a YouTube Music client. YouTube Music isn't sold in a lot of
countries — Malawi among them — so the app opens, asks `music.youtube.com` for a
home feed, gets `400 Request contains an invalid argument`, and stays empty. No
patch fixes that, because the thing missing is the *service*.

Dechord asks **ordinary YouTube** instead (`www.youtube.com`, the same web client
a browser uses), which is served everywhere YouTube is. A song is a video with
audio, which on YouTube it always was. Your likes, history and playlists live on
your device rather than in a Google account, so there is nothing to sign into and
nothing to region-gate.

That also removes the things that make the patched-app routes painful
(**[docs/MISTAKES.md](docs/MISTAKES.md)** has the receipts):

- no patched Google APK, so no patch/version matrix and no `microG`;
- no account, so no "too many devices are streaming on your plan" and no
  TV-client spoofing;
- no second helper app for attestation tokens;
- no `music.youtube.com`, no `WEB_REMIX`, no `FEmusic_*` browse ids.

## What works

- **Search** across videos, channels and playlists — the real YouTube index.
- **Playlists and mixes** (`PL…`, `RD…`, YouTube's own mixes), fully paged.
- **Channels as artists**: header, artwork, uploads, shelves.
- **The player**: BitChord's, unchanged — crossfade, AutoMix, karaoke, offline
  downloads, lyrics (LRCLIB/Apple/captions), Discord presence, sleep timer,
  system tray, media keys, taskbar controls.
- **Radio / AutoPlay** from YouTube's watch queue (`/next`), with tracks you
  disliked filtered out.
- **Your library, on your device**: liked songs, play history, playlists.
- **Genres** as browsable rows (Amapiano, Afrobeats, Gospel, and so on —
  editable in Settings → Content). They are searches, and labelled as such.
- **Themes**, the Apple-Music-inspired design, light and dark.

## What doesn't (and won't)

- **Album pages as YouTube Music knew them.** YouTube has playlists, not album
  entities. A release made by a label's Topic channel (`OLAK5uy_…`) is shown as
  an album; everything else is a playlist, and the app says so.
- **Moods & genres as a YouTube page.** That page (`FEmusic_moods_and_genres`)
  only exists on the music host. Dechord's Genres are saved searches.
- **A personalised home feed.** That needs an account and a watch history on
  YouTube's side. Home = what's on your device + genre rows.
- **Signed-in-only content** (private playlists, age-restricted videos,
  subscription-only uploads). Dechord is anonymous by design.
- **Listen Together**, unless you run a party server and set
  `VITE_PARTY_SERVER_URL`. Without it the feature is absent, not broken.

## Install

**Windows** — download `Dechord-<version>-win-x64.exe` from the Desktop
workflow's artifacts (or from a Release, once one is published) and run it. It's
an NSIS installer, per-user, no admin needed.

**Android (OnePlus 7T, Android 12, or anything ≥ 12)** — download
`Dechord-*-debug.apk` from the Android workflow's artifacts, allow "install
unknown apps" for your file manager, install, open. Debug builds are signed with
the debug key: fine to sideload, not for the Play Store.

**macOS / Linux** — the same Desktop workflow builds `.dmg` (arm64 and x64),
`.AppImage` and `.deb`.

## Build it yourself

```bash
pnpm install

# Web app in a browser (the extension supplies YouTube's headers there)
pnpm --filter @dechord/app dev

# Desktop installers
pnpm --filter @dechord/desktop dist

# APK
pnpm --filter @dechord/app build
cd android && npm install && npx cap sync android
cd android && ./gradlew assembleDebug     # -> app/build/outputs/apk/debug/
```

CI does all of it: `.github/workflows/desktop.yml` (three OSes) and
`.github/workflows/android.yml` (APK). Nothing needs a party server, an account,
or a secret to build.

## How it's put together

```
app/src/data/music/
  api.ts          the app's catalogue API — same functions the pages already call
  yt/client.ts    InnerTube over www.youtube.com, tolerant JSON readers
  yt/extract.ts   YouTube JSON → view models (old renderers and the new ones)
  yt/source.ts    search · playlists · channels · radio · genres
  local.ts        the library: likes, history, playlists, on the device

app/src/shell/native.ts   the Android shell's only hook (loopback proxy)
android/                  Capacitor shell + MediaProxy.java (Origin/Referer on device)
```

Every change, and every measurement behind it, is in
[docs/PORTING.md](docs/PORTING.md). The rules the code follows — and why — are in
[docs/MISTAKES.md](docs/MISTAKES.md).

## Credit

BitChord by [Kushagra Singh](https://github.com/kushagrasinghx) and
contributors, GPL-3.0. Dechord is a fork of that work and stays under the same
licence; the interface, the player engine, AutoMix, karaoke and the desktop shell
are theirs, not mine.

AutoMix is by David Finnegan (AGPL-3.0), ported into
`app/src/playback/automix/` upstream. `youtubei.js`, `googlevideo`, `bgutils-js`
and `shaka-player` are used under their own licences; NanoHTTPD (Apache-2.0)
serves the Android proxy.

## Disclaimer

Dechord is not affiliated with, endorsed by, or connected to YouTube or Google.
It plays what YouTube serves to an anonymous viewer, and it stores nothing on
Google's side. Use it at your own discretion, and respect the terms of the
services you use.
