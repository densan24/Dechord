#!/usr/bin/env bash
# Runs Gradle for the Android shell on a CI machine. When it fails, what went
# wrong is put on the run's own page as well: compile errors, failed tests and
# Gradle's reason would otherwise only be deep in the log.
#   scripts/gradle-ci.sh assembleDebug
set -uo pipefail
cd "$(dirname "$0")/../android/android" || exit 1

log=$(mktemp)
for wait in 20 60 0; do
  ./gradlew "$@" --no-daemon 2>&1 | tee "$log"
  status=$?
  # Only a library that couldn't be fetched is worth another try; a compile error or a failed test is not.
  if [ "$status" -eq 0 ] || [ "$wait" -eq 0 ] || ! grep -qE 'Could not (resolve|GET|HEAD|download) ' "$log"; then break; fi
  echo "A library could not be fetched; trying again in $wait seconds."
  sleep "$wait"
done
if [ "$status" -ne 0 ]; then
  why=$(grep -E -A6 'error: |FAILED$|What went wrong' "$log" | head -n 60)
  # An annotation is one line; %0A is how GitHub writes a new one inside it.
  why=${why//'%'/%25}
  why=${why//$'\r'/}
  echo "::error title=Gradle $1::${why//$'\n'/%0A}"
fi
exit "$status"
