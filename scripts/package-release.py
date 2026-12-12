#!/usr/bin/env python3
"""Packages macOS (ditto) and Windows (NFC UTF-8 EFS bit-11 zipfile without AppleDouble junk) release archives."""
import hashlib
import json
import os
import re
import struct
import subprocess
import time
import unicodedata
import zipfile
import zlib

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


def find_makensis() -> str | None:
    for cand in ('/opt/homebrew/bin/makensis', '/usr/local/bin/makensis'):
        if os.path.isfile(cand) and os.access(cand, os.X_OK):
            return cand
    return None


def normalize_tree_nfc(root_dir: str) -> str:
    """Forces two-step rename on macOS APFS so directory entries are stored as strict UTF-8 NFC (required by Windows NTFS)."""
    for entry in list(os.listdir(root_dir)):
        full = os.path.join(root_dir, entry)
        nfc_entry = unicodedata.normalize('NFC', entry)
        if entry != nfc_entry:
            tmp = os.path.join(root_dir, f'.nfc-{os.getpid()}-{time.time_ns()}')
            os.rename(full, tmp)
            full = os.path.join(root_dir, nfc_entry)
            os.rename(tmp, full)
        if os.path.isdir(full) and not os.path.islink(full):
            normalize_tree_nfc(full)
    parent = os.path.dirname(root_dir)
    base = os.path.basename(root_dir)
    nfc_base = unicodedata.normalize('NFC', base)
    if base != nfc_base:
        tmp_root = os.path.join(parent, f'.nfc-root-{os.getpid()}-{time.time_ns()}')
        os.rename(root_dir, tmp_root)
        nfc_root = os.path.join(parent, nfc_base)
        os.rename(tmp_root, nfc_root)
        return nfc_root
    return root_dir


def verify_nsis_archive_nfc(out_exe: str, version: str, product_name: str) -> None:
    seven_zip = next((p for p in ('/opt/homebrew/bin/7zz', '/opt/homebrew/bin/7z', '/usr/local/bin/7zz', '/usr/local/bin/7z') if os.path.isfile(p)), None)
    if not seven_zip:
        raise RuntimeError('7zz is required to verify NFC filenames inside Windows NSIS installer')
    listing = subprocess.check_output([seven_zip, 'l', out_exe], text=True)
    bad_lines = [ascii(ln) for ln in listing.splitlines() if not unicodedata.is_normalized('NFC', ln)]
    assert not bad_lines, f'NFD filename leaked into Windows NSIS installer (breaks NTFS lookup): {bad_lines}'
    nfc_exe = unicodedata.normalize('NFC', f'{product_name}.exe')
    for required in (nfc_exe, f'app-{version}/{nfc_exe}', f'app-{version}/resources/app.asar', 'current.json'):
        assert required in listing, f'Missing NFC entry {required!r} inside NSIS installer'


def build_windows_nsis_installer(win_dir: str, version: str, product_name: str, out_exe: str) -> None:
    """Compiles a standard Unicode Win32 NSIS installer (.exe) recognized natively by Windows Defender & AV engines."""
    win_dir = normalize_tree_nfc(win_dir)
    makensis = find_makensis()
    if not makensis:
        raise RuntimeError('makensis (NSIS v3) is required to build the standard Windows installer')
    nsi_script = os.path.join(APP_DIR, 'scripts', 'windows-installer.nsi')
    icon_file = os.path.join(APP_DIR, 'assets', 'app-icon.ico')
    if os.path.exists(out_exe):
        os.remove(out_exe)
    subprocess.check_call([
        makensis,
        '-WX',
        '-V2',
        f'-DAPP_VERSION={version}',
        f'-DPAYLOAD_DIR={win_dir}',
        f'-DOUT_FILE={out_exe}',
        f'-DICON_FILE={icon_file}',
        nsi_script,
    ])
    subprocess.check_call(['node', os.path.join(APP_DIR, 'scripts', 'authenticode-sign.mjs'), out_exe], cwd=APP_DIR)
    verify_nsis_archive_nfc(out_exe, version, product_name)
    total_written = os.path.getsize(out_exe)
    with open(out_exe, 'rb') as f:
        hdr = f.read(2)
    assert hdr == b'MZ' and total_written > 10 * 1024 * 1024, 'Invalid NSIS Windows Setup EXE'
    print(f'Built Standard NSIS Windows Installer EXE: {out_exe} ({total_written} bytes)')


def main() -> None:
    pkg = json.load(open(os.path.join(APP_DIR, 'package.json'), 'r', encoding='utf-8'))
    version = pkg['version']

    entries = os.listdir(DIST_DIR)
    mac_dir = next(os.path.join(DIST_DIR, e) for e in entries if e.endswith('-darwin-arm64'))
    win_dir = normalize_tree_nfc(next(os.path.join(DIST_DIR, e) for e in entries if e.endswith('-win32-x64')))
    mac_app = next(os.path.join(mac_dir, e) for e in os.listdir(mac_dir) if e.endswith('.app'))

    win_app_dir = os.path.join(win_dir, f'app-{version}')
    assert os.path.isdir(win_app_dir), f'Missing Windows side-by-side folder: {win_app_dir}'
    nfc_prod = unicodedata.normalize('NFC', pkg['productName'])
    assert f'{nfc_prod}.exe' in os.listdir(win_dir), f'Root Windows stub is not NFC in {os.listdir(win_dir)}'
    assert f'{nfc_prod}.exe' in os.listdir(win_app_dir), f'Nested Windows Electron binary is not NFC in {os.listdir(win_app_dir)}'
    win_stub_exe = os.path.join(win_dir, f'{nfc_prod}.exe')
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
    win_exe = os.path.join(DIST_DIR, 'Codex-Dashboard-windows-x64.exe')
    if os.path.exists(mac_zip):
        os.remove(mac_zip)

    subprocess.check_call(['/usr/bin/ditto', '-c', '-k', '--sequesterRsrc', '--keepParent', mac_app, mac_zip])
    build_windows_utf8_zip(win_dir, win_zip)
    build_windows_nsis_installer(win_dir, version, nfc_prod, win_exe)

    subprocess.check_call(['node', os.path.join(APP_DIR, 'scripts', 'sign-update.cjs')], cwd=APP_DIR)

    rel_path = os.path.join(DIST_DIR, 'release.json')
    rel_json = json.load(open(rel_path, 'r', encoding='utf-8'))
    assert rel_json.get('version') == version and isinstance(rel_json.get('signature'), str) and len(rel_json['signature']) >= 80
    assert len(rel_json.get('files', [])) == 3
    print('PACKAGED & SIGNED:', json.dumps(rel_json, indent=2))


if __name__ == '__main__':
    main()
