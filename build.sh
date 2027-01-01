#!/bin/zsh
set -euo pipefail
cd "$(dirname "$0")"
dest="${1:-$PWD/.build/desktop}"
conf="${PUER_PUBLIC_CONFIG:-$PWD/.build/public.json}"
swift_cache="${PUER_MODULES:-$PWD/.build/modules-$(printf '%s' "$PWD" | shasum -a 256 | cut -c1-12)}"
app="$dest/普尔查.app"
resources="$app/Contents/Resources"
node_bin="${PUER_NODE:-$(command -v node)}"
[[ ! -e "$app" && ! -L "$app" ]] || {echo "请选择不包含旧应用的构建目录" >&2; exit 1;}
fixture=false
if [[ -z "${PUER_PUBLIC_CONFIG:-}" ]]; then
  fixture=true
  mkdir -p "$dest"
  conf="$(mktemp "$dest/.fixture.XXXXXX")"
  "$node_bin" Tools/Fixture.cjs > "$conf"
  echo "开发构建 · 账号接口已离线，访客检索可用"
fi
[[ -s "$conf" ]] || { echo "找不到指定的账号配置" >&2; exit 1; }
"$node_bin" -e "require('./Service/cloud.cjs').gateway(JSON.parse(require('fs').readFileSync(process.argv[1])))" "$conf"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Helpers" "$resources/PuerAccount" "$resources/PuerService" "$swift_cache"
cp -X Info.plist "$app/Contents/"
plutil -insert PuerCloudAccounts -bool true "$app/Contents/Info.plist"
if [[ "$fixture" = true ]]; then plutil -insert PuerFixture -bool true "$app/Contents/Info.plist"; fi
cp -X Tools/Artwork/Detective.png Resources/* "$resources/"
cp -X Accounts/UI/{Account.css,Account.html,font.css,OFL.txt} Accounts/Cloud/Account.js Resources/ResearchMarkup.js Tools/Artwork/Detective.png "$resources/PuerAccount/"
/usr/bin/python3 -I Tools/BuildScripts.py --strings Client > "$resources/Interface.pairs"
for area in Account Study; do
  /usr/bin/python3 -I Tools/BuildScripts.py --strings "$area" > "$resources/$area.pairs"
done
cp -X Service/{base,device,watch,receipts,cloud,online-host}.cjs Service/Node-LICENSE.txt "$resources/PuerService/"
cp -X "$conf" "$resources/PuerService/public.json"
# Both the UI and the account service must run natively on either CPU.
require_universal() {
  case "$(lipo -archs "$1")" in
    'x86_64 arm64'|'arm64 x86_64') ;;
    *) echo '需要含 Intel 与 Apple 芯片两个架构的程序' >&2; exit 1 ;;
  esac
}
require_universal "$node_bin"
cp -X "$node_bin" "$app/Contents/Helpers/puer-node"
chmod 755 "$app/Contents/Helpers/puer-node"
codesign --verify --strict "$app/Contents/Helpers/puer-node"
"$app/Contents/Helpers/puer-node" -e "if(!require('node:sqlite').DatabaseSync)process.exit(1)"
flags=(-O -whole-module-optimization)
if [[ "${PUER_DEBUG:-0}" = 1 ]]; then flags=(-Onone); fi
slices="$(mktemp -d "$dest/.puer-slices.XXXXXX")"
/usr/bin/python3 -I Tools/BuildScripts.py > "$slices/PuerScripts.swift"
for arch in arm64 x86_64; do
  swiftc -swift-version 5 "$flags[@]" -module-cache-path "$swift_cache" -parse-as-library -target "$arch-apple-macos14.0" Sources/*.swift Tests/*.swift "$slices/PuerScripts.swift" -o "$slices/$arch"
done
executable="$(plutil -extract CFBundleExecutable raw -o - "$app/Contents/Info.plist")"
[[ "$executable" == 普尔查 ]] || { echo '当前主程序名称不匹配' >&2; exit 1; }
lipo -create "$slices/arm64" "$slices/x86_64" -output "$app/Contents/MacOS/$executable"
require_universal "$app/Contents/MacOS/$executable"
require_universal "$app/Contents/Helpers/puer-node"
chmod -R u+rwX,go+rX "$app"
plutil -lint "$app/Contents/Info.plist"
codesign --force --timestamp=none --sign - --identifier app.wudengcha.mac "$app"
codesign --verify --deep --strict "$app"
