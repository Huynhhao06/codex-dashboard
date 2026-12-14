// Builds the freestanding native Win32 x64 GUI Stub Launcher ("Quản lí token Codex.exe")
// on macOS using /usr/bin/clang (x86_64-pc-windows-msvc COFF) + pure-JS PE32+ linker + resedit.
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { calculateCheckSumForPE } from 'pe-library';
import { Data, NtExecutable, NtExecutableResource, Resource } from 'resedit';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const APP_ROOT = dirname(SCRIPT_DIR);

const IMPORT_DLL_MAP = {
  // KERNEL32.dll
  GetProcessHeap: 'KERNEL32.dll',
  HeapAlloc: 'KERNEL32.dll',
  HeapFree: 'KERNEL32.dll',
  GetModuleHandleW: 'KERNEL32.dll',
  GetModuleFileNameW: 'KERNEL32.dll',
  GetCommandLineW: 'KERNEL32.dll',
  GetEnvironmentVariableW: 'KERNEL32.dll',
  SetEnvironmentVariableW: 'KERNEL32.dll',
  GetFileAttributesW: 'KERNEL32.dll',
  CreateDirectoryW: 'KERNEL32.dll',
  DeleteFileW: 'KERNEL32.dll',
  RemoveDirectoryW: 'KERNEL32.dll',
  MoveFileExW: 'KERNEL32.dll',
  FindFirstFileW: 'KERNEL32.dll',
  FindNextFileW: 'KERNEL32.dll',
  FindClose: 'KERNEL32.dll',
  CreateFileW: 'KERNEL32.dll',
  GetFileSizeEx: 'KERNEL32.dll',
  SetFilePointerEx: 'KERNEL32.dll',
  ReadFile: 'KERNEL32.dll',
  WriteFile: 'KERNEL32.dll',
  CloseHandle: 'KERNEL32.dll',
  CreateMutexW: 'KERNEL32.dll',
  WaitForSingleObject: 'KERNEL32.dll',
  ReleaseMutex: 'KERNEL32.dll',
  GetTickCount: 'KERNEL32.dll',
  Sleep: 'KERNEL32.dll',
  MultiByteToWideChar: 'KERNEL32.dll',
  CreateProcessW: 'KERNEL32.dll',
  ExitProcess: 'KERNEL32.dll',
  // USER32.dll
  MessageBoxW: 'USER32.dll',
  RegisterClassExW: 'USER32.dll',
  DefWindowProcW: 'USER32.dll',
  CreateWindowExW: 'USER32.dll',
  DestroyWindow: 'USER32.dll',
  ShowWindow: 'USER32.dll',
  UpdateWindow: 'USER32.dll',
  InvalidateRect: 'USER32.dll',
  SetLayeredWindowAttributes: 'USER32.dll',
  SetWindowLongPtrW: 'USER32.dll',
  GetWindowLongPtrW: 'USER32.dll',
  BeginPaint: 'USER32.dll',
  EndPaint: 'USER32.dll',
  GetDC: 'USER32.dll',
  ReleaseDC: 'USER32.dll',
  FillRect: 'USER32.dll',
  DrawTextW: 'USER32.dll',
  LoadImageW: 'USER32.dll',
  LoadCursorW: 'USER32.dll',
  DrawIconEx: 'USER32.dll',
  PeekMessageW: 'USER32.dll',
  TranslateMessage: 'USER32.dll',
  DispatchMessageW: 'USER32.dll',
  GetSystemMetrics: 'USER32.dll',
  // GDI32.dll
  GetDeviceCaps: 'GDI32.dll',
  CreateCompatibleDC: 'GDI32.dll',
  CreateCompatibleBitmap: 'GDI32.dll',
  SelectObject: 'GDI32.dll',
  BitBlt: 'GDI32.dll',
  DeleteDC: 'GDI32.dll',
  DeleteObject: 'GDI32.dll',
  CreateSolidBrush: 'GDI32.dll',
  CreatePen: 'GDI32.dll',
  GetStockObject: 'GDI32.dll',
  RoundRect: 'GDI32.dll',
  Rectangle: 'GDI32.dll',
  MoveToEx: 'GDI32.dll',
  LineTo: 'GDI32.dll',
  CreateFontW: 'GDI32.dll',
  SetBkMode: 'GDI32.dll',
  SetTextColor: 'GDI32.dll',
  // SHELL32.dll
  SHGetFolderPathW: 'SHELL32.dll',
  // OLE32.dll
  CoInitializeEx: 'OLE32.dll',
  CoUninitialize: 'OLE32.dll',
  CoCreateInstance: 'OLE32.dll',
};

