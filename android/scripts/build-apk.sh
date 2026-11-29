#!/usr/bin/env bash
# Compila el APK de Aurelius IDE sin Gradle ni el SDK manager de Google.
#
# Requisitos (Ubuntu/Debian):  sudo apt-get install aapt zipalign apksigner dalvik-exchange openjdk-17-jdk
# (en Arch/Omarchy: android-sdk-build-tools desde AUR, o usa Gradle/Android Studio con app/build.gradle)
#
# Uso:   bash android/scripts/build-apk.sh [--skip-web] [--debug] [--aab]
#        --aab además genera el Android App Bundle para Google Play (descarga bundletool de GitHub).
# Firma: por defecto genera android/keystore/aurelius-dev.jks (ignorado por git).
#        Para una firma propia: AURELIUS_KEYSTORE=... AURELIUS_KEYSTORE_PASS=... AURELIUS_KEY_ALIAS=...
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
APP="$HERE/app/src/main"
BUILD="$HERE/build"
OUT="$BUILD/outputs"
TOOLS="${AURELIUS_ANDROID_TOOLS:-$HOME/.cache/aurelius-android}"

# android.jar de API 34 (Android 14) publicado por Robolectric en Maven Central.
ANDROID_ALL_VERSION="14-robolectric-10818077"
ANDROID_ALL_SHA256="${ANDROID_ALL_SHA256:-}"
PACKAGE="com.aurelius.ide"
MIN_SDK=24
TARGET_SDK=35

SKIP_WEB=0
AAB=0
BUNDLETOOL_VERSION="1.17.2"
BUNDLETOOL_SHA256="2d4ad908faea64047c1cc9cb747e6aa667c6ab192e09607bd16b67246a8cd6ae"
DEBUGGABLE=0
for arg in "$@"; do
  case "$arg" in
    --skip-web) SKIP_WEB=1 ;;
    --debug) DEBUGGABLE=1 ;;
    --aab) AAB=1 ;;
    *) echo "Opción desconocida: $arg" >&2; exit 2 ;;
  esac
done

# Los JVM del entorno pueden imprimir avisos de opciones; no afectan.
unset _JAVA_OPTIONS || true

step() { printf '\n\033[1;36m▸ %s\033[0m\n' "$*"; }
need() { command -v "$1" >/dev/null 2>&1 || { echo "Falta '$1'. $2" >&2; exit 1; }; }

need aapt2 "Instala el paquete 'aapt'."
need zipalign "Instala el paquete 'zipalign'."
need apksigner "Instala el paquete 'apksigner'."
need javac "Instala un JDK 17 o superior."
need keytool "Instala un JDK 17 o superior."
DEXER=""
if command -v d8 >/dev/null 2>&1; then DEXER=d8
elif command -v dalvik-exchange >/dev/null 2>&1; then DEXER=dx
else echo "Falta un dexer: instala 'dalvik-exchange' (dx) o 'd8'." >&2; exit 1; fi

# Versión propia de la app Android (android/version.json): versionCode debe crecer en cada entrega
# para que Android acepte el APK como actualización.
VERSION_NAME="$(node -p "require('$HERE/version.json').versionName" 2>/dev/null || echo 1.0.0)"
VERSION_CODE="${AURELIUS_VERSION_CODE:-$(node -p "require('$HERE/version.json').versionCode" 2>/dev/null || echo 1)}"

# ---------------------------------------------------------------- framework
mkdir -p "$TOOLS"
ANDROID_JAR="$TOOLS/android-all-$ANDROID_ALL_VERSION.jar"
FRAMEWORK_RES="$TOOLS/framework-res-$ANDROID_ALL_VERSION.jar"
if [ ! -f "$ANDROID_JAR" ]; then
  step "Descargando framework de Android 14 (Maven Central, una sola vez)"
  curl -fL --retry 3 -o "$ANDROID_JAR.part" \
    "https://repo1.maven.org/maven2/org/robolectric/android-all/$ANDROID_ALL_VERSION/android-all-$ANDROID_ALL_VERSION.jar"
  if [ -n "$ANDROID_ALL_SHA256" ]; then echo "$ANDROID_ALL_SHA256  $ANDROID_JAR.part" | sha256sum -c -; fi
  mv "$ANDROID_JAR.part" "$ANDROID_JAR"
