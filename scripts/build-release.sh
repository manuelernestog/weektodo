#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

VERSION="$(node -p "require('./package.json').version")"
OUT_DIR="$ROOT_DIR/dist/releases/v${VERSION}"

BUILD_MAC_ARM=false
BUILD_MAC_INTEL=false
BUILD_ANDROID=false
DO_UPLOAD=false
UPLOAD_ONLY=false
TARGETS_SPECIFIED=false

for arg in "$@"; do
  case "$arg" in
    --all)
      BUILD_MAC_ARM=true
      BUILD_MAC_INTEL=true
      BUILD_ANDROID=true
      TARGETS_SPECIFIED=true
      ;;
    --mac)
      BUILD_MAC_ARM=true
      BUILD_MAC_INTEL=true
      TARGETS_SPECIFIED=true
      ;;
    --mac-arm)
      BUILD_MAC_ARM=true
      TARGETS_SPECIFIED=true
      ;;
    --mac-intel)
      BUILD_MAC_INTEL=true
      TARGETS_SPECIFIED=true
      ;;
    --android)
      BUILD_ANDROID=true
      TARGETS_SPECIFIED=true
      ;;
    --upload)
      DO_UPLOAD=true
      ;;
    --upload-only)
      DO_UPLOAD=true
      UPLOAD_ONLY=true
      ;;
    -h|--help)
      cat <<'EOF'
Usage: ./scripts/build-release.sh [options]

Builds local release artifacts into dist/releases/v<version>/.
With no target options, builds macOS ARM64, macOS Intel (x64), and Android APK.

Options:
  --all           Build macOS ARM64, macOS Intel, and Android APK
  --mac           Build macOS ARM64 and macOS Intel (x64)
  --mac-arm       Build macOS Apple Silicon (aarch64-apple-darwin)
  --mac-intel     Build macOS Intel (x86_64-apple-darwin)
  --android       Build Android APK (aarch64)
  --upload        After building, upload artifacts to GitHub draft release v<version>
                  and merge latest.macos.json into latest.json (requires gh CLI)
  --upload-only   Skip building and only upload existing artifacts from dist/releases/v<version>/
  -h, --help      Show this help message

Optional macOS updater signing env vars (required when createUpdaterArtifacts=true):
  TAURI_SIGNING_PRIVATE_KEY          Private key contents or path to .key file
  TAURI_SIGNING_PRIVATE_KEY_PASSWORD Key password (if encrypted)

Optional Android signing env vars:
  ANDROID_KEYSTORE_PATH       Path to .jks/.keystore file
  ANDROID_KEYSTORE_PASSWORD   Keystore password
  ANDROID_KEY_ALIAS           Key alias
  ANDROID_KEY_PASSWORD        Key password (defaults to keystore password)
EOF
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 1
      ;;
  esac
done

if [[ "$TARGETS_SPECIFIED" == false ]]; then
  BUILD_MAC_ARM=true
  BUILD_MAC_INTEL=true
  BUILD_ANDROID=true
fi

mkdir -p "$OUT_DIR"

if [[ "$UPLOAD_ONLY" == false && ("$BUILD_MAC_ARM" == true || "$BUILD_MAC_INTEL" == true) && -z "${TAURI_SIGNING_PRIVATE_KEY:-}" ]]; then
  echo "Warning: TAURI_SIGNING_PRIVATE_KEY is not set." >&2
  echo "Because createUpdaterArtifacts is true in src-tauri/tauri.conf.json, macOS builds require it to generate .sig updater files." >&2
  echo "Export TAURI_SIGNING_PRIVATE_KEY (and TAURI_SIGNING_PRIVATE_KEY_PASSWORD if applicable), then re-run." >&2
  exit 1
fi

copy_macos_artifacts() {
  local target="$1"
  local arch_dir="$2"
  local arch_suffix="$3"
  local bundle_dir="$ROOT_DIR/src-tauri/target/${target}/release/bundle"
  local dest="$OUT_DIR/macos/${arch_dir}"
  mkdir -p "$dest"

  find "$bundle_dir" -maxdepth 2 -type f -name '*.dmg' -exec cp -f {} "$dest/" \;

  while IFS= read -r file; do
    local base
    base="$(basename "$file")"
    local renamed="${base%.app.tar.gz}_${VERSION}_${arch_suffix}.app.tar.gz"
    cp -f "$file" "$dest/$renamed"
  done < <(find "$bundle_dir" -maxdepth 2 -type f -name '*.app.tar.gz')

  while IFS= read -r file; do
    local base
    base="$(basename "$file")"
    local renamed="${base%.app.tar.gz.sig}_${VERSION}_${arch_suffix}.app.tar.gz.sig"
    cp -f "$file" "$dest/$renamed"
  done < <(find "$bundle_dir" -maxdepth 2 -type f -name '*.app.tar.gz.sig')

  echo "  -> Copied macOS (${arch_dir}) artifacts to $dest"
}

