#!/usr/bin/env bash
# Build the Android APK inside WSL (Ubuntu), where OpenSSL + libgit2 + LTO
# compile in a fraction of the Windows time.
#
# Run it from inside WSL:
#   bash /mnt/d/dev/IDER/scripts/wsl-android.sh                # signed release, arm64
#   bash /mnt/d/dev/IDER/scripts/wsl-android.sh --debug        # debug build (fast loop)
#   bash /mnt/d/dev/IDER/scripts/wsl-android.sh --setup-only   # just install the toolchain
#
# Outputs land in <repo>/dist-android/ on the Windows side, along with
# wsl-build.log, so the Windows session can pick them up without shell access
# to WSL.
#
# Flags:
#   --debug        build the debug variant instead of release
#   --aab          also build an Android App Bundle (Play Store)
#   --abi <name>   aarch64 (default) | armv7 | x86_64 | universal
#   --setup-only   install toolchain and exit
#   --no-sync      build in place on /mnt/d instead of copying to ~/houxue
set -euo pipefail

REPO_WIN="/mnt/d/dev/IDER"
ANDROID_API="36"
BUILD_TOOLS="36.0.0"
NDK_VERSION="26.1.10909125"
PROFILE="release"
ABI="aarch64"
MAKE_AAB=0
SETUP_ONLY=0
SYNC=1

while [ $# -gt 0 ]; do
  case "$1" in
    --debug) PROFILE="debug" ;;
    --aab) MAKE_AAB=1 ;;
    --abi) ABI="${2:?--abi needs a value}"; shift ;;
    --setup-only) SETUP_ONLY=1 ;;
    --no-sync) SYNC=0 ;;
    -h|--help) sed -n '2,20p' "$0"; exit 0 ;;
    *) echo "unknown flag: $1" >&2; exit 2 ;;
  esac
  shift
done

WORK="$HOME/houxue"
OUT_WIN="$REPO_WIN/dist-android"
mkdir -p "$OUT_WIN"
LOG="$OUT_WIN/wsl-build.log"
: > "$LOG"
exec > >(tee -a "$LOG") 2>&1

say() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31mERROR: %s\033[0m\n' "$*"; exit 1; }

say "WSL build: profile=$PROFILE abi=$ABI sync=$SYNC"
uname -srm
nproc

# ---------------------------------------------------------------- apt packages
APT_PKGS=(
  build-essential pkg-config libssl-dev perl make cmake ninja-build
  curl unzip zip rsync git file
  openjdk-17-jdk-headless
)
missing=()
for pkg in "${APT_PKGS[@]}"; do
  dpkg -s "$pkg" >/dev/null 2>&1 || missing+=("$pkg")
done

if [ ${#missing[@]} -gt 0 ]; then
  say "Installing apt packages: ${missing[*]}"
  # Ask for the sudo password once, up front and visibly: a password prompt
  # inside `apt-get` looks exactly like a hung build when output is piped.
  if ! sudo -n true 2>/dev/null; then
    printf '\n[sudo] 需要管理员权限安装依赖，请输入密码（只问这一次）：\n'
    sudo -v || die "sudo failed; run 'sudo -v' manually and retry"
  fi

  # archive.ubuntu.com is slow from this network, TUNA is not. The sed is
  # idempotent and keeps a backup next to every rewritten file.
  if ! sudo grep -rqs 'mirrors.tuna.tsinghua.edu.cn' /etc/apt/sources.list /etc/apt/sources.list.d/ 2>/dev/null; then
    say "Switching apt sources to TUNA mirror"
    for f in /etc/apt/sources.list /etc/apt/sources.list.d/*.sources /etc/apt/sources.list.d/*.list; do
      [ -f "$f" ] || continue
      sudo cp -n "$f" "$f.bak-houxue" 2>/dev/null || true
      sudo sed -i \
        -e 's|http://archive.ubuntu.com|https://mirrors.tuna.tsinghua.edu.cn|g' \
        -e 's|http://security.ubuntu.com|https://mirrors.tuna.tsinghua.edu.cn|g' \
        -e 's|http://cn.archive.ubuntu.com|https://mirrors.tuna.tsinghua.edu.cn|g' \
        -e 's|http://ports.ubuntu.com|https://mirrors.tuna.tsinghua.edu.cn|g' \
        "$f"
    done
  fi

  sudo apt-get update
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y "${missing[@]}"
else
  say "apt packages already present"
fi
export JAVA_HOME="${JAVA_HOME:-/usr/lib/jvm/java-17-openjdk-amd64}"

# ----------------------------------------------------------------------- rust
if ! command -v rustup >/dev/null 2>&1; then
  say "Installing rustup"
  export RUSTUP_DIST_SERVER="https://mirrors.tuna.tsinghua.edu.cn/rustup"
  export RUSTUP_UPDATE_ROOT="https://mirrors.tuna.tsinghua.edu.cn/rustup/rustup"
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal
fi
# shellcheck disable=SC1091
. "$HOME/.cargo/env"
say "Rust $(rustc --version)"
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android

# ----------------------------------------------------------------------- node
NODE_MAJOR=0
if command -v node >/dev/null 2>&1; then
  NODE_MAJOR="$(node -v | sed 's/^v\([0-9]*\).*/\1/')"
fi
if [ "$NODE_MAJOR" -lt 20 ]; then
  say "Installing Node 20 from the official tarball (no sudo needed)"
  NODE_VER="v20.19.0"
  tmpdir_node="$(mktemp -d)"
  curl -fL --retry 3 -o "$tmpdir_node/node.tar.xz" \
    "https://nodejs.org/dist/$NODE_VER/node-$NODE_VER-linux-x64.tar.xz"
  mkdir -p "$HOME/.local/node"
  tar -xJf "$tmpdir_node/node.tar.xz" -C "$HOME/.local/node" --strip-components=1
  rm -rf "$tmpdir_node"
  export PATH="$HOME/.local/node/bin:$PATH"
  # Persist for later shells so `node`/`npx` survive a new terminal.
  if ! grep -q '.local/node/bin' "$HOME/.bashrc" 2>/dev/null; then
    printf '\nexport PATH="$HOME/.local/node/bin:$PATH"\n' >> "$HOME/.bashrc"
  fi
fi
say "Node $(node -v) / npm $(npm -v)"

# ---------------------------------------------------------------- android sdk
SDK_ROOT="${ANDROID_HOME:-$HOME/android-sdk}"
if [ ! -d "$SDK_ROOT/platforms/android-$ANDROID_API" ]; then
  CMDLINE_ZIP="commandlinetools-linux-11076708_latest.zip"
  if [ ! -x "$SDK_ROOT/cmdline-tools/latest/bin/sdkmanager" ]; then
    say "Installing Android command-line tools into $SDK_ROOT"
    mkdir -p "$SDK_ROOT/cmdline-tools"
    tmpdir="$(mktemp -d)"
    curl -fL --retry 3 -o "$tmpdir/$CMDLINE_ZIP" "https://dl.google.com/android/repository/$CMDLINE_ZIP"
    unzip -q "$tmpdir/$CMDLINE_ZIP" -d "$SDK_ROOT/cmdline-tools"
    mv "$SDK_ROOT/cmdline-tools/cmdline-tools" "$SDK_ROOT/cmdline-tools/latest"
    rm -rf "$tmpdir"
  fi
  say "Installing platform $ANDROID_API, build-tools $BUILD_TOOLS, NDK $NDK_VERSION"
  yes | "$SDK_ROOT/cmdline-tools/latest/bin/sdkmanager" --licenses >/dev/null || true
  "$SDK_ROOT/cmdline-tools/latest/bin/sdkmanager" \
    "platform-tools" "platforms;android-$ANDROID_API" \
    "build-tools;$BUILD_TOOLS" "ndk;$NDK_VERSION"
fi
export ANDROID_HOME="$SDK_ROOT"
export ANDROID_SDK_ROOT="$SDK_ROOT"
export NDK_HOME="$ANDROID_HOME/ndk/$NDK_VERSION"
[ -d "$NDK_HOME" ] || die "NDK not found at $NDK_HOME"
say "ANDROID_HOME=$ANDROID_HOME"
say "NDK_HOME=$NDK_HOME"

# Gradle cannot reach dl.google.com from this network; mirror it. Keeping the
# file in ~/.gradle means the repo stays CI-clean.
mkdir -p "$HOME/.gradle"
if [ ! -f "$HOME/.gradle/init.gradle" ]; then
  say "Writing Gradle mirror config (~/.gradle/init.gradle)"
  cat > "$HOME/.gradle/init.gradle" <<'GRADLE'
allprojects {
    repositories {
        maven { url 'https://maven.aliyun.com/repository/google' }
        maven { url 'https://maven.aliyun.com/repository/central' }
        maven { url 'https://maven.aliyun.com/repository/gradle-plugin' }
        google()
        mavenCentral()
    }
    buildscript {
        repositories {
            maven { url 'https://maven.aliyun.com/repository/google' }
            maven { url 'https://maven.aliyun.com/repository/central' }
            maven { url 'https://maven.aliyun.com/repository/gradle-plugin' }
            google()
            mavenCentral()
        }
    }
}
GRADLE
fi

# Signing material is machine-local: reuse the Windows keystore when present.
KEYSTORE_SRC="/mnt/c/Users/leiyanlian/.workbuddy/secrets/houxue-release.jks"
KEYSTORE_PROP="$REPO_WIN/src-tauri/gen/android/keystore.properties"
WS_KEYSTORE_PROP=""
if [ -f "$KEYSTORE_SRC" ] && [ -f "$KEYSTORE_PROP" ]; then
  storepass=$(grep -m1 '^storePassword=' "$KEYSTORE_PROP" | cut -d= -f2-)
  keyalias=$(grep -m1 '^keyAlias=' "$KEYSTORE_PROP" | cut -d= -f2-)
  keypass=$(grep -m1 '^keyPassword=' "$KEYSTORE_PROP" | cut -d= -f2-)
  KEYSTORE_DST="$HOME/.houxue/houxue-release.jks"
  mkdir -p "$HOME/.houxue"
  cp -f "$KEYSTORE_SRC" "$KEYSTORE_DST"
  chmod 600 "$KEYSTORE_DST"
  WS_KEYSTORE_PROP="$KEYSTORE_DST|$storepass|$keyalias|$keypass"
  say "Keystore staged at $KEYSTORE_DST"
else
  say "No keystore found; a release build will be unsigned"
fi

if [ "$SETUP_ONLY" -eq 1 ]; then
  say "Setup complete (--setup-only)"
  exit 0
fi

# ------------------------------------------------------------------ workspace
if [ "$SYNC" -eq 1 ]; then
  say "Syncing repo to $WORK (ext4; building on /mnt/d is several times slower)"
  mkdir -p "$WORK"
  rsync -a --delete \
    --exclude node_modules --exclude dist --exclude '.git' \
    --exclude 'src-tauri/target' --exclude 'src-tauri/gen/android/app/build' \
    --exclude 'src-tauri/gen/android/.gradle' --exclude 'dist-android' \
    "$REPO_WIN/" "$WORK/"
  BUILD_DIR="$WORK"
else
  BUILD_DIR="$REPO_WIN"
fi

if [ -n "$WS_KEYSTORE_PROP" ]; then
  IFS='|' read -r ks sp alias kp <<< "$WS_KEYSTORE_PROP"
  {
    printf 'storeFile=%s\n' "$ks"
    printf 'storePassword=%s\n' "$sp"
    printf 'keyAlias=%s\n' "$alias"
    printf 'keyPassword=%s\n' "$kp"
  } > "$BUILD_DIR/src-tauri/gen/android/keystore.properties"
  chmod 600 "$BUILD_DIR/src-tauri/gen/android/keystore.properties"
fi

cd "$BUILD_DIR"

say "Installing npm dependencies"
npm ci --no-audit --no-fund

say "Cleaning previous dist"
npm run clean:dist || rm -rf dist

ARGS=(--apk --target "$ABI")
if [ "$ABI" != "universal" ]; then
  ARGS+=(--split-per-abi)
fi
if [ "$PROFILE" = "debug" ]; then
  ARGS+=(--debug)
fi

say "Building APK: npx tauri android build ${ARGS[*]}"
start=$SECONDS
npx tauri android build "${ARGS[@]}"
say "APK build finished in $((SECONDS - start))s"

if [ "$MAKE_AAB" -eq 1 ] && [ "$PROFILE" = "release" ]; then
  say "Building AAB"
  npx tauri android build --aab --target "$ABI"
fi

# ------------------------------------------------------------------- collect
say "Collecting artifacts into $OUT_WIN"
rm -f "$OUT_WIN"/*.apk "$OUT_WIN"/*.aab
find "$BUILD_DIR/src-tauri/gen/android/app/build/outputs/apk" -name '*.apk' -exec cp -f {} "$OUT_WIN/" \;
if [ "$MAKE_AAB" -eq 1 ] && [ "$PROFILE" = "release" ]; then
  find "$BUILD_DIR/src-tauri/gen/android/app/build/outputs/bundle" -name '*.aab' -exec cp -f {} "$OUT_WIN/" \;
fi
ls -lh "$OUT_WIN"/*.apk "$OUT_WIN"/*.aab 2>/dev/null || true

say "Verifying signature"
apksigner="$(find "$ANDROID_HOME/build-tools" -name apksigner | sort | tail -1)"
for apk in "$OUT_WIN"/*.apk; do
  [ -f "$apk" ] || continue
  printf '\n--- %s\n' "$(basename "$apk")"
  sha256sum "$apk"
  "$apksigner" verify --print-certs "$apk" 2>&1 | head -4 || echo "unsigned"
done

say "Done. Artifacts in $OUT_WIN; full log at $LOG"
