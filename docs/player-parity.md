# Player parity: Apple Music × BitChord × Anora (ROOM.md §13)

Written before implementation, from source. Status columns describe `main` at `f62ea0e`.

References:

| Short name | What was read |
|---|---|
| **Apple Music** | Design and interaction reference only (no source). |
| **BitChord** | [kushagrasinghx/BitChord](https://github.com/kushagrasinghx/BitChord) `7fea3d1` (2026-12-17) |
| **Anora** | [skidium/Anora](https://github.com/skidium/Anora) `487570b` (2026-12-21) |

BitChord paths below are shortened: `player/` is `sharedUi/src/jvmSharedMain/kotlin/com/music/bitchord/ui/player/`, `components/` is `app/src/main/java/com/music/bitchord/ui/components/`, `settings/` is `app/src/main/java/com/music/bitchord/data/settings/`.

## Mini-player

| Reference feature | Source | Dechord today | Plan | Blocker / limit |
|---|---|---|---|---|
| Persistent mini-player while browsing | Apple Music; BitChord `components/MiniPlayer.kt` 353–528 | **Missing on phones.** `PlayerBar` is hidden below 484 px (`max-sm:hidden`); the desktop pill shows from 484 px up. | New phone mini-player: artwork, title, artist, previous, play/pause, next, progress line. Tap opens the full player. BitChord shows play/pause and next only; §13 asks for previous too. | None. |
| Swipe left/right to skip, swipe up to expand | BitChord `components/MiniPlayer.kt` ~215 (`miniPlayerGestures`) | Missing. | Same gestures, touch only. | None. |

## Full-screen Now Playing

| Reference feature | Source | Dechord today | Plan | Blocker / limit |
|---|---|---|---|---|
| Large artwork, artwork-coloured background, refined transitions | Apple Music; BitChord `player/NowPlayingScreen.kt`; Anora `crates/ui/src/views/full_screen.rs` | Exists (mesh backdrop, motion art, pill morph). **On phones the artwork is tiny and controls overflow**: a class glued to `${` is never generated (`FullScreenPlayer.tsx:811`; also `:837`, `:1031`, `LyricsSettings.tsx:114`). | Fix all four. | None. |
| Title, artist, album, favorite, ⋯ actions | Apple Music | Exists. | Keep. | None. |
| 44 px touch targets | Apple HIG | 32 px corner/favorite/⋯ buttons, 36 px shuffle/repeat. | 44 px on touch screens. | None. |
| Swipe artwork to skip | BitChord `player/NowPlayingScreen.kt` ~1850–1905 (off while the queue is open) | Pull-down to close only. | Horizontal swipe on the artwork; off while lyrics or the queue cover it. | None. |
| Current lyric line above the scrubber, with a setting to hide it | BitChord `player/PlayerLyrics.kt` 599 (`CurrentLyricStrip`), `settings/AppSettings.kt` 560 (`hideLyricsPreview`) | Missing. | Add, with "Lyric preview" in Lyrics settings. Tap opens lyrics. | Needs time-synced lyrics. |
| Android Back closes the player/panel first | BitChord `player/NowPlayingScreen.kt` ~1379–1400 (`PlayerBackHandler`) | Back navigates the page underneath or backgrounds the app. | The shell asks the page first: menu/dialog → lyrics/queue → player → drawer → history → background. | None. |
| Screen stays on while lyrics are open | BitChord `player/NowPlayingScreen.kt` (`KeepScreenOn`, ~1374) | Missing. | Keep the screen on while the phone player shows lyrics. | None. |
| Animated artwork | Apple Music motion art; BitChord canvas | Exists on web/desktop. **Silently fails in the APK**: the lookup goes through the browser extension, which the APK does not have. | Native GET (`CapacitorHttp`) for the extension-only hosts. | Depends on Apple's web token; not verifiable without a device. |

## Playback controls

| Reference feature | Source | Dechord today | Plan | Blocker / limit |
|---|---|---|---|---|
| Seek, previous/next, shuffle, repeat | All three | Exists. | Keep; larger targets. | None. |
| Playback speed 0.5–2×, pitch kept | BitChord `settings/AppSettings.kt` 485; Anora `crates/state/src/settings.rs` 223, `crates/ui/src/views/settings.rs` 499–518 | Missing. | ⋯ menu, persisted; lock-screen progress uses the rate. | Forced to 1× in Listen Together, Karaoke and Bit-Perfect (their clocks assume 1×). AutoMix pauses while speed ≠ 1×. |
| Volume | BitChord `player/PlayerControls.kt` 740–783 (Android media volume) | Slider appears on hover only; on touch, tapping the speaker just mutes. | Phones: always-visible slider on the system media volume. Desktop: unchanged. | None. |
| Output device selection | BitChord `player/AudioOutputSheet.kt`; Anora `views/settings.rs` 533 | Desktop Bit-Perfect mode lists DACs. | **Not in this change.** | Android routes WebView audio itself (no `setSinkId`); a desktop picker for normal playback is follow-up work. |
| Playlist add, like, share, radio, download, Song Info, sleep timer | All three | Exists (`TrackMenu`). | Keep. | None. |
| Skip silence, equalizer | BitChord, Anora | Missing. | Not in this change (not required by §13). | Needs audio processing Dechord doesn't have. |

## Lyrics

| Reference feature | Source | Dechord today | Plan | Blocker / limit |
|---|---|---|---|---|
| Line and word sync, karaoke, translation, romanisation | BitChord `player/PlayerLyrics.kt`, `player/KaraokeControl.kt` | Exists (am-lyrics, `KaraokeControl`). | Keep. Pronounce/Translate buttons appear on hover only → always shown on touch. | Translation is to English only (am-lyrics' endpoint). |
| Source picker, priority, enable/disable | BitChord `player/LyricsProviderSheet.kt`, `settings/AppSettings.kt` 779 | Exists. Picker and settings button appear on hover only. | Always shown on touch. | None. |
| Timing offset | BitChord `player/LyricsOffsetSheet.kt` | Exists (±5 s in ⋯). | Keep. | None. |
| No-lyrics states, attribution | All three | Exists (picker label names the source). | Keep. | None. |

### Provider status

All 11 stay listed. Live availability of each host cannot be measured from the build environment (no network to them); parsing and the race are covered by `app/src/lyrics/*.test.ts`.

| Provider | How it is reached | Timing | Status before → after |
|---|---|---|---|
| lrc.red | Page (CORS `*`) | Word | Works → unchanged |
| BiniLyrics | Page (CORS `*`) | Word | Works → unchanged |
| BetterLyrics | Page; host echoes `localhost` only, extension elsewhere | Word | APK fallback missing → native fallback |
| BetterLyrics Portato | Same host, `/qq` | Word | Same as BetterLyrics |
| LyricsPlus | Two community mirrors, page | Word/syllable | Works → unchanged |
| Unison | Page, extension fallback | Word/line/plain | APK fallback missing → native fallback |
| YouTube captions | `www.youtube.com` `get_transcript` | Line | Works → unchanged |
| YouTube Music | — (needs `music.youtube.com`, which ROOM.md §7 forbids) | Line | Stub that always misses → still listed, marked unavailable |
| KuGou | No CORS: extension only | Line | **Failed silently in the APK** → native |
| LRCLIB | Page (CORS `*`) | Line | Works → unchanged |
| Genius | No CORS: extension only | Plain | **Failed silently in the APK** → native |

Attribution: each result is labelled with its provider; am-lyrics (MPL-2.0) renders unmodified.

## Queue

| Reference feature | Source | Dechord today | Plan | Blocker / limit |
|---|---|---|---|---|
| Up Next, play next, add to queue, clear, AutoPlay, continuity | BitChord `player/PlayerQueue.kt`; Anora `full_screen.rs` | Exists (one store). | Keep. | None. |
| Drag to reorder | BitChord `player/PlayerQueue.kt` | HTML5 drag-and-drop, which touch does not fire. | Touch drag handle. | None. |
| Remove on touch | BitChord `player/PlayerQueue.kt` ~405–510 (swipe actions) | ✕ and ⋯ appear on hover only. | Shown on touch; swipe a row left to remove. | None. |

## System and desktop

| Reference feature | Source | Dechord today | Plan | Blocker / limit |
|---|---|---|---|---|
| Notification and lock-screen controls in sync | BitChord media session | Exists (MediaSession; `PlaybackService`: play, pause, next, previous, seek). | Keep; report speed. | None. |
| ←/→ seek 10 s, S shuffle, R repeat, Q queue | Anora `README.md` "Keys" | Space, F, /, Ctrl+F, M, L, ↑/↓, Ctrl+←/→, Esc. | Add the four. | Ignored while typing or on a slider. |

## Deliberately not adopted

Anora's Wrapped, edit-song-info, YouTube tab, Rust extensions and Spotify import, and BitChord's lossless module sources, proxy settings and Discord login are not player features or need accounts/hosts Dechord does not use.
