# Why the other attempts don't work, and what Dechord does instead

Written after reading Morphe's issue tracker, ReVanced's, and this repository's
own code, and after measuring YouTube's endpoints directly (the measurements are
in this file — they are the reason the design below is what it is).

The short version: **every one of those projects is trying to make a client for
YouTube Music reachable from a country where YouTube Music isn't sold.** No
patch, fork or region setting fixes that, because the thing that isn't there is
the service, not the app. Dechord stops asking that service for anything.

---

## 1. Morphe (and ReVanced before it)

Morphe is a patch set for **Google's own YouTube / YouTube Music APKs**, plus
Morphe Manager to apply the patches. It is the most popular route, and its
issue tracker is a catalogue of the failure modes that come from that approach.

| # | What goes wrong | What it actually is |
|---|---|---|
| 1 | **A patch set is tied to an app build.** Patch YouTube Music 9.35.54 with patches 2.5.0; a different pair gives a different bug. | You don't distribute a player, you distribute *instructions for modifying someone else's player*, and they rot with every Google release. |
| 2 | **Sign-in needs a second app.** microG / GmsCore RE must be the exact build the site links to; an older one from ReVanced makes patched YT Music **crash on launch**. | The account layer is a shim, and the shim has its own version matrix. |
| 3 | **Playback stops at ~1 minute.** "Stream spoofing" off → tracks die at 0:59; on → the next track refuses to play with *"too many devices streaming on your plan"* (`LICENSE_SERVER_CONCURRENT_PLAYBACK_ERROR`), because the default spoofed client is a **TV** client (Morphe issue #5823, still open; duplicates #3632, #4161, #5001, #5786). | YouTube decides what a client may stream from **which client identity it believes it is**, and the spoofed identities fight each other over one account. |
| 4 | **PoToken.** With only PoToken enabled, playback stops mid-video; the fixes people post are "update microG RE", "install PotHelper", "set battery usage to Unrestricted for microG *and* PoToken", "force stop and clear cache so the token regenerates". | Attestation is now part of playback; a patched app can't mint tokens cleanly, so users are told to run **two helper apps** and hope. |
| 5 | **Missing patch dependencies crash the app** (`NoSuchMethodError … ExtensionRegistryLite`, issue #5064): a minimal patch selection omits `fixProtoLibraryPatch`, and the app dies at start. | The patching graph is a house of cards: any subset of patches may be an invalid app. |
| 6 | **Uploads and downloads conflict with spoofing**: a user's own uploaded tracks stop at 0:02 with a "used in another location" error until spoofing is off entirely. | Even the *account model* is being fought over: one login, several fake devices. |

### The common root cause

All six are consequences of one assumption: *that there is a Google account and a
YouTube Music subscription behind the app*. In Malawi that assumption is false —
YouTube Music Premium isn't sold there, so the library, the account path, the
spoofed-client negotiation and the attestation dance have nothing to stand on.
People keep patching, and keep getting 1-minute tracks.

**What Dechord does instead:** it is its own app with its own UI (BitChord's,
which is good), it has **no Google account**, **no microG**, **no second helper
app**, **no patched Google APK** and **no TV-client spoofing**. Playback resolves
a stream as an ordinary anonymous web viewer, the way a browser on youtube.com
does, and the library lives on the device.

---

## 2. BitChord itself (what a rebrand would have inherited)

BitChord is a beautiful client for **YouTube Music**, and it works exactly as
designed — in a country where YouTube Music is sold. Copying it and renaming it
would have inherited four hard dependencies:

1. **The music host.** Every catalogue call goes to `music.youtube.com`
   (`yt.music.*`, `WEB_REMIX`/`YTMUSIC` clients, `FEmusic_home`,
   `FEmusic_liked_videos`, `MPREb_…` album ids). Measured from outside the
   service area, that host answers `400 Request contains an invalid argument`
   for browse calls, while `www.youtube.com` answers the *same* question with
   data. That is the user's "I can't connect to YouTube Music" in one line.
2. **An account for the library.** Likes, saved albums and playlists are
   Google-side objects reached with a `SAPISIDHASH`-signed request through the
   browser extension. No YouTube Music account → empty library, dead buttons.
3. **A browser extension for the network.** InnerTube refuses CORS preflights, so
   the page must send simple requests and something else must add YouTube's
   `Origin`/`Referer`. In a browser that something is the extension; the user
   who just wants to play a song is asked to install one first.
4. **YouTube.js's generated parser classes** for every page. On the day this was
   written, `youtubei.js@18.3.0` already logs `MenuCustomIconItem`, `CardView`,
   `HeroCardBackgroundView` and `RichTextListView` parser errors against today's
   YouTube responses, and returns `undefined` for whole shelves. That is not
   YouTube.js's fault — it's a moving target — but a client that *parses* through
   it inherits every break.

---

## 3. What was measured, and the design rules that came out of it

Measured anonymously, from a plain HTTPS client, on 2026-12-18, asking
`www.youtube.com/youtubei/v1/…` with the `WEB` client:

| Endpoint | Result | Consequence |
|---|---|---|
| `POST /search` | `200`, 19 `videoRenderer`s | Search is the stable, always-available surface. Dechord browses *by search and by channel/playlist id*. |
| `POST /player` (as `WEB`, cold session) | `200` with `playabilityStatus` "The page needs to be reloaded" | `/player` is not a metadata source. Video facts come from `/next` + oEmbed; the stream resolver keeps its own client walk. |
| `POST /next` | `200`, 20 queue rows | Radio / "what plays next" still exists for anonymous viewers. This is Dechord's AutoPlay. |
| `POST /browse` with a **bare playlist id** (`PL…`) | `400 invalid argument` | Playlist pages need `VL` + list id. Dechord always sends `VL…`. |
| `POST /browse` with `VLPL…` | `200`, 1 MB, 73 rows | Playlists are fully readable. |
| `POST /browse` `UC…` (channel) | `200` | Channels are fully readable — an artist page is a channel. |
| `POST /browse` `FEtrending`, `FEmusic_*` | `400` | There is no trending feed and no music browse tree off the music host. Dechord has **no fake "Trending"**; Home is rows built from searches, and the code says so. |
| `POST /browse` with `gl=MW` vs no `gl` | both fine for search/player; browse unaffected | The region parameter is not the problem, so Dechord sends **no region** unless the user pins one. |
| Any `/browse` page today | dominated by `lockupViewModel`, `listItemViewModel`, `thumbnailBadgeViewModel` | YouTube is migrating to "view models". Dechord reads both generations, walking the JSON in document order and skipping what it can't read. |

Design rules that follow, and that the code follows:

1. **One host, one client:** `www.youtube.com`, `WEB`. No music host anywhere.
2. **No schema, no parser classes:** JSON is read tolerantly; an unknown
   renderer costs a row, never a page. (This is the direct answer to rule 4 in
   §2 — and to the brittleness of every parser-based fork.)
3. **No account, no shim:** the library is local (`app/src/data/music/local.ts`).
   Nothing asks for a Google login; nothing reports to Google.
4. **No theatre:** features that can't work (albums as entities, moods & genres,
   YouTube Music lyrics, a personality-driven home feed) are *removed or
   re-labelled*, not faked. A dead card is worse than an absent one.
5. **Errors are sentences.** `400` from YouTube says "YouTube didn't recognise
   that request", not "not available in your country" — the old client blamed the
   country for a bad id and made every bug impossible to report.
6. **No second app at runtime.** Desktop adds its own headers in the Electron
   session; Android adds them in a loopback proxy inside the APK. No extension,
   no microG, no PoToken helper.

---

## 4. Where this can still break, honestly

- **YouTube changes the JSON.** The extractors are tolerant, but a brand-new
  container shape can hide a shelf until it's handled. This is normal
  maintenance, not a design flaw — the fix is one function in `yt/extract.ts`,
  not a new patch release of somebody else's APK.
- **The Android proxy is the least-tested piece.** It compiles and is simple,
  but it has not been run on a phone here (there's no device in this
  environment). If playback in the APK stalls, that file is where to look; the
  desktop app and the browser build don't use it.
- **Live streams and age-gated videos** follow YouTube's own rules for an
  anonymous viewer; signed-in-only content stays unavailable. That is a
  limitation of not having an account, and it is the price of not needing one.

---

## Sources

- Morphe patches, `LICENSE_SERVER_CONCURRENT_PLAYBACK_ERROR` on auto-advance with
  the default TV spoof client: [MorpheApp/morphe-patches#5823](https://github.com/MorpheApp/morphe-patches/issues/5823)
  (and its duplicates #3632, #4161, #5001, #5786).
- Morphe patches, crash from a missing patch dependency (`fixProtoLibraryPatch`):
  [MorpheApp/morphe-patches#5064](https://github.com/MorpheApp/morphe-patches/issues/5064).
- Morphe patches, playback stopping at ~1:00 / needing a PoToken helper:
  [#3863](https://github.com/MorpheApp/morphe-patches/issues/3863) and the
  general discussion #327.
- The microG version trap (patched YouTube Music crashing with an older
  microG from ReVanced): [r/MorpheApp](https://www.reddit.com/r/MorpheApp/comments/1q3f4ec/tip_for_anyone_having_issues_with_the_youtube/).
- Endpoint measurements in this file: taken 2026-12-18 against
  `www.youtube.com/youtubei/v1/*` and `music.youtube.com/youtubei/v1/*` with the
  `WEB` and `WEB_REMIX` client contexts.