if [[ "$UPLOAD_ONLY" == false && "$BUILD_MAC_ARM" == true ]]; then
  echo "==> Building macOS Apple Silicon (aarch64-apple-darwin)..."
  pnpm tauri build --target aarch64-apple-darwin
  copy_macos_artifacts "aarch64-apple-darwin" "arm64" "aarch64"
fi

if [[ "$UPLOAD_ONLY" == false && "$BUILD_MAC_INTEL" == true ]]; then
  echo "==> Checking Rust target x86_64-apple-darwin..."
  if ! rustup target list --installed | grep -qx "x86_64-apple-darwin"; then
    rustup target add x86_64-apple-darwin
  fi
  echo "==> Building macOS Intel (x86_64-apple-darwin)..."
  pnpm tauri build --target x86_64-apple-darwin
  copy_macos_artifacts "x86_64-apple-darwin" "x64" "x64"
fi

if [[ "$UPLOAD_ONLY" == false && "$BUILD_ANDROID" == true ]]; then
  export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
  if [[ -z "${NDK_HOME:-}" && -d "$ANDROID_HOME/ndk" ]]; then
    NDK_HOME="$(find "$ANDROID_HOME/ndk" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -n 1)"
    export NDK_HOME
  fi

  echo "==> Building Android APK (aarch64)..."
  pnpm tauri android build --apk --target aarch64

  ANDROID_DEST="$OUT_DIR/android"
  mkdir -p "$ANDROID_DEST"

  APK_PATH="$(find "$ROOT_DIR/src-tauri/gen/android/app/build/outputs/apk" -type f -name '*.apk' | sort | head -n 1)"
  if [[ -z "$APK_PATH" ]]; then
    echo "Error: APK not found after build." >&2
    exit 1
  fi

  if [[ -n "${ANDROID_KEYSTORE_PATH:-}" && -n "${ANDROID_KEYSTORE_PASSWORD:-}" && -n "${ANDROID_KEY_ALIAS:-}" ]]; then
    APKSIGNER="$(find "$ANDROID_HOME/build-tools" -name apksigner 2>/dev/null | sort -V | tail -n 1)"
    if [[ -z "$APKSIGNER" ]]; then
      echo "Error: apksigner not found under $ANDROID_HOME/build-tools" >&2
      exit 1
    fi
    KEY_PASS="${ANDROID_KEY_PASSWORD:-$ANDROID_KEYSTORE_PASSWORD}"
    OUT_APK="$ANDROID_DEST/WeekToDo-v${VERSION}-android.apk"
    echo "==> Signing Android APK..."
    "$APKSIGNER" sign \
      --ks "$ANDROID_KEYSTORE_PATH" \
      --ks-key-alias "$ANDROID_KEY_ALIAS" \
      --ks-pass "pass:${ANDROID_KEYSTORE_PASSWORD}" \
      --key-pass "pass:${KEY_PASS}" \
      --out "$OUT_APK" \
      "$APK_PATH"
    echo "  -> Signed APK saved to $OUT_APK"
  else
    OUT_APK="$ANDROID_DEST/WeekToDo-v${VERSION}-android-unsigned.apk"
    cp -f "$APK_PATH" "$OUT_APK"
    echo "  -> Unsigned APK copied to $OUT_APK (set ANDROID_KEYSTORE_PATH/PASSWORD/ALIAS to sign automatically)"
  fi
fi

generate_macos_latest_snippet() {
  local snippet_path="$OUT_DIR/latest.macos.json"
  OUT_DIR="$OUT_DIR" VERSION="$VERSION" node -e '
const fs = require("fs");
const path = require("path");

const outDir = process.env.OUT_DIR;
const version = process.env.VERSION;
const baseUrl = `https://github.com/manuelernestog/weektodo/releases/download/v${version}`;

const targets = [
  { dir: "arm64", suffix: "aarch64", keys: ["darwin-aarch64", "darwin-aarch64-app"] },
  { dir: "x64", suffix: "x64", keys: ["darwin-x86_64", "darwin-x86_64-app"] }
];

const platforms = {};
for (const t of targets) {
  const folder = path.join(outDir, "macos", t.dir);
  if (!fs.existsSync(folder)) continue;
  const sigFile = fs.readdirSync(folder).find((f) => f.endsWith(`_${version}_${t.suffix}.app.tar.gz.sig`));
  if (!sigFile) continue;
  const archiveFile = sigFile.slice(0, -4);
  if (!fs.existsSync(path.join(folder, archiveFile))) continue;

  const entry = {
    signature: fs.readFileSync(path.join(folder, sigFile), "utf8").trim(),
    url: `${baseUrl}/${archiveFile}`
  };
  for (const key of t.keys) {
    platforms[key] = entry;
  }
}

if (Object.keys(platforms).length > 0) {
  const dest = path.join(outDir, "latest.macos.json");
  fs.writeFileSync(dest, JSON.stringify(platforms, null, 2) + "\n", "utf8");
  console.log(`  -> Generated macOS updater snippet at ${dest}`);
}
'
}

