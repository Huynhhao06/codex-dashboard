'use strict';
// Pure Node.js streaming ZIP reader & extractor using node:zlib + original-fs.
// Use the native file system so Electron treats app.asar as a regular file.
const zlib = require('node:zlib');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');
const { Transform } = require('node:stream');
let rawFsSync = require('node:fs');
try {
  const orig = require('original-fs');
  if (orig?.createReadStream && orig?.promises?.open) rawFsSync = orig;
} catch {}
const rawFs = rawFsSync.promises;

const EOCD_SIG = 0x06054b50;
const ZIP64_LOC_SIG = 0x07064b50;
const ZIP64_EOCD_SIG = 0x06064b50;
const CEN_SIG = 0x02014b50;
const LOC_SIG = 0x04034b50;
const MAX_TOTAL_UNCOMPRESSED_BYTES = 1536 * 1024 * 1024;
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const RESERVED = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i;

function decodeName(bytes) {
  const name = utf8.decode(bytes).normalize('NFC');
  const parts = name.replace(/\/$/, '').split('/');
  if (parts.some(part => !part || /[<>:"\\|?*\x00-\x1f]|[. ]$/.test(part) || RESERVED.test(part))) {
    throw Error('Đường dẫn trong gói cập nhật Windows không hợp lệ.');
  }
  return name;
}

async function readExactly(file, buffer, position) {
  let offset = 0;
  while (offset < buffer.length) {
    const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, position + offset);
    if (bytesRead === 0) throw Error('Không đọc đủ dữ liệu mục lục hoặc tiêu đề ZIP.');
    offset += bytesRead;
  }
}

async function readZipEntries(zipPath) {
  const fh = await rawFs.open(zipPath, 'r');
  try {
    const st = await fh.stat();
    if (!st.isFile() || st.size < 22) throw Error('Tệp nén cập nhật không hợp lệ.');
    const tailLen = Math.min(st.size, 65557);
    const tail = Buffer.alloc(tailLen);
    await readExactly(fh, tail, st.size - tailLen);

    let eocdPos = -1;
    for (let i = tailLen - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === EOCD_SIG) {
        const commentLen = tail.readUInt16LE(i + 20);
        if (i + 22 + commentLen === tailLen) {
          eocdPos = i;
          break;
        }
      }
    }
    if (eocdPos < 0) throw Error('Không tìm thấy mục lục gói cập nhật (EOCD).');

    let totalEntries = tail.readUInt16LE(eocdPos + 10);
    let cdSize = tail.readUInt32LE(eocdPos + 12);
    let cdOffset = tail.readUInt32LE(eocdPos + 16);

    if ((totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) && eocdPos >= 20) {
      if (tail.readUInt32LE(eocdPos - 20) === ZIP64_LOC_SIG) {
        const z64Off = Number(tail.readBigUInt64LE(eocdPos - 12));
        const z64 = Buffer.alloc(56);
        await readExactly(fh, z64, z64Off);
        if (z64.readUInt32LE(0) !== ZIP64_EOCD_SIG) throw Error('Mục lục Zip64 không hợp lệ.');
        totalEntries = Number(z64.readBigUInt64LE(32));
        cdSize = Number(z64.readBigUInt64LE(40));
        cdOffset = Number(z64.readBigUInt64LE(48));
      }
    }

    if (totalEntries < 1 || totalEntries > 50000 || cdSize < 0 || cdSize > 32 * 1024 * 1024 || cdOffset + cdSize > st.size) {
      throw Error('Kích thước mục lục gói cập nhật vượt giới hạn an toàn.');
    }

    const cdBuf = Buffer.alloc(cdSize);
    await readExactly(fh, cdBuf, cdOffset);

    const entries = [];
    const names = new Set();
    let totalUncompressed = 0;
    let pos = 0;
    while (pos < cdSize && entries.length < totalEntries) {
      if (pos + 46 > cdSize || cdBuf.readUInt32LE(pos) !== CEN_SIG) {
        throw Error('Cấu trúc mục lục ZIP bị hỏng.');
      }
      const flags = cdBuf.readUInt16LE(pos + 8);
      if (flags & 0x0001) throw Error('Gói cập nhật không được mã hóa mật khẩu.');
      const method = cdBuf.readUInt16LE(pos + 10);
      if (method !== 0 && method !== 8) throw Error('Phương thức nén không được hỗ trợ: ' + method);
      const crc32 = cdBuf.readUInt32LE(pos + 16);
      let compressedSize = cdBuf.readUInt32LE(pos + 20);
      let uncompressedSize = cdBuf.readUInt32LE(pos + 24);
      const nameLen = cdBuf.readUInt16LE(pos + 28);
      const extraLen = cdBuf.readUInt16LE(pos + 30);
      const commentLen = cdBuf.readUInt16LE(pos + 32);
      const extAttr = cdBuf.readUInt32LE(pos + 38);
      let localHeaderOffset = cdBuf.readUInt32LE(pos + 42);

      const nameStart = pos + 46;
      const extraStart = nameStart + nameLen;
      const nextPos = extraStart + extraLen + commentLen;
      if (nextPos > cdSize) throw Error('Mục lục ZIP bị cắt cụt.');

      const name = decodeName(cdBuf.subarray(nameStart, extraStart));
      const key = name.replace(/\/$/, '').toLowerCase();
      if (names.has(key)) throw Error('Tên tệp trùng trong gói cập nhật Windows.');
      names.add(key);
      if (uncompressedSize === 0xffffffff || compressedSize === 0xffffffff || localHeaderOffset === 0xffffffff) {
        let ep = extraStart;
        while (ep + 4 <= extraStart + extraLen) {
          const tag = cdBuf.readUInt16LE(ep);
          const sz = cdBuf.readUInt16LE(ep + 2);
          if (ep + 4 + sz > extraStart + extraLen) throw Error('Mục lục Zip64 bị cắt cụt.');
          let fp = ep + 4;
          if (tag === 0x0001) {
            if (uncompressedSize === 0xffffffff && fp + 8 <= ep + 4 + sz) {
              uncompressedSize = Number(cdBuf.readBigUInt64LE(fp));
              fp += 8;
            }
            if (compressedSize === 0xffffffff && fp + 8 <= ep + 4 + sz) {
              compressedSize = Number(cdBuf.readBigUInt64LE(fp));
              fp += 8;
            }
            if (localHeaderOffset === 0xffffffff && fp + 8 <= ep + 4 + sz) {
              localHeaderOffset = Number(cdBuf.readBigUInt64LE(fp));
            }
            break;
          }
          ep += 4 + sz;
        }
      }

      const unixType = (extAttr >>> 16) & 0o170000;
      if (unixType === 0o120000) throw Error('Gói cập nhật không được chứa liên kết tượng trưng (symlink).');
      if (!Number.isSafeInteger(localHeaderOffset) || !Number.isSafeInteger(compressedSize) ||
          localHeaderOffset + 30 + compressedSize > cdOffset) {
        throw Error('Vị trí dữ liệu trong gói cập nhật không hợp lệ.');
      }
      const isDirectory = name.endsWith('/') || unixType === 0o040000 || (extAttr & 0x10) !== 0 && uncompressedSize === 0 && name.endsWith('/');

      if (!Number.isSafeInteger(uncompressedSize) || uncompressedSize < 0 ||
          totalUncompressed + uncompressedSize > MAX_TOTAL_UNCOMPRESSED_BYTES) {
        throw Error('Tổng dung lượng giải nén vượt ngưỡng an toàn.');
      }
      totalUncompressed += uncompressedSize;

      entries.push({
        name,
        method,
        crc32,
        compressedSize,
        uncompressedSize,
        localHeaderOffset,
        cdOffset,
        isDirectory: name.endsWith('/') || isDirectory,
      });
      pos = nextPos;
    }

    if (entries.length !== totalEntries) throw Error('Số lượng tệp trong mục lục ZIP không khớp.');
    return entries;
  } finally {
    await fh.close();
  }
}

