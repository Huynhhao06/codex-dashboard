#!/bin/bash
set -euo pipefail
[ "$#" = 4 ] || exit 2
parent="$1"; user_home="$2"; target_app="$3"; app_data="$4"
[[ "$parent" =~ ^[0-9]+$ && "$target_app" = /*.app && "$app_data" = "$user_home/Library/Application Support/Codex Dashboard" ]] || exit 2
for ((i=0;i<120;i++)); do if ! kill -0 "$parent" 2>/dev/null; then break; fi; sleep 1; done
if kill -0 "$parent" 2>/dev/null; then exit 3; fi
[ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$target_app/Contents/Info.plist")" = site.huynhhao.codex.dashboard ]
for item in "$target_app" "$app_data" "$user_home/.bug-codex" "$user_home/.codex-official-connector"; do [[ ! -L "$item" ]] || exit 4; done
# Delete only this app's Safe Storage item. Never touch the user's Keychain or Codex credentials.
set +e
/usr/bin/security delete-generic-password -s 'Codex Dashboard Safe Storage' -a 'Codex Dashboard' >/dev/null 2>&1
status=$?
set -e
[[ "$status" = 0 || "$status" = 44 ]] || exit "$status"
/bin/rm -rf -- "$app_data" "$user_home/.bug-codex" "$user_home/.codex-official-connector" "$target_app"
/bin/rm -rf -- "$(dirname "$0")"
