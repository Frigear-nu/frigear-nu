#!/usr/bin/env bash
# Builds the Frigear app against production, archives it and uploads it to App Store Connect (TestFlight).
# Run from the repository root: `pnpm mobile:ios:release` (add `--no-upload` to only archive and export an .ipa).
#
# Needs: the app created in App Store Connect for nu.frigear.app.v1, and Xcode signed in to an Apple ID of the Frigear
# team (SG6XDS9GLT) or an App Store Connect API key (role Admin) in ASC_KEY_PATH (the .p8 file), ASC_KEY_ID and
# ASC_ISSUER_ID. CI uses a key: .github/workflows/mobile-testflight.yml. APPLE_TEAM_ID signs with another team.
# The build number is the current UTC time (yymmddHHMM) unless BUILD_NUMBER is set; the version is MARKETING_VERSION in
# the Xcode project unless MARKETING_VERSION is set.
set -euo pipefail

cd "$(dirname "$0")/.."

UPLOAD=1
[[ "${1:-}" == "--no-upload" ]] && UPLOAD=0

# TestFlight and App Store builds always sign in at and call the production website. The client id is the website's
# configured public client `mobile` (apps/website/nuxt.config.ts registers it, with nu.frigear.app.v1:/auth/callback, on
# every deployment), unless NUXT_PUBLIC_AUTHENTICATION_CLIENT_CLIENT_ID is set in the environment or in
# apps/mobile/.env.production (gitignored) for an app registered on the website instead.
RELEASE_HOST=https://frigear-nu.frigear.workers.dev
ENV_FILE=.env.production
CLIENT_ID="${NUXT_PUBLIC_AUTHENTICATION_CLIENT_CLIENT_ID:-}"
if [[ -z "$CLIENT_ID" && -f "$ENV_FILE" ]]; then
  CLIENT_ID="$(grep -E '^NUXT_PUBLIC_AUTHENTICATION_CLIENT_CLIENT_ID=' "$ENV_FILE" | tail -1 | cut -d= -f2- | tr -d "\"' ")"
fi
CLIENT_ID="${CLIENT_ID:-mobile}"
# Process env wins over any dotenv file, so a stray issuer in .env or .env.production cannot leak into a release.
export NUXT_PUBLIC_AUTHENTICATION_CLIENT_ISSUER="$RELEASE_HOST"
export NUXT_PUBLIC_AUTHENTICATION_CLIENT_API_BASE="$RELEASE_HOST"
export NUXT_PUBLIC_AUTHENTICATION_CLIENT_CLIENT_ID="$CLIENT_ID"
unset MOBILE_LAN

BUILD_NUMBER="${BUILD_NUMBER:-$(date -u +%y%m%d%H%M)}"
VERSION_ARGS=()
[[ -n "${MARKETING_VERSION:-}" ]] && VERSION_ARGS+=("MARKETING_VERSION=$MARKETING_VERSION")

TEAM_ARGS=()
[[ -n "${APPLE_TEAM_ID:-}" ]] && TEAM_ARGS+=("DEVELOPMENT_TEAM=$APPLE_TEAM_ID")

AUTH_ARGS=()
if [[ -n "${ASC_KEY_PATH:-}" ]]; then
  : "${ASC_KEY_ID:?ASC_KEY_ID is needed with ASC_KEY_PATH}" "${ASC_ISSUER_ID:?ASC_ISSUER_ID is needed with ASC_KEY_PATH}"
  AUTH_ARGS=(-authenticationKeyPath "$ASC_KEY_PATH" -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID")
fi

OUT=ios/App/build/release
ARCHIVE="$OUT/Frigear.xcarchive"
rm -rf "$OUT"
mkdir -p "$OUT"

echo "› Building the web app against $RELEASE_HOST"
pnpm exec frigear-mobile native --if-missing
# --dotenv keeps the development .env (localhost) out of the release; the exported values above win over the file.
pnpm exec nuxt generate --dotenv "$ENV_FILE"
pnpm exec cap sync ios

# The archive is built without a certificate; only the export below signs for real, with Apple's cloud-managed
# distribution certificate. With automatic signing here, every fresh CI machine creates another Apple Development
# certificate, until the team reaches Apple's limit and the archive fails.
echo "› Archiving build $BUILD_NUMBER"
xcodebuild archive \
  -project ios/App/App.xcodeproj \
  -scheme App \
  -configuration Release \
  -destination 'generic/platform=iOS' \
  -archivePath "$ARCHIVE" \
  CODE_SIGNING_ALLOWED=NO \
  CURRENT_PROJECT_VERSION="$BUILD_NUMBER" \
  ${TEAM_ARGS[@]+"${TEAM_ARGS[@]}"} \
  ${VERSION_ARGS[@]+"${VERSION_ARGS[@]}"}

# The export takes the app's entitlements from its signature, so sign it ad hoc (no certificate) to carry them over.
# Nested code goes first: codesign refuses an app with unsigned frameworks.
APP="$ARCHIVE/Products/Applications/App.app"
for item in "$APP"/Frameworks/*; do
  [[ -e "$item" ]] && codesign --force --sign - "$item"
done
codesign --force --sign - --entitlements ios/App/App/App.entitlements "$APP"
SIGNED_ENTITLEMENTS="$(codesign -d --entitlements - --xml "$APP" 2>/dev/null)"
if [[ "$SIGNED_ENTITLEMENTS" != *com.apple.developer.nfc.readersession.formats* ]]; then
  echo "✗ The archived app lost its NFC entitlement; not exporting it." >&2
  exit 1
fi

EXPORT_OPTIONS="$OUT/ExportOptions.plist"
cp ios/ExportOptions.plist "$EXPORT_OPTIONS"
[[ "$UPLOAD" == 0 ]] && plutil -replace destination -string export "$EXPORT_OPTIONS"
[[ -n "${APPLE_TEAM_ID:-}" ]] && plutil -replace teamID -string "$APPLE_TEAM_ID" "$EXPORT_OPTIONS"

echo "› Exporting$([[ "$UPLOAD" == 1 ]] && echo ' and uploading to App Store Connect')"
xcodebuild -exportArchive \
  -archivePath "$ARCHIVE" \
  -exportOptionsPlist "$EXPORT_OPTIONS" \
  -exportPath "$OUT/export" \
  -allowProvisioningUpdates \
  ${AUTH_ARGS[@]+"${AUTH_ARGS[@]}"}

if [[ "$UPLOAD" == 1 ]]; then
  echo "✓ Uploaded build $BUILD_NUMBER. It shows in App Store Connect → TestFlight after processing (5–30 min)."
else
  echo "✓ Exported $OUT/export (build $BUILD_NUMBER). Upload it with Transporter, or run without --no-upload."
fi
echo "  Run 'pnpm mobile:sync' to go back to the development build."
