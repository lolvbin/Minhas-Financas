#!/bin/bash
# Gera ../Financas.apk. Uso: bash android/build.sh
# Com "demo" no final gera ../FinancasDemo.apk, um app separado com dados fictícios.
set -euo pipefail
cd "$(dirname "$0")"

JAR=/usr/lib/android-sdk/platforms/android-23/android.jar
rm -rf build
mkdir -p build/assets build/classes res/drawable
cp ../index.html ../style.css ../app.js ../core.js ../pluggy.js ../sync-engine.js ../local-store.js ../manifest.webmanifest ../icon-192.png ../icon-512.png build/assets/
if [ -n "${DEFAULT_SERVER_URL:-}" ]; then
  sed -i "s|<script type=\"module\" src=\"app.js\">|<script>window.DEFAULT_SERVER_URL='${DEFAULT_SERVER_URL}';</script>\n  &|" build/assets/index.html
fi
cp ../icon-192.png res/drawable/icon.png

APK=../Financas.apk
MANIFEST=AndroidManifest.xml
RES=res
RENAME=()
if [ "${1:-}" = demo ]; then
  APK=../FinancasDemo.apk
  RENAME=(--rename-manifest-package br.pessoal.financas.demo)
  cp ../demo.js build/assets/
  sed -i 's|<script type="module" src="app.js">|<script type="module" src="demo.js"></script>\n  &|' build/assets/index.html
  MANIFEST=build/AndroidManifest.xml
  sed 's/android:label="Finanças"/android:label="Finanças Demo"/' AndroidManifest.xml > "$MANIFEST"
  # Ícone laranja, para não confundir com o app de verdade.
  RES=build/res
  cp -r res "$RES"
  python3 -c "from PIL import Image
im = Image.open('$RES/drawable/icon.png').convert('RGB')
bg = im.getpixel((0, 0))
im.putdata([(217, 119, 6) if p == bg else p for p in im.getdata()])
im.save('$RES/drawable/icon.png')"
fi

# A chave assina o app. Atualizações só instalam por cima se a chave for a mesma:
# não apague chave.keystore nem senha.txt.
if [ ! -f chave.keystore ]; then
  (umask 077; head -c 24 /dev/urandom | base64 > senha.txt)
  keytool -genkeypair -keystore chave.keystore -storepass:file senha.txt -keypass:file senha.txt \
    -alias financas -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Financas"
fi

javac --release 8 -Xlint:-options -encoding utf-8 -classpath "$JAR" -d build/classes src/br/pessoal/financas/*.java
dalvik-exchange --dex --min-sdk-version=26 --output=build/classes.dex build/classes

VERSION=$(($(date +%s) / 60))
aapt package -f -M "$MANIFEST" "${RENAME[@]}" -S "$RES" -A build/assets -I "$JAR" \
  --version-code "$VERSION" --version-name "1.$VERSION" -F build/unsigned.apk
(cd build && aapt add unsigned.apk classes.dex >/dev/null)
zipalign -f 4 build/unsigned.apk build/aligned.apk
apksigner sign --ks chave.keystore --ks-pass file:senha.txt --out "$APK" build/aligned.apk
rm -f "$APK.idsig"
apksigner verify "$APK"
echo "Pronto: $(realpath "$APK")"