const alignUp = (v, a) => (v + a - 1) & ~(a - 1);

function readCoffSymbolName(buf, strTabOffset, entryOffset) {
  const zeros = buf.readUInt32LE(entryOffset);
  if (zeros === 0) {
    const strOff = strTabOffset + buf.readUInt32LE(entryOffset + 4);
    let end = strOff;
    while (end < buf.length && buf[end] !== 0) end++;
    return buf.subarray(strOff, end).toString('utf8');
  }
  let end = entryOffset;
  while (end < entryOffset + 8 && buf[end] !== 0) end++;
  return buf.subarray(entryOffset, end).toString('utf8');
}

function linkCoffToPe64(coffBuf, entrySymbol = 'LauncherEntry') {
  const machine = coffBuf.readUInt16LE(0);
  if (machine !== 0x8664) throw new Error(`Expected x64 COFF (0x8664), got 0x${machine.toString(16)}`);
  const numSections = coffBuf.readUInt16LE(2);
  const symTabPtr = coffBuf.readUInt32LE(8);
  const numSymbols = coffBuf.readUInt32LE(12);
  const optHeaderSize = coffBuf.readUInt16LE(16);
  const secTableOff = 20 + optHeaderSize;
  const strTabOff = symTabPtr + numSymbols * 18;

  const coffSections = [];
  for (let i = 0; i < numSections; i++) {
    const off = secTableOff + i * 40;
    let nameEnd = off;
    while (nameEnd < off + 8 && coffBuf[nameEnd] !== 0) nameEnd++;
    let name = coffBuf.subarray(off, nameEnd).toString('utf8');
    if (name.startsWith('/')) {
      const sOff = strTabOff + Number(name.slice(1));
      let e = sOff;
      while (e < coffBuf.length && coffBuf[e] !== 0) e++;
      name = coffBuf.subarray(sOff, e).toString('utf8');
    }
    const virtualSize = coffBuf.readUInt32LE(off + 8);
    const rawSize = coffBuf.readUInt32LE(off + 16);
    const rawPtr = coffBuf.readUInt32LE(off + 20);
    const relocPtr = coffBuf.readUInt32LE(off + 24);
    const numRelocs = coffBuf.readUInt16LE(off + 32);
    const characteristics = coffBuf.readUInt32LE(off + 36);
    const data = rawPtr > 0 && rawSize > 0
      ? Buffer.from(coffBuf.subarray(rawPtr, rawPtr + rawSize))
      : Buffer.alloc(Math.max(rawSize, virtualSize));
    const relocs = [];
    for (let r = 0; r < numRelocs; r++) {
      const rOff = relocPtr + r * 10;
      relocs.push({
        va: coffBuf.readUInt32LE(rOff),
        symIndex: coffBuf.readUInt32LE(rOff + 4),
        type: coffBuf.readUInt16LE(rOff + 8),
      });
    }
    coffSections.push({ index: i + 1, name, data, relocs, characteristics });
  }

  const symbols = new Map();
  for (let i = 0; i < numSymbols; i++) {
    const off = symTabPtr + i * 18;
    const name = readCoffSymbolName(coffBuf, strTabOff, off);
    const value = coffBuf.readUInt32LE(off + 8);
    const sectionNumber = coffBuf.readInt16LE(off + 12);
    const storageClass = coffBuf.readUInt8(off + 16);
    const numAux = coffBuf.readUInt8(off + 17);
    symbols.set(i, { index: i, name, value, sectionNumber, storageClass });
    i += numAux;
  }

  // Filter keepable sections (.text, .rdata*, .data*, .bss)
  const IMAGE_SCN_LNK_REMOVE = 0x00000800;
  const IMAGE_SCN_MEM_DISCARDABLE = 0x02000000;
  const kept = coffSections.filter((s) =>
    s.data.length > 0 &&
    !(s.characteristics & IMAGE_SCN_LNK_REMOVE) &&
    !(s.characteristics & IMAGE_SCN_MEM_DISCARDABLE) &&
    !s.name.startsWith('.llvm') &&
    !s.name.startsWith('.debug')
  );

  // Merge into .text (executable) and .rdata (read-only/data)
  const execChunks = [];
  const dataChunks = [];
  const secRvaMap = new Map(); // coff section index -> { bucket: 'text'|'rdata', offset }

  let textLen = 0;
  let rdataLen = 0;
  const IMAGE_SCN_CNT_CODE = 0x00000020;
  const IMAGE_SCN_MEM_EXECUTE = 0x20000000;

  for (const s of kept) {
    if (s.characteristics & (IMAGE_SCN_CNT_CODE | IMAGE_SCN_MEM_EXECUTE)) {
      textLen = alignUp(textLen, 16);
      secRvaMap.set(s.index, { bucket: 'text', offset: textLen });
      execChunks.push({ sec: s, offset: textLen });
      textLen += s.data.length;
    } else {
      rdataLen = alignUp(rdataLen, 16);
      secRvaMap.set(s.index, { bucket: 'rdata', offset: rdataLen });
      dataChunks.push({ sec: s, offset: rdataLen });
      rdataLen += s.data.length;
    }
  }
  if (textLen === 0) throw new Error('No executable .text section produced');
  if (rdataLen === 0) rdataLen = 16;

  // Discover imported __imp_* functions referenced by relocations
  const neededImports = new Map(); // dll -> Set(funcName)
  for (const s of kept) {
    for (const rel of s.relocs) {
      const sym = symbols.get(rel.symIndex);
      if (!sym) throw new Error(`Missing COFF symbol index ${rel.symIndex}`);
      if (sym.sectionNumber === 0) {
        if (!sym.name.startsWith('__imp_')) {
          throw new Error(`Unexpected unresolved non-dllimport symbol: ${sym.name}`);
        }
        const fn = sym.name.slice(6);
        const dll = IMPORT_DLL_MAP[fn];
        if (!dll) throw new Error(`Unmapped Win32 import: ${fn}`);
        if (!neededImports.has(dll)) neededImports.set(dll, new Set());
        neededImports.get(dll).add(fn);
      }
    }
  }

  const SECTION_ALIGN = 0x1000;
  const FILE_ALIGN = 0x200;
  const IMAGE_BASE = 0x140000000n;

  const textRva = 0x1000;
  const textRawSize = alignUp(textLen, FILE_ALIGN);
  const rdataRva = textRva + alignUp(textLen, SECTION_ALIGN);
  const rdataRawSize = alignUp(rdataLen, FILE_ALIGN);
  const idataRva = rdataRva + alignUp(rdataLen, SECTION_ALIGN);

  // Layout .idata:
  // [IAT (8 bytes per func + 8 null per DLL)] -> placed first so IAT directory points cleanly
  // [Import Descriptors ((N+1) * 20 bytes)]
  // [ILT (8 bytes per func + 8 null per DLL)]
  // [Hint/Name entries + DLL name strings]
  const dllList = [...neededImports.entries()].map(([dll, fns]) => ({
    dll,
    funcs: [...fns].sort(),
  }));

  let iatSize = 0;
  for (const d of dllList) iatSize += (d.funcs.length + 1) * 8;
  const iatOffset = 0;
  const descOffset = alignUp(iatOffset + iatSize, 8);
  const descSize = (dllList.length + 1) * 20;
  const iltOffset = alignUp(descOffset + descSize, 8);
  const iltSize = iatSize;
  let stringsOffset = alignUp(iltOffset + iltSize, 4);

  const idataTemp = Buffer.alloc(16384, 0);
  const impSymbolRva = new Map(); // '__imp_Func' -> RVA of IAT slot

  let curIat = iatOffset;
  let curIlt = iltOffset;
  let curDesc = descOffset;
  let curStr = stringsOffset;

  for (const d of dllList) {
    const firstThunkRva = idataRva + curIat;
    const origFirstThunkRva = idataRva + curIlt;

    for (const fn of d.funcs) {
      const hintNameRva = idataRva + curStr;
      idataTemp.writeUInt16LE(0, curStr); // Hint = 0
      curStr += 2;
      curStr += idataTemp.write(fn, curStr, 'ascii');
      idataTemp[curStr++] = 0;
      if (curStr & 1) idataTemp[curStr++] = 0; // even align

      idataTemp.writeBigUInt64LE(BigInt(hintNameRva), curIlt);
      idataTemp.writeBigUInt64LE(BigInt(hintNameRva), curIat);
      impSymbolRva.set(`__imp_${fn}`, idataRva + curIat);

      curIlt += 8;
      curIat += 8;
    }
    // Null terminators for ILT and IAT
    curIlt += 8;
    curIat += 8;

    const dllNameRva = idataRva + curStr;
    curStr += idataTemp.write(d.dll, curStr, 'ascii');
    idataTemp[curStr++] = 0;
    if (curStr & 1) idataTemp[curStr++] = 0;

    // IMAGE_IMPORT_DESCRIPTOR (20 bytes)
    idataTemp.writeUInt32LE(origFirstThunkRva, curDesc + 0);
    idataTemp.writeUInt32LE(0, curDesc + 4); // TimeDateStamp
    idataTemp.writeUInt32LE(0, curDesc + 8); // ForwarderChain
    idataTemp.writeUInt32LE(dllNameRva, curDesc + 12);
    idataTemp.writeUInt32LE(firstThunkRva, curDesc + 16);
    curDesc += 20;
  }
  const idataLen = curStr;
  const idataRawSize = alignUp(idataLen, FILE_ALIGN);

  const textBuf = Buffer.alloc(textRawSize, 0);
  const rdataBuf = Buffer.alloc(rdataRawSize, 0);
  const idataBuf = Buffer.alloc(idataRawSize, 0);
  idataTemp.copy(idataBuf, 0, 0, idataLen);

  for (const c of execChunks) c.sec.data.copy(textBuf, c.offset);
  for (const c of dataChunks) c.sec.data.copy(rdataBuf, c.offset);

  const resolveSymbolRva = (sym) => {
    if (sym.sectionNumber === 0) {
      const rva = impSymbolRva.get(sym.name);
      if (rva === undefined) throw new Error(`Unresolved import RVA for ${sym.name}`);
      return rva;
    }
    const mapped = secRvaMap.get(sym.sectionNumber);
    if (!mapped) throw new Error(`Symbol ${sym.name} points to discarded section ${sym.sectionNumber}`);
    const base = mapped.bucket === 'text' ? textRva : rdataRva;
    return base + mapped.offset + sym.value;
  };

  // Apply COFF x64 relocations & record DIR64 slots for PE .reloc (High-Entropy ASLR)
  const dir64Relocs = [];
  for (const s of kept) {
    const host = secRvaMap.get(s.index);
    const hostBuf = host.bucket === 'text' ? textBuf : rdataBuf;
    const hostBaseRva = (host.bucket === 'text' ? textRva : rdataRva) + host.offset;
    for (const rel of s.relocs) {
      const sym = symbols.get(rel.symIndex);
      const targetRva = resolveSymbolRva(sym);
      const patchOff = host.offset + rel.va;
      const patchRva = hostBaseRva + rel.va;
      if (rel.type === 4) {
        // IMAGE_REL_AMD64_REL32
        const addend = hostBuf.readInt32LE(patchOff);
        const disp = targetRva - (patchRva + 4) + addend;
        hostBuf.writeInt32LE(disp, patchOff);
      } else if (rel.type >= 5 && rel.type <= 9) {
        // IMAGE_REL_AMD64_REL32_1 .. _5
        const extra = rel.type - 4;
        const addend = hostBuf.readInt32LE(patchOff);
        const disp = targetRva - (patchRva + 4 + extra) + addend;
        hostBuf.writeInt32LE(disp, patchOff);
      } else if (rel.type === 1) {
        // IMAGE_REL_AMD64_ADDR64
        const addend = hostBuf.readBigInt64LE(patchOff);
        hostBuf.writeBigUInt64LE(IMAGE_BASE + BigInt(targetRva) + BigInt(addend), patchOff);
        dir64Relocs.push(patchRva);
      } else {
        throw new Error(`Unsupported x64 COFF relocation type ${rel.type} on ${sym.name}`);
      }
    }
  }

  dir64Relocs.sort((a, b) => a - b);
  const relocPages = new Map();
  for (const rva of dir64Relocs) {
    const page = rva & ~0xfff;
    if (!relocPages.has(page)) relocPages.set(page, []);
    relocPages.get(page).push((10 << 12) | (rva & 0xfff)); // IMAGE_REL_BASED_DIR64 = 10
  }
  if (relocPages.size === 0) {
    // Emit a valid 12-byte no-op relocation block so Windows ASLR loader & AV scanners see a genuine .reloc directory
    relocPages.set(textRva, [0, 0]);
  }
  const relocBlocks = [];
  for (const [pageRva, entries] of relocPages.entries()) {
    if (entries.length % 2 === 1) entries.push(0); // 32-bit align block size
    const blockSize = 8 + entries.length * 2;
    const blk = Buffer.alloc(blockSize, 0);
    blk.writeUInt32LE(pageRva, 0);
    blk.writeUInt32LE(blockSize, 4);
    for (let i = 0; i < entries.length; i++) blk.writeUInt16LE(entries[i], 8 + i * 2);
    relocBlocks.push(blk);
  }
  const relocPayload = Buffer.concat(relocBlocks);
  const relocLen = relocPayload.length;
  const relocRva = idataRva + alignUp(idataLen, SECTION_ALIGN);
  const relocRawSize = alignUp(relocLen, FILE_ALIGN);
  const relocBuf = Buffer.alloc(relocRawSize, 0);
  relocPayload.copy(relocBuf, 0);

  // Locate entry point symbol
  let entryRva = null;
  for (const sym of symbols.values()) {
    if (sym.name === entrySymbol && sym.sectionNumber > 0) {
      entryRva = resolveSymbolRva(sym);
      break;
    }
  }
  if (entryRva === null) throw new Error(`Entry symbol ${entrySymbol} not found`);

  // Build PE32+ Headers (DOS 64B + PE 4B + FileHdr 20B + OptHdr64 240B + >=5 SectionHeaders 40B each -> 0x400 so .rsrc never overflows into .text)
  const headersSize = alignUp(0x40 + 4 + 20 + 240 + 8 * 40, FILE_ALIGN);
  const headerBuf = Buffer.alloc(headersSize, 0);
  // DOS Header
  headerBuf.write('MZ', 0, 'ascii');
  headerBuf.writeUInt32LE(0x40, 0x3c); // e_lfanew = 0x40

  let p = 0x40;
  headerBuf.write('PE\0\0', p, 'ascii'); p += 4;
  // IMAGE_FILE_HEADER (20 bytes)
  headerBuf.writeUInt16LE(0x8664, p + 0);      // Machine = AMD64
  headerBuf.writeUInt16LE(4, p + 2);           // NumberOfSections = 4 (.text, .rdata, .idata, .reloc)
  headerBuf.writeUInt32LE(1765500000, p + 4);  // Non-zero deterministic TimeDateStamp (avoids AV packer=0 heuristic)
  headerBuf.writeUInt32LE(0, p + 8);
  headerBuf.writeUInt32LE(0, p + 12);
  headerBuf.writeUInt16LE(240, p + 16);        // SizeOfOptionalHeader (PE32+)
  headerBuf.writeUInt16LE(0x0022, p + 18);     // EXECUTABLE_IMAGE | LARGE_ADDRESS_AWARE (ASLR enabled)
  p += 20;

  const sizeOfImage = relocRva + alignUp(relocLen, SECTION_ALIGN);
  // IMAGE_OPTIONAL_HEADER64 (240 bytes)
  headerBuf.writeUInt16LE(0x020b, p + 0); // Magic = PE32+
  headerBuf.writeUInt8(14, p + 2);
  headerBuf.writeUInt8(0, p + 3);
  headerBuf.writeUInt32LE(textRawSize, p + 4); // SizeOfCode
  headerBuf.writeUInt32LE(rdataRawSize + idataRawSize + relocRawSize, p + 8); // SizeOfInitializedData
  headerBuf.writeUInt32LE(0, p + 12);
  headerBuf.writeUInt32LE(entryRva, p + 16); // AddressOfEntryPoint
  headerBuf.writeUInt32LE(textRva, p + 20);  // BaseOfCode
  headerBuf.writeBigUInt64LE(IMAGE_BASE, p + 24);
  headerBuf.writeUInt32LE(SECTION_ALIGN, p + 32);
  headerBuf.writeUInt32LE(FILE_ALIGN, p + 36);
  headerBuf.writeUInt16LE(6, p + 40); // MajorOperatingSystemVersion (Win 7+/10/11)
  headerBuf.writeUInt16LE(0, p + 42);
  headerBuf.writeUInt16LE(0, p + 44);
  headerBuf.writeUInt16LE(0, p + 46);
  headerBuf.writeUInt16LE(6, p + 48); // MajorSubsystemVersion
  headerBuf.writeUInt16LE(0, p + 50);
  headerBuf.writeUInt32LE(0, p + 52);
  headerBuf.writeUInt32LE(sizeOfImage, p + 56);
  headerBuf.writeUInt32LE(headersSize, p + 60);
  headerBuf.writeUInt32LE(0, p + 64); // CheckSum (computed later)
  headerBuf.writeUInt16LE(2, p + 68); // Subsystem = IMAGE_SUBSYSTEM_WINDOWS_GUI (zero console window!)
  headerBuf.writeUInt16LE(0x8160, p + 70); // HIGH_ENTROPY_VA | DYNAMIC_BASE | NX_COMPAT | TERMINAL_SERVER_AWARE
  headerBuf.writeBigUInt64LE(0x100000n, p + 72); // SizeOfStackReserve = 1 MB
  headerBuf.writeBigUInt64LE(0x10000n, p + 80);  // SizeOfStackCommit = 64 KB
  headerBuf.writeBigUInt64LE(0x100000n, p + 88); // SizeOfHeapReserve = 1 MB
  headerBuf.writeBigUInt64LE(0x10000n, p + 96);  // SizeOfHeapCommit = 64 KB
  headerBuf.writeUInt32LE(0, p + 104);
  headerBuf.writeUInt32LE(16, p + 108); // NumberOfRvaAndSizes = 16

  // Data Directory [1]: Import Table
  headerBuf.writeUInt32LE(idataRva + descOffset, p + 112 + 1 * 8);
  headerBuf.writeUInt32LE(descSize, p + 112 + 1 * 8 + 4);
  // Data Directory [5]: Base Relocation Table (.reloc)
  headerBuf.writeUInt32LE(relocRva, p + 112 + 5 * 8);
  headerBuf.writeUInt32LE(relocLen, p + 112 + 5 * 8 + 4);
  // Data Directory [12]: IAT
  headerBuf.writeUInt32LE(idataRva + iatOffset, p + 112 + 12 * 8);
  headerBuf.writeUInt32LE(iatSize, p + 112 + 12 * 8 + 4);
  p += 240;

  const textFilePtr = headersSize;
  const rdataFilePtr = textFilePtr + textRawSize;
  const idataFilePtr = rdataFilePtr + rdataRawSize;
  const relocFilePtr = idataFilePtr + idataRawSize;

  const writeSec = (name, vsize, rva, rsize, fptr, chars) => {
    headerBuf.write(name, p, 'ascii');
    headerBuf.writeUInt32LE(vsize, p + 8);
    headerBuf.writeUInt32LE(rva, p + 12);
    headerBuf.writeUInt32LE(rsize, p + 16);
    headerBuf.writeUInt32LE(fptr, p + 20);
    headerBuf.writeUInt32LE(chars, p + 36);
    p += 40;
  };

  writeSec('.text', textLen, textRva, textRawSize, textFilePtr, 0x60000020);
  writeSec('.rdata', rdataLen, rdataRva, rdataRawSize, rdataFilePtr, 0x40000040);
  writeSec('.idata', idataLen, idataRva, idataRawSize, idataFilePtr, 0xC0000040);
  writeSec('.reloc', relocLen, relocRva, relocRawSize, relocFilePtr, 0x42000040);

  return {
    pe: Buffer.concat([headerBuf, textBuf, rdataBuf, idataBuf, relocBuf]),
    sections: { '.text': textBuf, '.rdata': rdataBuf, '.idata': idataBuf, '.reloc': relocBuf },
  };
}

