#!/bin/bash
set -euo pipefail
[ "$#" -eq 8 ] || exit 2
parent="$1"; staged="$2"; destination="$3"; backup="$4"; result="$5"; version="$6"; restart="$7"; bundle_id="$8"
[[ "$parent" =~ ^[0-9]+$ && "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && "$restart" =~ ^[01]$ ]] || exit 2
[[ "$destination" = /*.app && "$staged" = /*.app && "$backup" = /*.app ]] || exit 2
[[ ! -L "$destination" && ! -L "$staged" && ! -e "$backup" ]] || exit 2
for ((i=0;i<120;i++)); do
 if ! kill -0 "$parent" 2>/dev/null; then break; fi
 sleep 1
done
if kill -0 "$parent" 2>/dev/null; then exit 3; fi
/usr/bin/codesign --verify --deep --strict "$staged"
[ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$staged/Contents/Info.plist")" = "$bundle_id" ]
[ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$staged/Contents/Info.plist")" = "$version" ]
rollback() {
 if [ -d "$backup" ] && [ ! -e "$destination" ]; then /bin/mv "$backup" "$destination"; fi
 printf '{"status":"failed","version":"%s"}\n' "$version" > "$result"
}
trap rollback ERR
/bin/mv "$destination" "$backup"
/bin/mv "$staged" "$destination"
printf '{"status":"installed","version":"%s"}\n' "$version" > "$result"
trap - ERR
if [ "$restart" = 1 ]; then /usr/bin/open -n "$destination"; fi
