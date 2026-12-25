#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
bt="${BUILD_TOOLS:-${ANDROID_HOME:-}/build-tools/35.0.0}"
jar="${ANDROID_JAR:-${ANDROID_HOME:-}/platforms/android-35/android.jar}"
out="$PWD/build/android"
src="$PWD/mobile/android"
key="${DEBUG_KEY:-$PWD/.local/android-debug.keystore}"
mkdir -p "$out" "$(dirname "$key")"
test -s dist/index.html
tmp=$(mktemp -d "$out/work.XXXXXX")
mkdir -p "$tmp/classes"
"$bt/aapt2" compile --dir "$src/res" -o "$tmp/res.zip"
node "$src/manifest.mjs" > "$tmp/AndroidManifest.xml"
"$bt/aapt2" link -o "$tmp/base.apk" -I "$jar" --manifest "$tmp/AndroidManifest.xml" -A dist -A "$src/web" "$tmp/res.zip"
if [[ -n "${ECJ_JAR:-}" ]]; then
 java -jar "$ECJ_JAR" -8 -proc:none -bootclasspath "$jar:$bt/core-lambda-stubs.jar" -d "$tmp/classes" "$src/MainActivity.java"
else
 javac -source 8 -target 8 -bootclasspath "$jar:$bt/core-lambda-stubs.jar" -d "$tmp/classes" "$src/MainActivity.java"
fi
"$bt/d8" --min-api 26 --lib "$jar" --output "$tmp" "$tmp/classes/app/mintshade/wallet/"*.class
(cd "$tmp" && zip -q base.apk classes.dex)
"$bt/zipalign" -f 4 "$tmp/base.apk" "$tmp/aligned.apk"
if [[ ! -e "$key" ]]; then
 keytool -genkeypair -keystore "$key" -storepass android -keypass android -alias androiddebugkey -dname "CN=Mintshade Local Debug" -keyalg RSA -keysize 2048 -validity 10000
fi
"$bt/apksigner" sign --ks "$key" --ks-pass pass:android --out "$out/Mintshade-debug.apk" "$tmp/aligned.apk"
"$bt/apksigner" verify --verbose "$out/Mintshade-debug.apk"
"$bt/aapt" dump badging "$out/Mintshade-debug.apk" |head -n 9 || true