function verifyGeneratedPe64(buf, expectedSections) {
  if (buf.length < 0x400 || buf.subarray(0, 2).toString('ascii') !== 'MZ') {
    throw new Error('Invalid PE32+ DOS header');
  }
  const peOff = buf.readUInt32LE(0x3c);
  if (buf.subarray(peOff, peOff + 4).toString('ascii') !== 'PE\0\0') {
    throw new Error('Invalid PE32+ signature');
  }
  const numSec = buf.readUInt16LE(peOff + 6);
  const optSize = buf.readUInt16LE(peOff + 20);
  const optOff = peOff + 24;
  const entryRva = buf.readUInt32LE(optOff + 16);
  const sizeOfHeaders = buf.readUInt32LE(optOff + 60);
  const secTableOff = optOff + optSize;
  const secTableEnd = secTableOff + numSec * 40;
  if (secTableEnd > sizeOfHeaders) {
    throw new Error(`PE section headers (${secTableEnd}B) overflow SizeOfHeaders (${sizeOfHeaders}B)`);
  }
  const parsed = [];
  for (let i = 0; i < numSec; i++) {
    const off = secTableOff + i * 40;
    const name = buf.subarray(off, off + 8).toString('ascii').replace(/\0+$/, '');
    const vsize = buf.readUInt32LE(off + 8);
    const rva = buf.readUInt32LE(off + 12);
    const rsize = buf.readUInt32LE(off + 16);
    const fptr = buf.readUInt32LE(off + 20);
    if (rsize > 0 && fptr < sizeOfHeaders) {
      throw new Error(`Section ${name} raw pointer 0x${fptr.toString(16)} overlaps PE headers (0x${sizeOfHeaders.toString(16)})`);
    }
    if (fptr + rsize > buf.length) {
      throw new Error(`Section ${name} exceeds PE file bounds`);
    }
    for (const prev of parsed) {
      if (rsize > 0 && prev.rsize > 0 && fptr < prev.fptr + prev.rsize && prev.fptr < fptr + rsize) {
        throw new Error(`Sections ${prev.name} and ${name} overlap in file offsets`);
      }
      const vEnd = rva + alignUp(Math.max(vsize, 1), 0x1000);
      const pEnd = prev.rva + alignUp(Math.max(prev.vsize, 1), 0x1000);
      if (rva < pEnd && prev.rva < vEnd) {
        throw new Error(`Sections ${prev.name} and ${name} overlap in virtual RVA space`);
      }
    }
    if (expectedSections[name]) {
      const exp = expectedSections[name];
      const actual = buf.subarray(fptr, fptr + exp.length);
      if (!actual.equals(exp)) {
        throw new Error(`Section ${name} payload corrupted during PE resource generation`);
      }
    }
    parsed.push({ name, vsize, rva, rsize, fptr });
  }
  const textSec = parsed.find((s) => s.name === '.text');
  if (!textSec || entryRva < textSec.rva || entryRva >= textSec.rva + textSec.vsize) {
    throw new Error('EntryPoint RVA outside .text section');
  }
  const entryOff = textSec.fptr + (entryRva - textSec.rva);
  if (buf[entryOff] === 0 && buf[entryOff + 1] === 0) {
    throw new Error('EntryPoint machine code starts with 0x00 0x00');
  }
}