async function extractZipArchive(zipPath, targetDir, { validateNames, signal } = {}) {
  signal?.throwIfAborted();
  const entries = await readZipEntries(zipPath);
  const names = entries.map((e) => e.name);
  const rootName = validateNames ? validateNames(names) : null;

  await rawFs.mkdir(targetDir, { recursive: true, mode: 0o700 });
  const realBase = await rawFs.realpath(targetDir);
  const fh = await rawFs.open(zipPath, 'r');
  try {
    const locBuf = Buffer.alloc(30);
    for (const entry of entries) {
      signal?.throwIfAborted();
      if (entry.name.startsWith('__MACOSX/')) continue;
      const parts = entry.name.split('/').filter(Boolean);
      if (!parts.length) continue;
      const destPath = path.join(realBase, ...parts);
      const rel = path.relative(realBase, destPath);
      if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
        throw Error('Đường dẫn giải nén vượt ngoài thư mục đích.');
      }

      if (entry.isDirectory) {
        await rawFs.mkdir(destPath, { recursive: true, mode: 0o700 });
        continue;
      }

      await rawFs.mkdir(path.dirname(destPath), { recursive: true, mode: 0o700 });
      await readExactly(fh, locBuf, entry.localHeaderOffset);
      if (locBuf.readUInt32LE(0) !== LOC_SIG) throw Error('Tiêu đề tệp cục bộ ZIP không hợp lệ.');
      const locNameLen = locBuf.readUInt16LE(26);
      const locExtraLen = locBuf.readUInt16LE(28);
      const dataStart = entry.localHeaderOffset + 30 + locNameLen + locExtraLen;
      if ((locBuf.readUInt16LE(6) & 1) || locBuf.readUInt16LE(8) !== entry.method ||
          dataStart + entry.compressedSize > entry.cdOffset) {
        throw Error('Thông tin tệp cục bộ ZIP không hợp lệ.');
      }
      const localName = Buffer.alloc(locNameLen);
      await readExactly(fh, localName, entry.localHeaderOffset + 30);
      if (decodeName(localName) !== entry.name) throw Error('Tên tệp ZIP không khớp mục lục.');

      if (entry.uncompressedSize === 0 && entry.compressedSize === 0) {
        if (entry.crc32 !== 0) throw Error('Mã kiểm tra CRC-32 sai cho tệp rỗng: ' + entry.name);
        await rawFs.writeFile(destPath, Buffer.alloc(0), { flag: 'wx', mode: 0o700 });
        continue;
      }

      let crc = 0;
      let written = 0;
      const verifier = new Transform({
        transform(chunk, _enc, cb) {
          written += chunk.length;
          if (written > entry.uncompressedSize) return cb(Error('Tệp giải nén vượt kích thước khai báo: ' + entry.name));
          crc = zlib.crc32(chunk, crc);
          cb(null, chunk);
        },
      });

      const readStream = rawFsSync.createReadStream(zipPath, {
        start: dataStart,
        end: dataStart + entry.compressedSize - 1,
      });
      const writeStream = rawFsSync.createWriteStream(destPath, { flags: 'wx', mode: 0o700 });

      if (entry.method === 8) {
        await pipeline(readStream, zlib.createInflateRaw(), verifier, writeStream, {signal});
      } else {
        await pipeline(readStream, verifier, writeStream, {signal});
      }

      if (written !== entry.uncompressedSize || (crc >>> 0) !== (entry.crc32 >>> 0)) {
        throw Error('Mã kiểm tra CRC-32 không khớp cho tệp: ' + entry.name);
      }
    }
  } finally {
    await fh.close();
  }
  return { rootName, count: entries.length };
}

module.exports = { readZipEntries, extractZipArchive };