fi
if [ ! -f "$FRAMEWORK_RES" ]; then
  tmp="$(mktemp -d)"
  (cd "$tmp" && unzip -q -o "$ANDROID_JAR" resources.arsc AndroidManifest.xml && zip -q -0 "$FRAMEWORK_RES" resources.arsc AndroidManifest.xml)
  rm -rf "$tmp"
fi

# ---------------------------------------------------------------- interfaz web
if [ "$SKIP_WEB" = 0 ]; then
  step "Compilando la interfaz (Vite)"
  (cd "$ROOT" && { [ -d node_modules ] || npm ci; } && npx vite build --config android/vite.config.js --logLevel warn)
fi
[ -f "$APP/assets/www/index.html" ] || { echo "No hay interfaz compilada en $APP/assets/www (quita --skip-web)." >&2; exit 1; }

rm -rf "$BUILD/intermediates"
mkdir -p "$BUILD/intermediates"/{gen,classes,dex} "$OUT"
I="$BUILD/intermediates"

# ---------------------------------------------------------------- recursos
step "Recursos (aapt2)"
MANIFEST="$I/AndroidManifest.xml"
sed -e "s|<manifest xmlns:android=\"http://schemas.android.com/apk/res/android\">|<manifest xmlns:android=\"http://schemas.android.com/apk/res/android\" package=\"$PACKAGE\" android:versionCode=\"$VERSION_CODE\" android:versionName=\"$VERSION_NAME\">|" \
    "$APP/AndroidManifest.xml" > "$MANIFEST"
grep -q "package=\"$PACKAGE\"" "$MANIFEST" || { echo "No se pudo preparar el manifiesto" >&2; exit 1; }
if [ "$DEBUGGABLE" = 1 ]; then
  sed -i 's/<application/<application android:debuggable="true"/' "$MANIFEST"
fi
aapt2 compile --dir "$APP/res" -o "$I/res.zip"
aapt2 link \
  -I "$FRAMEWORK_RES" \
  --manifest "$MANIFEST" \
  --min-sdk-version "$MIN_SDK" \
  --target-sdk-version "$TARGET_SDK" \
  --version-code "$VERSION_CODE" \
  --version-name "$VERSION_NAME" \
  -A "$APP/assets" \
  --java "$I/gen" \
  --auto-add-overlay \
  -o "$I/base.apk" \
  "$I/res.zip"

# ---------------------------------------------------------------- código
step "Java → bytecode"
mapfile -t SOURCES < <(find "$APP/java" "$I/gen" -name '*.java')
javac --release 8 -Xlint:-options -nowarn -encoding UTF-8 \
  -cp "$ANDROID_JAR" -d "$I/classes" "${SOURCES[@]}" 2>&1 | grep -v '^Picked up' || true
[ -n "$(find "$I/classes" -name '*.class' -print -quit)" ] || { echo "javac no generó clases" >&2; exit 1; }

step "Bytecode → dex ($DEXER)"
if [ "$DEXER" = d8 ]; then
  d8 --release --min-api "$MIN_SDK" --output "$I/dex" $(find "$I/classes" -name '*.class')
else
  dalvik-exchange --dex --min-sdk-version="$MIN_SDK" --output="$I/dex/classes.dex" "$I/classes" 2>&1 | grep -v '^Picked up' || true
fi
[ -f "$I/dex/classes.dex" ] || { echo "No se generó classes.dex" >&2; exit 1; }

# ---------------------------------------------------------------- empaquetado y firma
step "Empaquetando y firmando"
cp "$I/base.apk" "$I/unsigned.apk"
(cd "$I/dex" && zip -q -X "$I/unsigned.apk" classes.dex)
zipalign -f -p 4 "$I/unsigned.apk" "$I/aligned.apk"

