#!/usr/bin/env bash
# Run with "bash scripts/verify-ios.sh" on a Mac with full Xcode selected.
set -euo pipefail

if [[ $(uname -s) != Darwin ]]; then
  echo "Skyport requires macOS and Xcode for the iPhone SDK check." >&2
  exit 2
fi
cd "$(dirname "$0")/.."
xcodebuild -version
xcrun --sdk iphoneos --show-sdk-version

# Xcode may create workspace metadata. Build an isolated copy of the supplied
# project and assets, without regenerating it or changing the working tree.
work=$(mktemp -d "${TMPDIR:-/tmp}/skyport-check.XXXXXXXX")
printf 'Scratch build and diagnostics: %s\n' "$work"
mkdir "$work/public"
for dir in ios tests public/data; do
  ditto "$dir" "$work/$dir"
done
cd "$work"
src=ios/Skyport
project=ios/Skyport.xcodeproj
scheme="$project/xcshareddata/xcschemes/Skyport.xcscheme"
plutil -lint "$src/Info.plist" "$src/PrivacyInfo.xcprivacy" "$project/project.pbxproj"
xmllint --nonet --noout "$scheme"
for key in NSCameraUsageDescription NSLocalNetworkUsageDescription; do
  value=$(plutil -extract "$key" raw -expect string "$src/Info.plist")
  [[ -n "$value" ]] || { echo "Empty $key in Info.plist" >&2; exit 1; }
done
plutil -extract NSPrivacyTracking raw -expect bool "$src/PrivacyInfo.xcprivacy" >/dev/null
plutil -extract NSPrivacyAccessedAPITypes xml1 -expect array -o - "$src/PrivacyInfo.xcprivacy" >/dev/null

run_suite() {
  local files=("$src/$1.swift")
  if [[ $1 == Flight ]]; then files+=("$src/Circuit.swift" "$src/RaceLink.swift"); fi
  xcrun --sdk macosx swiftc -swift-version 5 -O "${files[@]}" "tests/$2.swift" -o "$2"
  "./$2"
}
run_suite Flight FlightTests
run_suite Models ModelTests
run_suite RoomInvite InviteTests

xcodebuild -project "$project" -scheme Skyport -configuration Release \
  -sdk iphoneos -destination 'generic/platform=iOS' -derivedDataPath "$work/DerivedData" \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO DEVELOPMENT_TEAM= build
app="$work/DerivedData/Build/Products/Release-iphoneos/Skyport.app"
for file in Skyport Info.plist PrivacyInfo.xcprivacy Assets.car Circuit.json marina.json missions.json "$src"/*.bin "$src"/*.png; do
  [[ -s "$app/${file##*/}" ]] || { echo "Missing app resource: ${file##*/}" >&2; exit 1; }
done
plutil -lint "$app/Info.plist" "$app/PrivacyInfo.xcprivacy"
echo "PASS: native logic tests and unsigned device build. Signing and iPhone testing remain separate."