if [[ "$UPLOAD_ONLY" == false && -d "$OUT_DIR/macos" ]]; then
  generate_macos_latest_snippet
fi

upload_to_github_release() {
  local tag="v${VERSION}"
  local repo="${GITHUB_REPO:-manuelernestog/weektodo}"
  if ! command -v gh >/dev/null 2>&1; then
    echo "Error: GitHub CLI (gh) is required for --upload. Install it with: brew install gh" >&2
    exit 1
  fi

  local files=()
  if [[ "$BUILD_MAC_ARM" == true && -d "$OUT_DIR/macos/arm64" ]]; then
    while IFS= read -r file; do
      files+=("$file")
    done < <(find "$OUT_DIR/macos/arm64" -type f \( -name '*.dmg' -o -name '*.app.tar.gz' -o -name '*.app.tar.gz.sig' \) | sort)
  fi
  if [[ "$BUILD_MAC_INTEL" == true && -d "$OUT_DIR/macos/x64" ]]; then
    while IFS= read -r file; do
      files+=("$file")
    done < <(find "$OUT_DIR/macos/x64" -type f \( -name '*.dmg' -o -name '*.app.tar.gz' -o -name '*.app.tar.gz.sig' \) | sort)
  fi
  if [[ "$BUILD_ANDROID" == true && -d "$OUT_DIR/android" ]]; then
    while IFS= read -r file; do
      files+=("$file")
    done < <(find "$OUT_DIR/android" -type f -name '*.apk' | sort)
  fi

  if [[ ${#files[@]} -eq 0 ]]; then
    echo "Error: No release artifacts found under $OUT_DIR to upload." >&2
    exit 1
  fi

  echo "==> Checking GitHub release ${tag} on ${repo}..."
  if ! gh release view "$tag" --repo "$repo" >/dev/null 2>&1; then
    echo "  -> Release ${tag} not found; creating draft release..."
    gh release create "$tag" --repo "$repo" --draft --title "WeekToDo ${tag}" --notes "Instaladores de WeekToDo ${tag}."
  fi

  echo "==> Uploading ${#files[@]} artifact(s) to GitHub release ${tag} (sequentially with retry)..."
  for file in "${files[@]}"; do
    local base
    base="$(basename "$file")"
    local attempt=1
    local max_attempts=3
    while true; do
      echo "  -> Uploading ${base} (attempt ${attempt}/${max_attempts})..."
      if gh release upload "$tag" "$file" --repo "$repo" --clobber; then
        break
      fi
      if [[ "$attempt" -ge "$max_attempts" ]]; then
        echo "Error: Failed to upload ${base} after ${max_attempts} attempts." >&2
        exit 1
      fi
      attempt=$((attempt + 1))
      sleep 3
    done
  done

  local snippet_path="$OUT_DIR/latest.macos.json"
  if [[ ("$BUILD_MAC_ARM" == true || "$BUILD_MAC_INTEL" == true) && -f "$snippet_path" ]]; then
    local tmp_dir
    tmp_dir="$(mktemp -d)"

    echo "==> Updating latest.json on GitHub release ${tag}..."
    gh release download "$tag" --repo "$repo" --pattern "latest.json" --dir "$tmp_dir" --clobber >/dev/null 2>&1 || true

    TMP_DIR="$tmp_dir" SNIPPET_PATH="$snippet_path" VERSION="$VERSION" node -e '
const fs = require("fs");
const path = require("path");

const tmpDir = process.env.TMP_DIR;
const snippetPath = process.env.SNIPPET_PATH;
const version = process.env.VERSION;
const latestPath = path.join(tmpDir, "latest.json");

const macPlatforms = JSON.parse(fs.readFileSync(snippetPath, "utf8"));
let latest;
if (fs.existsSync(latestPath)) {
  latest = JSON.parse(fs.readFileSync(latestPath, "utf8"));
  latest.platforms = Object.assign({}, latest.platforms, macPlatforms);
} else {
  latest = {
    version,
    notes: `WeekToDo v${version}`,
    pub_date: new Date().toISOString(),
    platforms: macPlatforms
  };
}

fs.writeFileSync(latestPath, JSON.stringify(latest, null, 2) + "\n", "utf8");
'

    gh release upload "$tag" "$tmp_dir/latest.json" --repo "$repo" --clobber
    rm -rf "$tmp_dir"
    echo "  -> Merged macOS updater entries into latest.json and uploaded."
  fi
}

if [[ "$DO_UPLOAD" == true ]]; then
  upload_to_github_release
fi

echo ""
echo "Done! Artifacts organized in: $OUT_DIR"
find "$OUT_DIR" -type f | sort
