#!/usr/bin/env bash
# Makes Dechord's Android release key, once, and hands it to the build.
#
#   bash scripts/android-key.sh [folder, default ~/dechord-key]
#
# Run it on your own computer (Git Bash on Windows has everything it needs). It
# leaves the key and its password in that folder, prints the SHA-1 fingerprint
# Google Cloud asks for, and, where `gh` is signed in, stores the four secrets
# .github/workflows/android.yml reads. Nothing is printed that must stay secret.
#
# Keep a copy of the folder: a phone takes updates only from the same key, and a
# lost one can't be made again.
set -euo pipefail

folder=${1:-$HOME/dechord-key}
if [ -e "$folder/dechord.p12" ]; then
  echo "There is already a key in $folder. Using it."
else
  umask 077
  mkdir -p "$folder"
  openssl rand -hex 24 > "$folder/password.txt"
  # The doubled slash keeps Git Bash from reading the subject as a path.
  subject="/CN=Dechord"
  case "$(uname -s)" in MINGW* | MSYS*) subject="/$subject" ;; esac
  openssl req -x509 -newkey rsa:4096 -sha256 -days 10950 -nodes -subj "$subject" \
    -keyout "$folder/key.pem" -out "$folder/certificate.pem" 2> /dev/null
  openssl pkcs12 -export -name dechord -inkey "$folder/key.pem" -in "$folder/certificate.pem" \
    -out "$folder/dechord.p12" -passout "file:$folder/password.txt"
  rm "$folder/key.pem"
  echo "Made a key in $folder. Copy that folder somewhere safe."
fi

echo
echo "For the OAuth client in Google Cloud:"
echo "  Package name  in.dechord.app"
echo "  SHA-1         $(openssl x509 -in "$folder/certificate.pem" -noout -fingerprint -sha1 | cut -d= -f2)"
echo

if command -v gh > /dev/null && gh auth status > /dev/null 2>&1; then
  repo=densan24/Dechord
  openssl base64 -A -in "$folder/dechord.p12" | gh secret set ANDROID_KEYSTORE_BASE64 --repo "$repo"
  tr -d '\r\n' < "$folder/password.txt" | gh secret set ANDROID_KEYSTORE_PASSWORD --repo "$repo"
  tr -d '\r\n' < "$folder/password.txt" | gh secret set ANDROID_KEY_PASSWORD --repo "$repo"
  printf dechord | gh secret set ANDROID_KEY_ALIAS --repo "$repo"
  echo "Stored the key in the repository's secrets. The next Android build is signed with it."
else
  openssl base64 -A -in "$folder/dechord.p12" > "$folder/keystore-base64.txt"
  echo "Add these at https://github.com/densan24/Dechord/settings/secrets/actions :"
  echo "  ANDROID_KEYSTORE_BASE64    the text in $folder/keystore-base64.txt"
  echo "  ANDROID_KEYSTORE_PASSWORD  the text in $folder/password.txt"
  echo "  ANDROID_KEY_PASSWORD       the same text again"
  echo "  ANDROID_KEY_ALIAS          dechord"
fi
