#!/usr/bin/env bash
# Install the freshly built Android debug APK, launch it and dump the first
# screen plus the Rust/WebView log tail.
#
# Usage:
#   scripts/android-run.sh [serial]
#
# Requires ANDROID_HOME (defaults to D:/Android/Sdk) and a device authorised in
# `adb devices`. MSYS path conversion is disabled so /data/local/tmp stays an
# Android path instead of becoming a Windows one.
set -euo pipefail

SDK="${ANDROID_HOME:-D:/Android/Sdk}"
ADB="$SDK/platform-tools/adb.exe"
APK="D:/dev/IDER/src-tauri/gen/android/app/build/outputs/apk/arm64/debug/app-arm64-debug.apk"
PKG="com.houxue.app"
ACTIVITY="$PKG/.MainActivity"

if [[ ! -f "$APK" ]]; then
  echo "APK missing: $APK" >&2
  echo "Build it first: npx tauri android build --apk --debug --target aarch64 --split-per-abi" >&2
  exit 1
fi

SERIAL="${1:-}"
if [[ -z "$SERIAL" ]]; then
  SERIAL="$("$ADB" devices | awk '/[[:space:]]device$/{print $1; exit}')"
fi
if [[ -z "$SERIAL" ]]; then
  echo "No authorised device. Check 'adb devices'." >&2
  exit 1
fi

echo "== device: $SERIAL"
"$ADB" -s "$SERIAL" install -r -t "$APK"

echo "== launching $ACTIVITY"
"$ADB" -s "$SERIAL" shell am start -n "$ACTIVITY"

sleep 8

SHOT="${TMPDIR:-/tmp}/houxue-android.png"
"$ADB" -s "$SERIAL" exec-out screencap -p > "$SHOT"
echo "== screenshot: $SHOT"

echo "== log tail"
"$ADB" -s "$SERIAL" logcat -d -s RustStdoutStderr:V chromium:E AndroidRuntime:E | tail -40
