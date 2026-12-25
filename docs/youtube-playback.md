# YouTube playback in the browser: what was measured

> **Dechord note:** this file was written for BitChord and describes the YouTube Music
> client Dechord removed. It is kept as background for the playback engine, which is
> unchanged; see docs/MISTAKES.md and docs/PORTING.md for what Dechord does instead.

Phase 3, 2026-10-15. Chromium 145 (Playwright's build) and Firefox 158, both with the extension, signed out, run from `localhost:5173`. Tracks are the 20 in the Debug page's test set (`/debug`).

## Result

- **17 of 20 tracks play in both browsers**, each about 1 s to first audio (the first track of a session pays 2–3 s more for the YouTube.js session). All play Opus itag 251 from **VISIONOS direct URLs**.
- A seek to 60% of the track keeps playing, and so does natural playback past the point where streams used to stop.
- **The other 3 are age-gated.** Every client answers `LOGIN_REQUIRED: Sign in to confirm your age`. The player says "This track is age-restricted. Sign in to YouTube to play it." and doesn't ask again for 10 minutes (StreamResolver's verdict cache). The Android app gives the same answer signed out, so these wait for sign-in (phase 5).

## How a track plays

1. **Player request.** YouTube.js `player`, through the client walk in `resolver.ts`: VISIONOS → YTMUSIC (WEB_REMIX) → WEB → MWEB, at most 3 per track. A client that refuses a track sits out for 10 minutes.
2. **Direct URLs.** If the response has direct audio URLs (VISIONOS does), YouTube.js renders a plain DASH manifest over them, deciphering the signature and `n` parameters, and Shaka fetches by byte range. This is how Android plays: InnerTubeX runs with SABR off.
3. **SABR.** Without direct URLs, a googlevideo SABR session runs in front of Shaka (Kira's adapter). It is kept as a fallback; see "Open" below for why it isn't the main path.
4. **Refusal mid-track** (HTTP 401/403): that client is excluded and the track resumes on the next one at the same position.

## Findings that shaped the code

**`adPlaybackContext: { pyv: true }` caps the stream at ~70 s.**
- Kira sends it in its player request. With it, googlevideo refuses every range past ~1.3 MB, about 70 s of audio, whichever client minted the URL.
- Measured from Node: 4 of 4 VISIONOS URLs refused a range at 1.4 MB with it, 0 of 4 without it.
- In the browser, the same wall appeared over both SABR and direct URLs, for every client, until it was removed.
- `resolver.ts` no longer sends it.

**youtubei rejects CORS preflights** (400, even with a YouTube Origin).
- The page therefore sends InnerTube calls as simple requests: a `text/plain` body and no custom headers.
- The extension's declarativeNetRequest rule adds Origin, Referer and X-Origin.
- Client name, version and visitor data all travel in the JSON body.

**BotGuard's endpoints** (`www.youtube.com/api/jnn`) allow any origin, but refuse a YouTube Origin on the preflight.
- `Create` is a plain fetch from the page.
- `GenerateIT` goes through the extension (`yt.fetch`), so it carries YouTube's Origin, as in Kira, and as on Android, where BotGuard runs in a youtube.com WebView.

**Shaka's retries replay stale SABR requests.**
- googlevideo builds the SABR request body once, in a request filter, and Shaka retries reuse the same request object.
- Retries a minute later still carried the body built at 0.4 s, including the cold-start PO token.
- Shaka-level retries are therefore off. The failure callback restarts streaming, which builds a fresh body.

**PO tokens follow Android** (`PoTokenGenerator`):
- The token bound to the session's visitor data goes in the player request (`serviceIntegrityDimensions.poToken`), for the BotGuard clients only (YTMUSIC, WEB, MWEB).
- The token bound to the videoId is the streaming token: the SABR `streamerContext.poToken`, or `pot=` on direct URLs.
- VISIONOS takes neither, matching InnerTubeX.

**VISIONOS media requests carry no Origin or Referer.** InnerTubeX's `buildHeaders` sends nothing for VISIONOS, and the extension's rule 7 removes both for `c=VISIONOS` URLs.

**Shaka's DASH-only build has no `data:` URI plugin** (error 1000). The engine uses the compiled build.

## When a stream stops

**Some visitors only get the first minute.** YouTube runs an experiment (`fexp=…52227522…` in the stream URL) under which VISIONOS URLs answer 403 for everything past roughly the first 60 s.
- The group follows the *visitor data*, not the track: the same visitor always gets it, a new one draws again. Others measured 10–20% of visitors (OpenTubeX #4325, NewPipe #13824).
- YouTube.js keeps the session, visitor included, in IndexedDB (`innertube_session_data`) for good. An unlucky install therefore had every song cut off, restarts included. The old answer was to skip VISIONOS for ten minutes and go to WEB and MWEB, which stop at 60–70 s themselves (below).
- This is read from others' measurements and from the code, not yet from a log of an affected PC. The track log now says it outright: "asking YouTube for a new visitor: VISIONOS's URLs stop after about a minute".

**Why a music video stops at ~30 s and a song at ~60 s.** The cutoff is a byte wall, not a timer: googlevideo refuses any range past about the first megabyte of a capped URL. A quiet Opus audio stream (~130–160 kbit/s) takes ~55–65 s to use that much; a higher-bitrate music-video audio stream (~250–350 kbit/s) reaches it in ~25–35 s. So the same experiment looks like "MVs stop at 30 seconds, others at 60 seconds". Other projects measured the same fixed byte wall (mixmusic #1333: 1,099,306 bytes at 133 kbit/s ≈ 66 s, 499,447 bytes at 53 kbit/s ≈ 75 s; OpenTubeX #4325: 4 MiB of itag 303 and 8 MiB of itag 399).

**When every VISIONOS visitor is capped.** Drawing up to three new visitors usually finds a clean one, but on an address YouTube puts heavily in the experiment every draw can still be capped. `resolveStream.ts` then asks the tokenless **TV (`TVHTML5`)** client before starting the track: TV's direct URLs have not shown the 52227522 cap (volturra/vibecast #11/#13 measured this against live YouTube, 2026-12-19). `resolver.ts` also checks every adaptive format for the experiment mark, and `engine.ts` never picks up a recovery on URLs already known to be capped, so a 30 s cutoff moves to the next client instead of restarting on the same wall.

**What the engine does** (`streamHealth.ts` has the rules, `engine.ts` applies them):

| What happens | What it does |
| --- | --- |
| The response's URLs are marked as capped | Another visitor, before the track starts (three draws at most) |
| 401 / 403 mid-track | Fresh URLs as another visitor, from the same position; the client is only left after two of those |
| The URL's own `expire` has passed, 404, 410 | Fresh URLs, same visitor |
| 429, 5xx, dropped requests | The same segment again after 2, 4, 8… 30 s (a 429's `Retry-After` first); after five in a row, fresh URLs |
| Offline | Waits, and asks again the moment the connection is back |
| No audio for 12 s and no error | Fresh URLs |
| Six recoveries in a row that don't hold | An error, with the position kept: Play goes on from there |

- What is already buffered plays on while fresh URLs are fetched. A second recovery soon after the first waits until 8 s are left, which spaces the requests out.
- While the element is between two streams it is empty, and forgets what it is told. `engine.betweenStreams()` holds the position and the play/pause choice; every control goes through it.
- Signed-in requests never change visitor.

## When YouTube takes the connection for a bot

`/player` answers `LOGIN_REQUIRED: Sign in to confirm you’re not a bot`, for every client alike. Measured on GitHub's Windows runners (2026-12-23): the session, the player script and BotGuard all work from there, only the player answer is refused, and a new visitor is refused the same way. It is the address: a data centre, a VPN, an address many phones share.

- The words "sign in to confirm" also start YouTube's age gate, and Dechord used to read one for the other: it said the song was age-restricted and didn't ask again for ten minutes. `BotCheckError` (`resolver.ts`) is its own answer now, never held against the song.
- One new visitor is asked for, then the signed-in session where there is one (that is what YouTube asks for), then the listener is told what it is and what may help.

## Checking a build on a real system

The **Devices** workflow installs the built apps and uses them: the Windows installer on Windows, the APK in an emulator with Android 14 and 16. It is not a required check. YouTube refuses the runners, so `scripts/devices/youtube.mjs` stands in for it: it answers the app's own requests through DevTools, and cuts every visitor off after a minute of its second song, half of them without the mark that gives it away.

Real songs need a person's own connection. On a PC with Node 22 and the installed app:

```
Dechord.exe --remote-debugging-port=9333
node scripts/devices/playback.mjs --port 9333 --songs 10 --seconds 80
```

## Open

**Whether the capped VISIONOS session is what stopped Danny's PC is not confirmed.** "When a stream stops" describes it from other projects' measurements and a stand-in for the server. The Windows installer played ten of ten songs past 80 s against that stand-in, five of them cut mid-song; YouTube itself has not been tried from a home connection. The Debug log (Settings › Debug log) of a PC where it happened would settle it: look for "asking YouTube for a new visitor" or a 403 about a minute in.

**The web clients' streams still stop at ~60–70 s** (YTMUSIC over SABR, and YTMUSIC over direct URLs with `pot`).
- Their responses keep reporting stream protection status 2, "attestation pending", even though the minted token is real: 90 bytes, against 21 for a cold-start token.
- So our WebPO tokens aren't being accepted. Untested causes include the content binding (the player-request token is minted from the decoded visitor data), and whether YouTube now wants something beyond what Kira and googlevideo's example do. Kira itself (October 2025) no longer starts playback at all.
- This matters for signed-in playback in phase 5, where the web clients are the ones that carry an account.

**Age-restricted tracks need the user's own signed-in account** (confirmed by the user; phase 5). On the phone, InnerTubeX serves them through `WEB_REMIX_SABR`:
- authentication optional, ranked up (+18) for restricted content when the request is signed in;
- PO tokens: player request not required, streaming (GVS) optional.

So the signed-in path is WEB_REMIX with the user's cookies, which makes the web-client token problem above a phase 5 blocker.

**VISIONOS is "PROBE_ONLY" in InnerTubeX's catalog** (version 1.02). Android's automatic first choice is `VISIONOS_0_1`: version 0.1, osName `VISION_OS`, `RealityDevice14,1`, platform MOBILE, the music player endpoint. 1.02 works here today; switching to 0.1 needs YouTube.js to send a client version it doesn't define.

**SABR forward seeks past the buffer** were refused before the `pyv` fix. They weren't retested afterwards, because SABR no longer carries any of the 17 tracks.
