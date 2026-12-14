#!/usr/bin/env python3
"""Generates a spec-compliant 9-frame Windows multi-DPI app-icon.ico (16, 20, 24, 32, 40, 48, 64, 128 DIB + 256 PNG)
with optical stroke reinforcement at small sizes so thin line-art stays crisp in 16x16/20x20/24x24 Win32 titlebars."""
import io
import os
import struct
from PIL import Image, ImageEnhance, ImageFilter

APP_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_PNG = os.path.join(APP_DIR, 'assets', 'app-icon.png')
OUT_ICO = os.path.join(APP_DIR, 'assets', 'app-icon.ico')
SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256]


def build_optical_frame(src: Image.Image, rgb512: Image.Image, a512: Image.Image, size: int) -> Image.Image:
    if size >= 128:
        return src.resize((size, size), Image.Resampling.LANCZOS)
    if size <= 16:
        work = rgb512.filter(ImageFilter.MinFilter(7))
        out = work.resize((size, size), Image.Resampling.BOX)
        out = ImageEnhance.Contrast(out).enhance(1.30)
    elif size <= 20:
        work = rgb512.filter(ImageFilter.MinFilter(7))
        out = work.resize((size, size), Image.Resampling.BOX)
        out = ImageEnhance.Contrast(out).enhance(1.22)
    elif size <= 24:
        work = rgb512.filter(ImageFilter.MinFilter(5))
        out = work.resize((size, size), Image.Resampling.BOX)
        out = ImageEnhance.Contrast(out).enhance(1.18)
    elif size <= 32:
        work = rgb512.filter(ImageFilter.MinFilter(5))
        out = work.resize((size, size), Image.Resampling.LANCZOS)
        out = ImageEnhance.Contrast(out).enhance(1.14)
    elif size <= 48:
        work = rgb512.filter(ImageFilter.MinFilter(3))
        out = work.resize((size, size), Image.Resampling.LANCZOS)
        out = ImageEnhance.Contrast(out).enhance(1.08)
    else:
        out = rgb512.resize((size, size), Image.Resampling.LANCZOS)
    rgba = out.convert('RGBA')
    rgba.putalpha(a512.resize((size, size), Image.Resampling.LANCZOS))
    return rgba


def encode_win32_bgra_dib(im: Image.Image) -> bytes:
    """Encodes an RGBA image into a bottom-up 32-bpp BGRA BITMAPINFOHEADER DIB + 32-bit aligned 1-bpp AND mask."""
    w, h = im.size
    px = im.load()
    xor_rows = bytearray()
    mask_stride = ((w + 31) // 32) * 4
    and_rows = bytearray()
    for y in range(h - 1, -1, -1):
        mask_row = bytearray(mask_stride)
        for x in range(w):
            r, g, b, a = px[x, y]
            xor_rows.extend((b, g, r, a))
            if a == 0:
                mask_row[x >> 3] |= 0x80 >> (x & 7)
        and_rows.extend(mask_row)
    bih = struct.pack(
        '<IiiHHIIiiII',
        40,                      # biSize
        w,                       # biWidth
        h * 2,                   # biHeight (XOR + AND combined height per ICO spec)
        1,                       # biPlanes
        32,                      # biBitCount
        0,                       # biCompression = BI_RGB
        len(xor_rows) + len(and_rows),
        0,
        0,
        0,
        0,
    )
    return bih + bytes(xor_rows) + bytes(and_rows)


def main() -> None:
    src = Image.open(SRC_PNG).convert('RGBA')
    base512 = src.resize((512, 512), Image.Resampling.LANCZOS)
    r, g, b, a512 = base512.split()
    rgb512 = Image.merge('RGB', (r, g, b)).filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.MinFilter(3))

    payloads = []
    for sz in SIZES:
        frame = build_optical_frame(src, rgb512, a512, sz)
        if sz == 256:
            buf = io.BytesIO()
            frame.save(buf, format='PNG', optimize=True)
            payloads.append((sz, buf.getvalue()))
        else:
            payloads.append((sz, encode_win32_bgra_dib(frame)))

    header = struct.pack('<HHH', 0, 1, len(payloads))
    dir_entries = bytearray()
    offset = 6 + 16 * len(payloads)
    blobs = bytearray()
    for sz, data in payloads:
        w_byte = 0 if sz >= 256 else sz
        h_byte = 0 if sz >= 256 else sz
        dir_entries.extend(struct.pack('<BBBBHHII', w_byte, h_byte, 0, 0, 1, 32, len(data), offset))
        blobs.extend(data)
        offset += len(data)

    with open(OUT_ICO, 'wb') as f:
        f.write(header)
        f.write(dir_entries)
        f.write(blobs)
    print(f'Generated {OUT_ICO}: {len(payloads)} frames ({SIZES}), {offset} bytes')


if __name__ == '__main__':
    main()
