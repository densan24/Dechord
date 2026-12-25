# Google sign-in in the Android app

Optional. It adds one place, Library → **Your YouTube**, with the account's playlists, liked videos and subscriptions. Everything else, playback included, works without it.

## Three different things called "my YouTube"

| | Where it is | Needs an account | In Dechord |
|---|---|---|---|
| **The library on this device** | `localStorage`, `data/music/local.ts` | No | Liked Songs, Playlists, Saved, Recently Played, Downloads |
| **The YouTube account** | YouTube, through the YouTube Data API | Yes | Library → Your YouTube, read-only |
| **YouTube Music's library** | music.youtube.com only | Yes, and a region it serves | Not used (below) |
| **Playback** | Dechord's own YouTube engine | No | Never waits for the account |

**What was removed and why.** BitChord's library came from YouTube Music's private API (`FEmusic_…` ids on music.youtube.com). That host doesn't answer in Malawi, and the ids need an account, so Dechord moved the library onto the device and the catalogue to www.youtube.com. The likes and playlists lost with it were the *YouTube Music* ones. The ordinary YouTube API below brings back YouTube's own playlists, which should include those made in YouTube Music, since the two share one playlist system (not checked with a real account yet).

**What the YouTube Data API gives:** the account's playlists (private ones too), Liked videos (the newest 5,000), subscriptions. **What it doesn't:** watch history, Watch Later, YouTube Music's saved albums, artists and mixes, Premium audio, or playback of any kind.

## How it works

1. "Continue with Google" calls `GoogleAccountPlugin.java`, which uses Google's `AuthorizationClient` (Google Play services). This is the route Google recommends for Android apps; custom-scheme redirects are switched off for new Android clients, and a WebView is refused outright. Google's own screen asks for the account and the consent. Dechord sees neither password nor cookie.
2. Scopes: `youtube.readonly`, `openid`, `userinfo.email`, `userinfo.profile`. Dechord can't change anything in the account.
3. The access token lasts an hour and is asked for before each request; Play services renews it silently while the consent stands. It is held in memory in the plugin only. It never reaches the page, a file or a log, and the plugin sends it to `https://www.googleapis.com/youtube/v3/` and the profile address, nowhere else (`GoogleApi.isAllowed`, tested).
4. Kept on the phone: the account's address, name and picture address (`SharedPreferences`, private to the app). After a restart the app asks Play services whether the consent still stands, and shows the answer.
5. Sign Out takes back the consent (`revokeAccess`) and forgets the account. If Google can't be reached, the phone is signed out all the same and says Google still lists Dechord.

Page side: `app/src/account/google.ts` (state), `youtube.ts` (lists), `GoogleAccountControls.tsx`, `pages/YouTubeLibraryPage.tsx`. A playlist from the account has the page id `dechord:account:<id>`, which `fetchPlaylist` reads through the API, so private ones open.

### What the states mean

| State | Shown when |
|---|---|
| Not signed in | Nobody is, or the sign-in failed. The reason is under it. |
| Signed in | Google confirmed it in this run of the app |
| Sign in again | Consent taken back, password changed, or a test app's seven days are over |
| Couldn't reach Google | An account is known but Google didn't answer |

"Google doesn't recognize this build" means the package name and signing certificate match no OAuth client. The screen then shows both, with Copy buttons, to paste into Google Cloud.

## Troubleshooting: "Google doesn't recognize this build of Dechord"

This is Play services' `DEVELOPER_ERROR` / `UNREGISTERED_ON_API_CONSOLE`. It is **not** a bug in the sign-in screen, a wrong password, or a missing internet connection: Google checks the APK's package name and SHA-1 certificate against the Android OAuth client in Google Cloud before it will even show the account chooser.

