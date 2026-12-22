#!/usr/bin/env bash
# Publishes the current version as a GitHub release, from a build signed on this machine.
#
#   tools/drop-release.sh
#
# 1. Builds the signed release APK (./gradlew assembleRelease; set the CROWNFALL_KEYSTORE variables
#    to sign with the release key, see docs/Releasing.md).
# 2. Force-pushes it, with the browser version, its version number and the current main commit, to the
#    apk-drop branch.
# 3. The "Publish APK" workflow on that branch creates the release v<version> with the changelog
#    section as notes, then rebuilds the website.
#
# Run it after the version bump is pushed to main. A version that already has a release is skipped.
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(sed -n "s/^const VERSION = '\(.*\)';/\1/p" src/data.js)
commit=$(git rev-parse HEAD)
./gradlew -q assembleRelease
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/release" "$work/.github/workflows"
cp app/build/outputs/apk/release/app-release.apk "$work/release/Crownfall-$version.apk"
python3 build.py >/dev/null
cp dist/index.html "$work/release/Crownfall-$version.html"
echo "$version" > "$work/release/version.txt"
echo "$commit" > "$work/release/commit.txt"
cp tools/publish-apk.yml "$work/.github/workflows/publish-apk.yml"
remote=$(git remote get-url origin)
(
  cd "$work"
  git init -q -b apk-drop
  git -c user.name="$(git -C "$OLDPWD" config user.name)" -c user.email="$(git -C "$OLDPWD" config user.email)" \
    commit -q --allow-empty -m "Crownfall $version" 2>/dev/null || true
  git add -A
  git -c user.name="$(git -C "$OLDPWD" config user.name)" -c user.email="$(git -C "$OLDPWD" config user.email)" \
    commit -q --amend -m "Crownfall $version (built from $commit)"
  git push -q -f "$remote" apk-drop:apk-drop
)
echo "Pushed Crownfall $version to apk-drop; the Publish APK workflow will release it."
