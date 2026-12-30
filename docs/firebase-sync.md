# Dechord Firebase account sync

## Choice

Dechord uses Firebase Authentication and Cloud Firestore for one account across Windows and Android.

- Android signs in with Google Play services through `FirebaseAccountPlugin` and hands
  the Google ID token to the page. The page exchanges it with Firebase Web Auth
  (`signInWithCredential`), so both platforms share one Firebase UID without a
  WebView sign-in, a service-account key, or a native Firebase SDK.
- Desktop and browser use Firebase Web Auth with a Google popup.
- Firestore stores account-owned library metadata only.
- Downloads, downloaded media, cached streams, thumbnails and local caches remain device-local.

## Firebase setup needed

- Firebase Authentication: enable the Google provider.
- Cloud Firestore: create a database (production or named-region mode).
- Firebase Authentication settings: authorize the Google OAuth client that mints the
  Android ID token (`default_web_client_id` in `strings.xml`) for this Firebase project,
  and add the Windows/browser origin to Authorized domains.
- Firestore security rules must restrict each user to their own documents.
- Public web config lives in `app/src/firebase.ts` and is not a secret.

`google-services.json` is not needed by this implementation: the Android plugin uses
Google Play services' `Identity.getSignInClient()` (`GetSignInIntentRequest` with the
public web client ID) to obtain a Google ID token, and Firebase Web Auth handles the
credential exchange. If Firebase Web Auth reports `auth/invalid-credential` on Android,
the Google OAuth client and SHA-1 of the installed APK are not registered for the
Firebase project's Google provider.

## Data model

Each user owns `users/{uid}/library/main` containing:

- liked tracks
- disliked track IDs
- play history
- local Dechord playlists
- saved playlist cards
- deletion tombstones and an updated timestamp

Fields never contain local file paths or device-only track ids (`disk:`, `src:`,
`dechord-local://`).

## Playlists: identity, order and conflicts

A playlist's identity is its `id`; its `tracks` are YouTube video ids, so the
same list reopens on either device. Every change on a device — create, rename,
add, remove, reorder — stamps the playlist's `updatedAt`.

When the two devices' copies differ:

- The copy with the **newer `updatedAt`** sets the title and the track order.
- The other device's tracks are **kept**, appended in their own order, so an
  add on one phone is not lost because the other was reordered.
- Duplicate video ids are dropped; a track is in a playlist once.
- Equal timestamps keep this device's order, which is the one on screen.
- A song removed from a playlist is recorded on it (`removed`: video id → time).
  A removal made with the newer edit is honoured, so the other device's older
  copy cannot put the song back; a removal from an older copy yields to a newer
  edit elsewhere (that edit may have added it back). Re-adding the song clears
  the entry. The merge errs toward resurrecting a row rather than losing one.
- A deleted playlist is a tombstone (`deleted.playlists`) and stays deleted
  everywhere.

The timestamps are each device's own clock, so a device set far off could lose
an ordering decision to an older edit. Track membership is never lost either
way, and the ordering can be corrected by reordering again.

Reordering is `moveTrackInPlaylist(id, videoId, toIndex)` in
`app/src/data/music/local.ts`; the Playlists page reaches it through
**⋯ → Reorder Songs** (drag the handle, or move it with ArrowUp/ArrowDown and
the touch buttons), and it is a stamped change like any other.

### Device-only content is never part of a merge

Downloaded tracks and local files (`disk:`, `src:`, `dechord-local://`) exist
on one device only. A merge keeps this device's own device-only likes, plays,
playlist rows and playlists as they are, and the other device's device-only ids
never enter it. Only `syncedOnly(...)` is ever written to Firestore.

## Offline edits and failure

- Local changes are queued by the device: a push is debounced 500 ms, and the
  library is written to Firestore only as a merged whole.
- A failed push (offline, refused) keeps the local library intact, shows an
  error on the Account card, retries after 15 s doubling to 120 s, and retries
  immediately when the browser reports it is back online.
- The card shows the last successful sync ("Synced 5 min ago") and a **Retry**
  button. Nothing is deleted on sign-out or on a failed sync.
- Pre-account library entries are never uploaded (see baseline below). One
  Firestore document holds the whole library; at Dechord's library sizes this
  stays well under the 1 MiB document limit.

## Migration and scope

Sync is opt-in. Turning it on records a local baseline of the existing library; only
changes made after that moment (new likes, history, playlists, saved lists, dislikes and
deletions) are uploaded. Pre-account library entries stay on the device where they were
made and are never pushed to another device. Both devices merge post-account changes in
real time through Firestore, and a dislike wins over a like from the other device.

Signing out or pausing sync keeps both local and cloud data intact; nothing is deleted.

### Account linking

- The device records which account it last synced (`dechord:cloud:account`). The
  same account signing back in keeps its baseline, so edits made while signed out
  still merge.
- A **different** account signing in on the same device re-bases the baseline
  from the library as it stands at that moment: the previous person's changes are
  never uploaded into the new account's document, and the device's library is
  not wiped.
- Signing out stops the watcher and keeps the local library as it is.
- Sync status is shown on the Account card: Syncing…, "Synced 5 min ago", the
  error text with a **Retry** button. The last-synced time is per session.

### Backup and restore

The account document is the backup: `users/{uid}/library/main` holds likes,
history, playlists, saved lists and tombstones. To restore, sign in on any
device with sync on and the merge brings the account's entries back; local
entries that predate the account stay put. Firestore's own point-in-time
recovery / exports cover mistaken deletions at the project level.

## Security

Use authenticated Firestore rules so a user can read/write only `users/{uid}`:

```text
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{uid}/{document=**} {
      allow read, write: if request.auth != null && request.auth.uid == uid;
    }
  }
}
```

Do not commit a Firebase service-account key or private credentials. The public web config is not a secret.
