#!/usr/bin/env python3
"""Packages macOS (ditto) and Windows (NFC UTF-8 EFS bit-11 zipfile without AppleDouble junk) release archives."""
import hashlib
import json
import os
import re
import subprocess
import time
import unicodedata
import zipfile

APP_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST_DIR = os.path.join(APP_DIR, 'dist')


def _zip_date_time(st_mtime: float):
    t = time.localtime(max(st_mtime, 315532800))
    return (t.tm_year, t.tm_mon, t.tm_mday, t.tm_hour, t.tm_min, t.tm_sec)


def build_windows_utf8_zip(src_dir: str, out_zip: str) -> None:
    parent = os.path.dirname(src_dir)
    if os.path.exists(out_zip):
        os.remove(out_zip)
    with zipfile.ZipFile(out_zip, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for root, dirs, files in os.walk(src_dir):
            dirs[:] = sorted(d for d in dirs if not d.startswith('._') and d != '__MACOSX')
            files = sorted(f for f in files if not f.startswith('._') and f != '.DS_Store')
            rel_dir = unicodedata.normalize('NFC', os.path.relpath(root, parent).replace(os.sep, '/'))
            dir_info = zipfile.ZipInfo(rel_dir.rstrip('/') + '/', date_time=_zip_date_time(os.stat(root).st_mtime))
            dir_info.flag_bits |= 0x800
            dir_info.external_attr = 0o40755 << 16 | 0x10
            zf.writestr(dir_info, b'', compress_type=zipfile.ZIP_STORED)
            for fname in files:
                full_path = os.path.join(root, fname)
                st = os.stat(full_path)
                arcname = unicodedata.normalize('NFC', os.path.relpath(full_path, parent).replace(os.sep, '/'))
                info = zipfile.ZipInfo(arcname, date_time=_zip_date_time(st.st_mtime))
                info.flag_bits |= 0x800
                info.compress_type = zipfile.ZIP_DEFLATED
                info.external_attr = (st.st_mode & 0xFFFF) << 16
                with open(full_path, 'rb') as src_f, zf.open(info, 'w') as dst_f:
                    while True:
                        chunk = src_f.read(1024 * 1024)
                        if not chunk:
                            break
                        dst_f.write(chunk)

    # Verify every entry is NFC-normalized, carries UTF-8 EFS bit 11 (0x800), and zero AppleDouble files exist
    with zipfile.ZipFile(out_zip, 'r') as zf:
        for info in zf.infolist():
            assert not os.path.basename(info.filename.rstrip('/')).startswith('._'), f'AppleDouble leaked: {info.filename}'
            assert info.filename == unicodedata.normalize('NFC', info.filename), f'Non-NFC Windows filename: {info.filename!r}'
            assert bool(info.flag_bits & 0x800), f'Missing UTF-8 bit 11 on {info.filename}'


def main() -> None:
    pkg = json.load(open(os.path.join(APP_DIR, 'package.json'), 'r', encoding='utf-8'))
    version = pkg['version']

    entries = os.listdir(DIST_DIR)
    mac_dir = next(os.path.join(DIST_DIR, e) for e in entries if e.endswith('-darwin-arm64'))
    win_dir = next(os.path.join(DIST_DIR, e) for e in entries if e.endswith('-win32-x64'))
    mac_app = next(os.path.join(mac_dir, e) for e in os.listdir(mac_dir) if e.endswith('.app'))

    win_app_dir = os.path.join(win_dir, f'app-{version}')
    assert os.path.isdir(win_app_dir), f'Missing Windows side-by-side folder: {win_app_dir}'
    win_stub_exe = os.path.join(win_dir, f'{pkg["productName"]}.exe')
    assert os.path.isfile(win_stub_exe) and os.path.getsize(win_stub_exe) < 512 * 1024, f'Expected lightweight Win32 Stub Launcher at {win_stub_exe}'
    win_cur = json.load(open(os.path.join(win_dir, 'current.json'), 'r', encoding='utf-8'))
    assert win_cur.get('version') == version, f'Expected current.json version {version}, got {win_cur}'

    for asar in [
        os.path.join(mac_app, 'Contents', 'Resources', 'app.asar'),
        os.path.join(win_dir, 'resources', 'app.asar'),
        os.path.join(win_app_dir, 'resources', 'app.asar'),
    ]:
        data = open(asar, 'rb').read()
        pattern = rb'"version"\s*:\s*"' + re.escape(version.encode('utf-8')) + rb'"'
        assert re.search(pattern, data), f'Expected version {version} in {asar}'
        for bad in [b'Anhhuynhpro2k6', b'BEGIN PRIVATE KEY', b'MBBANK_PASSWORD']:
            assert bad not in data, f'Forbidden secret in {asar}'

    mac_zip = os.path.join(DIST_DIR, 'Codex-Dashboard-mac-arm64.zip')
    win_zip = os.path.join(DIST_DIR, 'Codex-Dashboard-windows-x64.zip')
    if os.path.exists(mac_zip):
        os.remove(mac_zip)

    subprocess.check_call(['/usr/bin/ditto', '-c', '-k', '--sequesterRsrc', '--keepParent', mac_app, mac_zip])
    build_windows_utf8_zip(win_dir, win_zip)

    subprocess.check_call(['node', os.path.join(APP_DIR, 'scripts', 'sign-update.cjs')], cwd=APP_DIR)

    files_meta = []
    for name in ['Codex-Dashboard-mac-arm64.zip', 'Codex-Dashboard-windows-x64.zip']:
        p = os.path.join(DIST_DIR, name)
        b = open(p, 'rb').read()
        files_meta.append({
            'name': name,
            'bytes': len(b),
            'sha256': hashlib.sha256(b).hexdigest(),
        })

    published_at = json.load(open(os.path.join(DIST_DIR, 'updates.json'), 'r', encoding='utf-8'))['releases'][0]['manifest']['publishedAt']
    rel_json = {'version': version, 'publishedAt': published_at, 'files': files_meta}
    with open(os.path.join(DIST_DIR, 'release.json'), 'w', encoding='utf-8') as f:
        json.dump(rel_json, f, indent=2)
        f.write('\n')

    print('PACKAGED & SIGNED:', json.dumps(rel_json, indent=2))


if __name__ == '__main__':
    main()
