#!/bin/sh
# Builds dist/bw-lite-pro-<version>.zip, the release artifact for "Load unpacked" in Chrome, dist/bw-lite-pro-<version>-chrome.zip
# for the Chrome Web Store and dist/bw-lite-pro-<version>-firefox.zip for addons.mozilla.org (files at the root, no "key": the
# stores assign their own ID). Chrome flags background.scripts as MV2-only and Firefox has no service_worker, so the Firefox
# manifest swaps one for the other.
# No .crx: Chrome only installs .crx files signed by the Chrome Web Store. The extension ID is pinned by "key" in
# manifest.json instead (public half of the release key).
set -eu
cd "$(dirname "$0")"
v=$(sed -n 's/.*"version": "\(.*\)".*/\1/p' manifest.json)
manifest() { # manifest <js mutating m> <out file>
  node -e 'const fs = require("fs"), m = JSON.parse(fs.readFileSync("manifest.json", "utf8")); eval(process.argv[1]); fs.writeFileSync(process.argv[2], JSON.stringify(m, null, 2) + "\n")' "$1" "$2"
}
name=bw-lite-pro
if [ -L dist ]; then echo 'dist must be a regular directory' >&2; exit 1; fi
mkdir -p dist
# The local Windows helper and its unpacked Chrome build also live in dist.
rm -rf "dist/$name" dist/chrome dist/firefox
find dist -maxdepth 1 -type f -name "$name-[0-9]*.zip" ! -name '*-chrome-unpacked.zip' ! -name '*-source.zip' -exec rm -f {} +
mkdir -p "dist/$name"
cr=$(printf '\r')
while IFS= read -r entry; do
  entry=${entry%"$cr"}
  target="dist/$name/$entry"
  mkdir -p "$(dirname "$target")"
  cp -R "$entry" "$target"
done < package-files.txt
(cd dist && zip -qrX "$name-$v.zip" "$name")
cp -R "dist/$name" dist/chrome && manifest 'delete m.key' dist/chrome/manifest.json
(cd dist/chrome && zip -qrX "../$name-$v-chrome.zip" .) && rm -rf dist/chrome
cp -R "dist/$name" dist/firefox && manifest 'delete m.key; m.permissions.push("webRequest"); m.background.scripts = [m.background.service_worker]; delete m.background.service_worker' dist/firefox/manifest.json
(cd dist/firefox && zip -qrX "../$name-$v-firefox.zip" .) # dist/firefox stays for web-ext lint
ls -l dist