function buildWin32ManifestXml(version) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <assemblyIdentity type="win32" name="site.huynhhao.codex.dashboard.launcher" version="${version}.0" processorArchitecture="amd64"/>
  <compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1">
    <application>
      <supportedOS Id="{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}"/>
      <supportedOS Id="{1f676c76-80e1-4239-95bb-83d0f6d0da78}"/>
    </application>
  </compatibility>
  <trustInfo xmlns="urn:schemas-microsoft-com:asm.v3">
    <security>
      <requestedPrivileges>
        <requestedExecutionLevel level="asInvoker" uiAccess="false"/>
      </requestedPrivileges>
    </security>
  </trustInfo>
  <application xmlns="urn:schemas-microsoft-com:asm.v3">
    <windowsSettings>
      <dpiAware xmlns="http://schemas.microsoft.com/SMI/2005/WindowsSettings">true/pm</dpiAware>
      <dpiAwareness xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">PerMonitorV2, PerMonitor</dpiAwareness>
      <longPathAware xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">true</longPathAware>
      <activeCodePage xmlns="http://schemas.microsoft.com/SMI/2019/WindowsSettings">UTF-8</activeCodePage>
    </windowsSettings>
  </application>
</assembly>`;
}

export async function buildWindowsStubLauncher({
  outFile,
  version,
  productName = 'Quản lí token Codex',
  iconPath = join(APP_ROOT, 'assets', 'app-icon.ico'),
  sourcePath = join(APP_ROOT, 'native', 'win-launcher.c'),
}) {
  const tmp = await mkdtemp(join(tmpdir(), 'codex-win-stub-'));
  try {
    const objPath = join(tmp, 'win-launcher.obj');
    execFileSync('/usr/bin/clang', [
      '--target=x86_64-pc-windows-msvc',
      '-Os',
      '-fno-builtin',
      '-fno-stack-protector',
      '-mno-stack-arg-probe',
      '-fno-asynchronous-unwind-tables',
      '-Wall',
      '-Wextra',
      '-Werror',
      '-c',
      sourcePath,
      '-o',
      objPath,
    ], { stdio: 'pipe' });

    const coff = await readFile(objPath);
    const linked = linkCoffToPe64(coff, 'LauncherEntry');

    const exe = NtExecutable.from(linked.pe);
    const res = NtExecutableResource.from(exe);

    const icoBytes = await readFile(iconPath);
    const iconFile = Data.IconFile.from(icoBytes);
    Resource.IconGroupEntry.replaceIconsForResource(
      res.entries,
      1,
      1033,
      iconFile.icons.map((ic) => ic.data)
    );

    const [maj, min, pat] = version.split('.').map((n) => Number(n) || 0);
    const vi = Resource.VersionInfo.createEmpty();
    vi.fixedInfo.fileVersionMS = (maj << 16) | (min & 0xffff);
    vi.fixedInfo.fileVersionLS = (pat << 16) | 0;
    vi.fixedInfo.productVersionMS = vi.fixedInfo.fileVersionMS;
    vi.fixedInfo.productVersionLS = vi.fixedInfo.fileVersionLS;
    vi.setStringValues(
      { lang: 1033, codepage: 1200 },
      {
        CompanyName: 'Huynh Hào',
        FileDescription: productName,
        FileVersion: `${maj}.${min}.${pat}.0`,
        InternalName: productName,
        LegalCopyright: 'Copyright (C) 2026 Huynh Hào',
        OriginalFilename: `${productName}.exe`,
        ProductName: productName,
        ProductVersion: `${maj}.${min}.${pat}`,
      }
    );
    vi.outputToResourceEntries(res.entries);

    // RT_MANIFEST = 24, ID = 1, Lang = 1033
    const manifestBytes = Buffer.from(buildWin32ManifestXml(`${maj}.${min}.${pat}`), 'utf8');
    res.entries.push({
      type: 24,
      id: 1,
      lang: 1033,
      bin: manifestBytes.buffer.slice(manifestBytes.byteOffset, manifestBytes.byteOffset + manifestBytes.byteLength),
    });

    res.outputResource(exe);
    const generatedAb = exe.generate();
    calculateCheckSumForPE(generatedAb, true);
    const finalBytes = Buffer.from(generatedAb);
    verifyGeneratedPe64(finalBytes, linked.sections);

    await writeFile(outFile, finalBytes, { mode: 0o755 });
    return { outFile, bytes: finalBytes.length };
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const pkg = JSON.parse(await readFile(join(APP_ROOT, 'package.json'), 'utf8'));
  const target = process.argv[2] || join(tmpdir(), `${pkg.productName}-stub.exe`);
  const res = await buildWindowsStubLauncher({ outFile: target, version: pkg.version, productName: pkg.productName });
  console.log('Built Win32 Stub Launcher:', res);
}
