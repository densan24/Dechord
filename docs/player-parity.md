# Player parity: Apple Music × BitChord × Anora (ROOM.md §13)

Written before implementation, from source: "Dechord today" and "Plan" describe `main` at `f62ea0e`; "Now" records this change. Java compiles only in CI, and nothing here has been run on an Android device.

References:

| Short name | What was read |
|---|---|
| **Apple Music** | Design and interaction reference only (no source). |
| **BitChord** | [kushagrasinghx/BitChord](https://github.com/kushagrasinghx/BitChord) `7fea3d1` (2026-12-17) |
| **Anora** | [skidium/Anora](https://github.com/skidium/Anora) `487570b` (2026-12-21) |

BitChord paths below are shortened: `player/` is `sharedUi/src/jvmSharedMain/kotlin/com/music/bitchord/ui/player/`, `components/` is `app/src/main/java/com/music/bitchord/ui/components/`, `settings/` is `app/src/main/java/com/music/bitchord/data/settings/`.

## Mini-player

| Reference feature | Source | Dechord today | Plan | Blocker / limit | Now |
|---|---|---|---|---|---|
| Persistent mini-player while browsing | Apple Music; BitChord `components/MiniPlayer.kt` 353–528 | **Missing on phones.** `PlayerBar` is hidden below 484 px (`max-sm:hidden`); the desktop pill shows from 484 px up. | New phone mini-player: artwork, title, artist, previous, play/pause, next, progress line. Tap opens the full player. BitChord shows play/pause and next only; §13 asks for previous too. | None. | Done (phones). |
| Swipe left/right to skip, swipe up to expand | BitChord `components/MiniPlayer.kt` ~215 (`miniPlayerGestures`) | Missing. | Same gestures, touch only. | None. | Done. |
| Tabs and player as one floating bar that folds on scroll | BitChord `components/GlassNavBar.kt` | A hamburger drawer, whose Settings gear the mini-player covered (#16). | `shell/PhoneDock.tsx`: Home, New, Library and Search under the player. Scrolling down folds them into one row (current tab, player with play/pause, Search); scrolling up or tapping the tab unfolds. The sidebar's other pages are on `/library`, Settings is in the top bar. | Folded, skipping is by swipe, as BitChord's drops its skip button there too. | Done (2026-12-23). Measured in Chromium at 360 × 800; not yet on a phone. |

## Full-screen Now Playing

| Reference feature | Source | Dechord today | Plan | Blocker / limit | Now |
|---|---|---|---|---|---|
| Large artwork, artwork-coloured background, refined transitions | Apple Music; BitChord `player/NowPlayingScreen.kt`; Anora `crates/ui/src/views/full_screen.rs` | Exists (mesh backdrop, motion art, pill morph). **On phones the artwork is tiny and controls overflow**: a class glued to `${` is never generated (`FullScreenPlayer.tsx:811`; also `:837`, `:1031`, `LyricsSettings.tsx:114`). | Fix all four. | None. | Done; `classNames.test.ts` guards it. |
| Title, artist, album, favorite, ⋯ actions | Apple Music | Exists. | Keep. | None. | Kept. |
| 44 px touch targets | Apple HIG | 32 px corner/favorite/⋯ buttons, 36 px shuffle/repeat. | 44 px on touch screens. | None. | Done; title, artist and album remain text links. |
| Swipe artwork to skip | BitChord `player/NowPlayingScreen.kt` ~1850–1905 (off while the queue is open) | Pull-down to close only. | Horizontal swipe on the artwork; off while lyrics or the queue cover it. | None. | Done. |
| Current lyric line above the scrubber, with a setting to hide it | BitChord `player/PlayerLyrics.kt` 599 (`CurrentLyricStrip`), `settings/AppSettings.kt` 560 (`hideLyricsPreview`) | Missing. | Add, with "Lyric preview" in Lyrics settings. Tap opens lyrics. | Needs time-synced lyrics. | Done (desktop shows it too; the setting hides it). |
| Android Back closes the player/panel first | BitChord `player/NowPlayingScreen.kt` ~1379–1400 (`PlayerBackHandler`) | Back navigates the page underneath or backgrounds the app. | The shell asks the page first: menu/dialog → lyrics/queue → player → drawer → history → background. | None. | Done; Java not run on a device. |
| Screen stays on while lyrics are open | BitChord `player/NowPlayingScreen.kt` (`KeepScreenOn`, ~1374) | Missing. | Keep the screen on while the phone player shows lyrics. | None. | Done; Java not run on a device. |
| Animated artwork | Apple Music motion art; BitChord canvas | Exists on web/desktop. **Silently fails in the APK**: the lookup goes through the browser extension, which the APK does not have. | Native GET (`CapacitorHttp`) for the extension-only hosts. | Depends on Apple's web token; not verifiable without a device. | Native fetch; not verified against Apple or on a device. |

## Playback controls

| Reference feature | Source | Dechord today | Plan | Blocker / limit | Now |
|---|---|---|---|---|---|
| Seek, previous/next, shuffle, repeat | All three | Exists. | Keep; larger targets. | None. | Kept; larger targets. |
| Playback speed 0.5–2×, pitch kept | BitChord `settings/AppSettings.kt` 485; Anora `crates/state/src/settings.rs` 223, `crates/ui/src/views/settings.rs` 499–518 | Missing. | ⋯ menu, persisted; lock-screen progress uses the rate. | Forced to 1× in Listen Together, Karaoke and Bit-Perfect (their clocks assume 1×). AutoMix pauses while speed ≠ 1×. | Done. Also held at 1× while a Connect phone plays. |
| Volume | BitChord `player/PlayerControls.kt` 740–783 (Android media volume) | Slider appears on hover only; on touch, tapping the speaker just mutes. | Phones: always-visible slider on the system media volume. Desktop: unchanged. | None. | Done; hidden only with lyrics/queue open on screens under 720 px tall. |
| Output device selection | BitChord `player/AudioOutputSheet.kt`; Anora `views/settings.rs` 533 | Desktop Bit-Perfect mode lists DACs. | Settings > Playback, "Play Through": the system's device or a connected one, kept over a restart. | Android routes WebView audio itself (no `setSinkId`), so the row is hidden there and Android's own output button is the way. | Built; tested in Chromium with fake devices, not yet with real hardware. |
| Playlist add, like, share, radio, download, Song Info, sleep timer | All three | Exists (`TrackMenu`). | Keep. | None. | Kept. |
| Collaboration credits offer a picker ("Open artist" → Back / each name, with cached portraits) | BitChord PC `components/music/ArtistChoices.tsx`, `lib/artistCredits.ts` `openableArtists`/`artistOpenTarget`, phone `ArtistPickerDialog.kt` | Only the **first** credited artist could be opened; a single unlinked "A & B" byline opened a search for "A & B" | Restored `openableArtists`/`artistOpenTarget`, `useCachedArtist` and `ArtistChoices`; the row opens the picker for a collaboration (chevron shown) and direct for one credit. Tests: `artistCredits.test.ts` (10 added), `ArtistChoices.test.tsx` (7). |
| Skip silence, equalizer | BitChord, Anora | Missing. | Not in this change (not required by §13). | Needs audio processing Dechord doesn't have. | Not done. |

## Lyrics

| Reference feature | Source | Dechord today | Plan | Blocker / limit | Now |
|---|---|---|---|---|---|
| Line and word sync, karaoke, translation, romanisation | BitChord `player/PlayerLyrics.kt`, `player/KaraokeControl.kt` | Exists (am-lyrics, `KaraokeControl`). | Keep. Pronounce/Translate buttons appear on hover only → always shown on touch. | Translation is to English only (am-lyrics' endpoint). | Done: buttons shown on touch. |
| Source picker, priority, enable/disable | BitChord `player/LyricsProviderSheet.kt`, `settings/AppSettings.kt` 779 | Exists. Picker and settings button appear on hover only. | Always shown on touch. | None. | Done: shown on touch. |
| Timing offset | BitChord `player/LyricsOffsetSheet.kt` | Exists (±5 s in ⋯). | Keep. | None. | Kept. |
| No-lyrics states, attribution | All three | Exists (picker label names the source). | Keep. | None. | Kept; Unison and Better Lyrics are credited with links under the lyrics. |

### Provider status

All 11 stay listed. What each host answered and asks of an app: `docs/lyrics.md`, "What each provider asks". Parsing and the race are covered by `app/src/lyrics/*.test.ts`.

| Provider | How it is reached | Timing | Status before → after |
|---|---|---|---|
| lrc.red | Page (CORS `*`) | Word | Works → also retried natively in the APK |
| BiniLyrics | Page (CORS `*`) | Word | Works → also retried natively in the APK |
| BetterLyrics | Page; host echoes `localhost` only, extension elsewhere | Word | APK fallback missing → native fallback |
| BetterLyrics Portato | Same host, `/qq` | Word | Same as BetterLyrics |
| LyricsPlus | Two community mirrors, page | Word/syllable | Works → also retried natively in the APK |
| Unison | Page, extension fallback | Word/line/plain | APK fallback missing → native fallback |
| YouTube captions | `www.youtube.com` `get_transcript` | Line | Works → unchanged |
| YouTube Music | — (needs `music.youtube.com`, which ROOM.md §7 forbids) | Line | Stub that always misses → still listed, marked unavailable |
| KuGou | No CORS: extension only | Line | **Failed silently in the APK** → native |
| LRCLIB | Page (CORS `*`) | Line | Works → also retried natively in the APK |
| Genius | No CORS: extension only | Plain | **Failed silently in the APK** → native |

Attribution: each result is labelled with its provider, and credited with links where the provider asks for it (`app/src/lyrics/credit.ts`); am-lyrics (MPL-2.0) renders unmodified.

## Queue

| Reference feature | Source | Dechord today | Plan | Blocker / limit | Now |
|---|---|---|---|---|---|
| Up Next, play next, add to queue, clear, AutoPlay, continuity | BitChord `player/PlayerQueue.kt`; Anora `full_screen.rs` | Exists (one store). | Keep. | None. | Kept. |
| A long playlist queues its **whole** list, not just the first fetched page; Shuffle draws from all of it and never picks the song already playing | BitChord PC `components/music/play.ts` (`keepPlaylistQueueFilled`), `data/music/queries.ts` (`drainPlaylist`, `playlistCachedTracks`), `state/player.ts` (`appendContextTracks`), `pages/PlaylistPage.tsx` background drain | Play queued the tracks fetched so far (~100); the rest only arrived by scrolling to the bottom; Shuffle could pick the playing track | Ported as is: `appendContextTracks` merges later pages into the queue's context after the user's own "Play next" rows and drops premature AutoPlay radio; a playlist's remaining continuations drain on open and on Play/Shuffle (skipped when the list is a filtered or re-sorted subset); Shuffle avoids the playing track. Tests: `playlistShuffle.test.ts` (4). |
| A playlist row says whether it is a **music video** or the catalogue song: a video row draws a 71 px 16:9 thumbnail in the track list and Up Next, a song row its square art; "Upgrade Quality" and "Convert to Audio/Video" use the same answer | BitChord PC `data/music/videoType.ts`, `mappers.ts` (`mapTrack` `video`), `components/music/Lockouts.tsx` (`FramedArtwork`, `frame`), `ShelfView.tsx`, `UpNext.tsx` | Every row was assumed to be a song (square art, `isVideo` guessed from "no album") | Dechord's own extractor reads the same mark: `yt/extract.ts` reads `musicVideoType` off a row's play button/endpoint/overlay, falls back to the art's shape, and sets `Track.video`; the list and Up Next draw a 71 px 16:9 cell when `video`, `toTrack`/`trackItem` carry it, `TrackMenu` prefers it over the album guess, and `versionSwitch` stamps the other cut. Shelf cards now size their frame to the shelf (`FramedArtwork`, blurred backdrop) so a square cover in a video shelf, or a video in a square one, keeps the row height. Tests: `extract.video.test.ts` (4), `TrackList.video.test.tsx` (2). |
| A **playlist** page has the album page's Order (sort) and Search controls, and its own Share link | BitChord PC `components/music/AlbumActions.tsx` (`useTrackListControls`, `kind`, `shareUrl`), `pages/PlaylistPage.tsx` | Album pages could sort and filter; playlist pages could not | `useTrackListControls` shared by `AlbumPage` and `PlaylistPage`; `AlbumActions` takes `kind` (labels "Sort playlist"/"Search playlist"/"Find in playlist") and `shareUrl`; a reorder drag steps the sort/search aside, and playing from a filtered row queues the whole playlist from there. Tests: `PlaylistPage.test.tsx` (3), `AlbumActions.test.tsx` kept green. |
| Drag to reorder | BitChord `player/PlayerQueue.kt` | HTML5 drag-and-drop, which touch does not fire. | Touch drag handle. | None. | Done: drag handle, scrolls at the edges. |
| Remove on touch | BitChord `player/PlayerQueue.kt` ~405–510 (swipe actions) | ✕ and ⋯ appear on hover only. | Shown on touch; swipe a row left to remove. | None. | Done: ⋯ always shown; swipe past 45% removes. |

## System and desktop

| Reference feature | Source | Dechord today | Plan | Blocker / limit | Now |
|---|---|---|---|---|---|
| Notification and lock-screen controls in sync | BitChord media session | Exists (MediaSession; `PlaybackService`: play, pause, next, previous, seek). | Keep; report speed. | None. | Done: progress follows the speed; run on Android 14 and 16 emulators, not on a phone. |
| ←/→ seek 10 s, S shuffle, R repeat, Q queue | Anora `README.md` "Keys" | Space, F, /, Ctrl+F, M, L, ↑/↓, Ctrl+←/→, Esc. | Add the four. | Ignored while typing or on a slider. | Done. |

## Motion pass (BitChord v1.12 `mixSync`)

| Reference feature | Source | Dechord before | Now |
|---|---|---|---|
| "Mixing" word, seek-bar blend pulse, and desktop pill glow on one clock | BitChord PC `shell/mixSync.ts` (shared `stepSharedMix`/`subscribeMixFrame`, `applyMixingCharsStyle`, `applyPlayerBarMixStyle`) | `mixRipple.ts` drew the word on its own loop; the pill had no blend glow | `shell/mixSync.ts`: one shared pulse (`stepMixPulse`/`stepSharedMix`, re-locks per blend, 1.5 s fallback for plain crossfades) consumed by `useScrubber`; `MixingLabel` is now a pure view styled by the clock; `PlayerBar` carries the `[data-mix-core]`/`[data-mix-wave]`/`[data-mix-rim]` aura; test `mixSync.test.ts` (11 cases) + `useScrubber.test.tsx` (staging/crossfade cases). Reduced motion honoured. |
| Quality badge staged out before "Mixing" arrives, never both at once | BitChord PC `useScrubber.ts` `qualityFade`/`mixFade` staging, `QualityBadge preserveDuringMix`, miniplayer LCD quality wrapper | Badge vanished instantly when `mixing` flipped; LCD had no "Mixing" at all | Same staging curve (0..0.42 out, 0.45..1 in) on the shared frame; LCD title row shows badge **or** "Mixing" (`has-[button,[data-visible]]`); guarded by `useScrubber.test.tsx`. |
| The quality badge only claims a measured tier: Lossless, Hi-Res Lossless, Dolby Atmos, or Bit-Perfect (an output mode). No codec names, no 256 kbps "High quality" badge, no "Upgrading To Bit-Perfect" | BitChord PC `shell/quality.ts` (`qualityLabel`), `QualityBadge.tsx`, `QualityBadge.filter.test.tsx` | PC showed a headphones "High quality" badge for 256 kbps+ lossy streams, and the desktop badged "Upgrading To Bit-Perfect" over a lossy stream while a quality look ran | `qualityLabel()` added and `QualityBadge` now renders only `qualityLabel(quality)` (or "Upgrading quality" while a look runs); unknown-codec lossless falls back to a decoder-reported bit depth. Tests: `quality.test.ts` (4 added), `QualityBadge.filter.test.tsx` (6, ported). |
| Plain crossfades show "Mixing" too, with a beat-less pulse | BitChord PC `state/player.ts` `isCrossfading()`, `useScrubber` `getMixBeat() ?? (isCrossfading() ? { phase: null } : null)` | Only Automix blends; a plain crossfade left the badge alone | `fade` now records `kind: 'crossfade' | 'version' | 'merge'`; `isCrossfading()` exported; `useScrubber` feeds `{ phase: null }` while a crossfade steps (`version`/`merge` swaps excluded). Guaranteed by `playerMix.test.ts` + `useScrubber.test.tsx`. |
| Lyrics readability over the artwork mesh | BitChord PC `shell/LyricsPanel.tsx` `DARK_CONTRAST`, `GLYPH_BLEED`, far-line opacity 0.58, full-screen line-height 1.28 | A Dechord copy had dropped all three (far lines 0.46; am-lyrics' 45 %-transparent dark secondary left lyrics ~¼ opaque; Indic marks clipped) | Restored, pinned by `lyricsSheet.test.ts`. |

Not run: no device or emulator here, so the motion is verified by unit tests and the production build only.

| Automix holds while **Karaoke** is on: no mix, no analysis beside the vocal mask, and "Stats for nerds" says so; a track picked from an addon is not analysed (`skipped`) and says `addon track: not analysed, crossfades` | BitChord PC `state/player.ts` (`syncAutomix` karaoke guard), `playback/automix/analysis/analyzer.ts` (`held`, `skipped`), `shell/NerdStats.tsx` | Automix kept running over Karaoke (analysing and mixing through its cut) | `syncAutomix` stops while `useKaraoke.on` and restarts when it goes off; `analyzer.request` marks an addon key `skipped` and the run loop holds while Karaoke is on. Tests: `analyzer.guard.test.ts` (2). |

| Scrobbling to **Last.fm**, **ListenBrainz** and a self-hosted **Resonance** server (Settings › Account & Integrations › Scrobbling) | BitChord PC `playback/scrobbling.ts`, `pages/ScrobblingSettingsPage.tsx`, `desktop/src/scrobble.ts` + `scrobbleCore.ts` | Nothing: Dechord had no scrobbling at all (its `data/music/lastfm.ts` is a Last.fm *guidance* key for radio, unrelated) | Ported, desktop only, as an independent implementation: the page decides when a play counts from the time that actually sounded (Last.fm at half the song or three minutes, whichever comes first, songs ≤ 30 s never; ListenBrainz only when a song ends by itself — to its end, on repeat, or crossfaded/blended into the next; Resonance at its own share, 45 % by default, or when the song ends), one count per service per play, "now playing" on every start and resume, and nothing counted while the window is only a Dechord Connect remote (the phone scrobbles). `desktop/src/scrobble.ts` holds the accounts, signs and sends, and keeps a disk queue (`dechord-scrobbling.json`, credentials sealed with `safeStorage`, never back to the page) with per-service backoff and rate-limit holds; Last.fm signs in on the web (`auth.getToken` → approval in the browser → `auth.getSession`), ListenBrainz with a user token, Resonance with server/username/key. `app/src/desktop.ts` carries the `scrobbling` bridge + types, `preload.ts` the `dechord-scrobble:*` channels, `main.ts` calls `serveScrobbling`, and `AppShell` starts `startScrobbling()`. `onAutoHandoff` added to `state/player.ts` (crossfade and Automix handoffs) so a blended song counts as ended. Tests: `scrobbleCore.test.ts` (11), `scrobble.test.ts` (4, main-process queue/rules), `scrobbling.test.ts` (5), `scrobbling.loop.test.ts` (4, the counting loop), `ScrobblingSettingsPage.test.tsx` (4). | Not verified live: the Last.fm approval round trip, ListenBrainz token validation and a real Resonance server need accounts and a browser this environment doesn't have, so the signing/queue/threshold logic is covered by tests and mocked transport only. Last.fm's key and shared secret come from `DECHORD_LASTFM_API_KEY` / `DECHORD_LASTFM_SHARED_SECRET` (build-time, `desktop/scripts/build.mjs`); without them the page says "Not in this build". Desktop only for now: the Android app has no native scrobbling plugin, so the page tells a phone user it is part of the desktop app. The existing Last.fm *guidance* key in Account settings keeps its own wording ("Last.fm Guidance") so the two don't read as one feature. | Done (desktop). |

| The quality wording outside the badge: the pipeline panel says the codec ("MP3 · 44.1 kHz") for a 256 kbps+ lossy stream instead of calling it "High quality", and Stats for nerds never says "Upgrading To Bit-Perfect" over a lossy stream — Bit-Perfect is an output stage it already reports as such | BitChord PC `shell/audioPipeline.ts` (`qualitySubtitle`), `shell/NerdStats.tsx` | `qualitySubtitle` called any ≥ 256 kbps lossy stream "High quality"; the nerd line switched to "Upgrading To Bit-Perfect…" whenever the Bit-Perfect preference was on | Both follow the badge's rule now: a lossy stream is named by its codec, an in-flight look says "Upgrading quality", and the Bit-Perfect preference no longer has a say in the wording. Tests: `audioPipeline.test.ts` (+1). | Done. |

## Deliberately not adopted

Anora's Wrapped, edit-song-info, YouTube tab, Rust extensions and Spotify import, and BitChord's lossless module sources, proxy settings and Discord login are not player features or need accounts/hosts Dechord does not use.

## From the #28 parity pass to main

Merged as `5628a18` (PR #30). The Android workflow's `main` run (100) built the APK from that commit and it succeeded; the artifact is `dechord-apk` on that run (debug APK named `Dechord-1.11.0-build100-debug.apk`, signed with a throwaway debug key because the `ANDROID_KEYSTORE_*` secrets are not set — see `docs/android-signing.md`). Nothing here was run on a phone: the sandbox has no JDK or Android SDK, so the build evidence is the GitHub Android run only.