KS="${AURELIUS_KEYSTORE:-$HERE/keystore/aurelius-dev.jks}"
KS_PASS="${AURELIUS_KEYSTORE_PASS:-aurelius-dev}"
KEY_ALIAS="${AURELIUS_KEY_ALIAS:-aurelius}"
if [ ! -f "$KS" ]; then
  [ -z "${AURELIUS_KEYSTORE:-}" ] || { echo "No existe el keystore $KS" >&2; exit 1; }
  mkdir -p "$(dirname "$KS")"
  keytool -genkeypair -keystore "$KS" -storepass "$KS_PASS" -keypass "$KS_PASS" -alias "$KEY_ALIAS" \
    -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=Aurelius IDE, O=Aurelius" 2>&1 | grep -v '^Picked up' || true
  echo "Keystore de desarrollo creado en $KS (guárdalo: las actualizaciones deben firmarse con la misma clave)."
fi

APK="$OUT/aurelius-ide-$VERSION_NAME.apk"
apksigner sign --ks "$KS" --ks-pass "pass:$KS_PASS" --key-pass "pass:$KS_PASS" --ks-key-alias "$KEY_ALIAS" \
  --min-sdk-version "$MIN_SDK" --out "$APK" "$I/aligned.apk"
apksigner verify "$APK"
rm -f "$APK.idsig"

SIZE="$(du -h "$APK" | cut -f1)"
step "Listo: $APK ($SIZE, versión $VERSION_NAME/$VERSION_CODE, Android 7.0+)"

# ---------------------------------------------------------------- App Bundle (Google Play)
if [ "$AAB" = 1 ]; then
  step "Android App Bundle (.aab) para Google Play"
  need jarsigner "Instala un JDK 17 o superior."
  BUNDLETOOL="$TOOLS/bundletool-all-$BUNDLETOOL_VERSION.jar"
  if [ ! -f "$BUNDLETOOL" ]; then
    curl -fL --retry 3 -o "$BUNDLETOOL.part" \
      "https://github.com/google/bundletool/releases/download/$BUNDLETOOL_VERSION/bundletool-all-$BUNDLETOOL_VERSION.jar"
    echo "$BUNDLETOOL_SHA256  $BUNDLETOOL.part" | sha256sum -c - >/dev/null
    mv "$BUNDLETOOL.part" "$BUNDLETOOL"
  fi
  # Recursos en formato protobuf (lo que exige un App Bundle).
  aapt2 link --proto-format \
    -I "$FRAMEWORK_RES" \
    --manifest "$MANIFEST" \
    --min-sdk-version "$MIN_SDK" \
    --target-sdk-version "$TARGET_SDK" \
    --version-code "$VERSION_CODE" \
    --version-name "$VERSION_NAME" \
    -A "$APP/assets" \
    --auto-add-overlay \
    -o "$I/proto.apk" \
    "$I/res.zip"
  rm -rf "$I/module" "$I/base.zip"
  mkdir -p "$I/module/manifest" "$I/module/dex"
  (cd "$I/module" && unzip -q ../proto.apk && mv AndroidManifest.xml manifest/)
  cp "$I/dex/classes.dex" "$I/module/dex/"
  (cd "$I/module" && zip -q -r -X ../base.zip manifest dex res assets resources.pb)
  AAB_OUT="$OUT/aurelius-ide-$VERSION_NAME.aab"
  rm -f "$AAB_OUT"
  java -jar "$BUNDLETOOL" build-bundle --modules="$I/base.zip" --output="$AAB_OUT"
  jarsigner -keystore "$KS" -storepass "$KS_PASS" -keypass "$KS_PASS" \
    -sigalg SHA256withRSA -digestalg SHA-256 "$AAB_OUT" "$KEY_ALIAS" >/dev/null
  jarsigner -verify "$AAB_OUT" >/dev/null && echo "Firma del .aab verificada."
  step "Listo: $AAB_OUT ($(du -h "$AAB_OUT" | cut -f1)) — súbelo en Play Console (Producción o Pruebas internas)"
fi