1. **Use the SHA-1 of the APK on the phone.** The button shows the certificate of the installed build (`in.dechord.app` and its SHA-1). Compare it with the SHA-1 of the Android OAuth client in Google Cloud → APIs & Services → Credentials. They must match character for character, colons included.
2. **Check whether CI actually used the release key.** GitHub Actions builds are signed with a throwaway key unless the four repository secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_PASSWORD` and `ANDROID_KEY_ALIAS` exist. On a run with no key, the **Configure signing** step warns "No release key", **Assemble the release APK** is skipped, and the run summary lists a different SHA-1 for every build. Make the key once with `bash scripts/android-key.sh`; it prints the SHA-1 and stores the secrets if `gh` is signed in. If the secrets are already there, check that the SHA-1 printed by the latest Android run matches Google Cloud.
3. **Register a client for each key.** A debug build and a release build signed with different keys need separate Android OAuth clients in Google Cloud, one per SHA-1. The release key should be the one registered for day-to-day use.
4. **Enable the API and consent screen.** YouTube Data API v3 must be enabled on the same project, and the OAuth consent screen configured (Personal or External, with `youtube.readonly` as a non-sensitive scope). A missing consent screen can also produce `DEVELOPER_ERROR`.
5. **Wait.** A newly created OAuth client can take five minutes to a few hours to propagate. Reinstall the build signed with that key and press Continue with Google again.

Nothing in this repository can set up the Google Cloud project or supply the signing key: Danny owns both, and no credentials or keys should ever be posted in an issue or chat.

## Setting it up (Danny, once)

Nothing here can be done for you, and nothing from it goes into the repository: an Android OAuth client has no secret.

1. **Make the signing key**: [android-signing.md](android-signing.md). It prints the SHA-1 for step 5.
2. Open <https://console.cloud.google.com/projectcreate> with the Google account whose YouTube you want to see, and make a project called Dechord.
3. Open <https://console.cloud.google.com/apis/library/youtube.googleapis.com> and press **Enable**.
4. Open <https://console.cloud.google.com/auth/overview>, press **Get started** and choose the audience:
   - **Personal**, if it is offered: only the account that made the project can sign in, with no review, no warning and no time limit. Best for one person. It can't be changed to or from External later.
   - **External**, for other people too. While it is in *Testing*, up to 100 people you list can sign in, and each has to sign in again every 7 days. *In production* without Google's review, people see a warning first and 100 can ever sign in.
5. **Clients → Create client → Android**: package name `in.dechord.app`, and the SHA-1 from step 1.
6. Wait. It can take from five minutes to a few hours. Then install a build signed with the key and press Continue with Google.

A build signed with any other key, such as the ones CI made before the key existed, is refused. Each key needs a client of its own.

## Limits

- **Quota:** 10,000 units a day for the whole project. Opening Your YouTube costs 3, a playlist 3, and each further 50 songs 2, so one person won't reach it. When it runs out the page says so.
- **Google deletes** OAuth clients nobody has used for six months, after a warning by email.
- **Google's terms:** see the next section before connecting an account.

## A decision for Danny: YouTube's API policies

The YouTube Data API comes with [policies](https://developers.google.com/youtube/terms/developer-policies) for the app that uses it, not only for the requests. They don't allow such an app to play the audio of a video apart from its picture, to keep playing in the background, or to download. Dechord does all three. Google could switch the project's API access off. YouTube's [Terms](https://www.youtube.com/t/terms) also restrict downloading and playing outside its own players, whoever does it, and let YouTube act against an account that breaks them. Dechord's playback stays anonymous and is never sent with the account, but nobody can promise what Google would do.

Without the setup above, nothing in Dechord uses the API and the question doesn't arise.

## What has been tested

- **Automated:** the states, sign-in, sign-out, a changed account, every refusal, paging, private videos (`app/src/account/*.test.ts`, `AccountSettingsPage.test.tsx`); the token's address check and the error names (`GoogleAccountTest.java`).
- **Emulator** (`scripts/devices/android.mjs`): the button reaches Google Play services, and Dechord still says "Not signed in" afterwards.
- **Not tested:** a sign-in that succeeds. That needs the project and key above, and a person's own account.
