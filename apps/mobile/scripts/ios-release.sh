#!/usr/bin/env bash
# Builds the Frigear app against production, archives it and uploads it to App Store Connect (TestFlight).
# Run from the repository root: `pnpm mobile:ios:release` (add `--no-upload` to only archive and export an .ipa).
#
# Needs: the production client id (apps/mobile/.env.production or NUXT_PUBLIC_AUTHENTICATION_CLIENT_CLIENT_ID), Xcode signed in
# to an Apple ID of the Frigear team (SG6XDS9GLT), and the app created in App Store Connect for nu.frigear.app.v1.
# The build number is the current UTC time (yymmddHHMM) unless BUILD_NUMBER is set; the version is MARKETING_VERSION in
# the Xcode project unless MARKETING_VERSION is set.
set -euo pipefail

cd "$(dirname "$0")/.."

UPLOAD=1
[[ "${1:-}" == "--no-upload" ]] && UPLOAD=0

# TestFlight and App Store builds always sign in at and call the production website; only the client id comes from
# apps/mobile/.env.production (gitignored) or the environment.
RELEASE_HOST=https://frigear-nu.frigear.workers.dev
ENV_FILE=.env.production
CLIENT_ID="${NUXT_PUBLIC_AUTHENTICATION_CLIENT_CLIENT_ID:-}"
if [[ -z "$CLIENT_ID" && -f "$ENV_FILE" ]]; then
  CLIENT_ID="$(grep -E '^NUXT_PUBLIC_AUTHENTICATION_CLIENT_CLIENT_ID=' "$ENV_FILE" | tail -1 | cut -d= -f2- | tr -d "\"' ")"
fi
if [[ -z "$CLIENT_ID" ]]; then
  echo "No production client id: set NUXT_PUBLIC_AUTHENTICATION_CLIENT_CLIENT_ID in apps/mobile/$ENV_FILE (the id of the" >&2
  echo "app registered on $RELEASE_HOST, redirect URI nu.frigear.app.v1:/auth/callback)." >&2
  exit 1
fi
if [[ "$CLIENT_ID" == "mobile" ]]; then
  echo "The client id is the development client 'mobile': use the id of the app registered on $RELEASE_HOST." >&2
  exit 1
fi
# Process env wins over any dotenv file, so a stray issuer in .env or .env.production cannot leak into a release.
export NUXT_PUBLIC_AUTHENTICATION_CLIENT_ISSUER="$RELEASE_HOST"
export NUXT_PUBLIC_AUTHENTICATION_CLIENT_API_BASE="$RELEASE_HOST"
export NUXT_PUBLIC_AUTHENTICATION_CLIENT_CLIENT_ID="$CLIENT_ID"
unset MOBILE_LAN

BUILD_NUMBER="${BUILD_NUMBER:-$(date -u +%y%m%d%H%M)}"
VERSION_ARGS=()
[[ -n "${MARKETING_VERSION:-}" ]] && VERSION_ARGS+=("MARKETING_VERSION=$MARKETING_VERSION")

OUT=ios/App/build/release
ARCHIVE="$OUT/Frigear.xcarchive"
rm -rf "$OUT"
mkdir -p "$OUT"

echo "› Building the web app against $RELEASE_HOST"
pnpm exec frigear-mobile native --if-missing
# --dotenv keeps the development .env (localhost) out of the release; the exported values above win over the file.
pnpm exec nuxt generate --dotenv "$ENV_FILE"
pnpm exec cap sync ios

echo "› Archiving build $BUILD_NUMBER"
xcodebuild archive \
  -project ios/App/App.xcodeproj \
  -scheme App \
  -configuration Release \
  -destination 'generic/platform=iOS' \
  -archivePath "$ARCHIVE" \
  -allowProvisioningUpdates \
  CURRENT_PROJECT_VERSION="$BUILD_NUMBER" \
  ${VERSION_ARGS[@]+"${VERSION_ARGS[@]}"}

EXPORT_OPTIONS=ios/ExportOptions.plist
if [[ "$UPLOAD" == 0 ]]; then
  EXPORT_OPTIONS="$OUT/ExportOptions.plist"
  cp ios/ExportOptions.plist "$EXPORT_OPTIONS"
  plutil -replace destination -string export "$EXPORT_OPTIONS"
fi

echo "› Exporting$([[ "$UPLOAD" == 1 ]] && echo ' and uploading to App Store Connect')"
xcodebuild -exportArchive \
  -archivePath "$ARCHIVE" \
  -exportOptionsPlist "$EXPORT_OPTIONS" \
  -exportPath "$OUT/export" \
  -allowProvisioningUpdates

if [[ "$UPLOAD" == 1 ]]; then
  echo "✓ Uploaded build $BUILD_NUMBER. It shows in App Store Connect → TestFlight after processing (5–30 min)."
else
  echo "✓ Exported $OUT/export (build $BUILD_NUMBER). Upload it with Transporter, or run without --no-upload."
fi
echo "  Run 'pnpm mobile:sync' to go back to the development build."
