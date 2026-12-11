#!/bin/bash
set -euo pipefail
[ "$#" = 4 ] || exit 2
parent="$1"; user_home="$2"; target_app="$3"; app_data="$4"
[[ "$parent" =~ ^[0-9]+$ && "$target_app" = /*.app && "$app_data" = "$user_home/Library/Application Support/Codex Dashboard" ]] || exit 2
for ((i=0;i<120;i++)); do if ! kill -0 "$parent" 2>/dev/null; then break; fi; sleep 1; done
if kill -0 "$parent" 2>/dev/null; then exit 3; fi
[ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$target_app/Contents/Info.plist")" = site.huynhhao.codex.dashboard ]
for item in "$target_app" "$app_data" "$user_home/.huynhhao-server" "$user_home/.bug-codex" "$user_home/.codex-official-connector"; do [[ ! -L "$item" ]] || exit 4; done
# Delete only this app's Safe Storage item. Never touch the user's Keychain or Codex credentials.
sec=/usr/bin/security
for acct in 'Codex Dashboard Key' 'Codex Dashboard'; do
 "$sec" delete-generic-password -s 'Codex Dashboard Safe Storage' -a "$acct" >/dev/null 2>&1 || true
done
/bin/rm -rf -- "$app_data" "$user_home/.huynhhao-server" "$user_home/.bug-codex" "$user_home/.codex-official-connector" "$target_app"
/bin/rm -rf -- "$(dirname "$0")"
