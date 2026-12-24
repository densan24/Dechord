# The Android signing key

Android installs an update only when it is signed with the same key as the app it replaces, and Google sign-in only accepts keys it has been told about. Until Dechord has a key of its own, CI signs each build with a new throwaway one. So every new APK first needs the old one uninstalled, **which deletes the likes, playlists and history on the phone**, and sign-in can't work.

## Making it (once, on your own computer)

```bash
git clone https://github.com/densan24/Dechord && cd Dechord
bash scripts/android-key.sh
```

On Windows, run it in Git Bash, which comes with Git for Windows. It:

1. makes the key and its password in `~/dechord-key`;
2. prints the package name and SHA-1 for [Google Cloud](google-sign-in.md);
3. stores the four secrets the build reads, if `gh` is signed in; otherwise it says what to paste where.

**Keep a copy of that folder** off the computer. A lost key can't be made again, and phones won't take updates signed with another. Never put it in the repository, an issue or a chat. It must not be made by CI either: this repository is public, and so are its build files.

## What changes once the secrets are there

- Every Android run, pull requests from this repository included, makes `Dechord-<version>-build<n>.apk` (release) and `…-debug.apk`, both signed with the key. Pull requests from forks get no secrets and build as before.
- Builds install over each other. `<n>` is the run's number and the APK's `versionCode`, so a newer build always counts as an update. Android refuses an older one.
- The first build signed with the key can't replace one signed without it. That is the last uninstall.
- The run's notes give each APK's version and certificate, to compare with Google Cloud.

The release APK can't be opened with a debugger over a cable; the debug one can. Use the release APK day to day.

| Secret | What |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | the key file, in base64 |
| `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_PASSWORD` | its password |
| `ANDROID_KEY_ALIAS` | `dechord` |

To build with the key locally, put the same four things in `android/android/keystore.properties` (`storeFile`, `storePassword`, `keyAlias`, `keyPassword`). Git ignores it.
