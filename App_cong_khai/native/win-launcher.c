/*
 * Native Win32 x64 GUI Stub Launcher for "Quản lí token Codex" (Side-by-Side Architecture)
 * - Zero CRT dependency (freestanding against KERNEL32.dll + USER32.dll)
 * - 100% UTF-16LE Unicode path & argument handling (Vietnamese paths supported)
 * - Discovers highest verified side-by-side `app-<major>.<minor>.<patch>` directory,
 *   forwards all CLI flags (e.g. `--uninstall`), sets CODEX_LAUNCHER_PATH & CODEX_INSTALL_ROOT,
 *   spawns child Electron binary detached from launcher handles, and exits immediately (<5ms).
 */

typedef unsigned short wchar_t;
typedef unsigned char BYTE;
typedef unsigned short WORD;
typedef unsigned int DWORD;
typedef unsigned long long ULONGLONG;
typedef int BOOL;
typedef void *HANDLE;
typedef const wchar_t *LPCWSTR;
typedef wchar_t *LPWSTR;

#define INVALID_HANDLE_VALUE ((HANDLE)(long long)-1)
#define INVALID_FILE_ATTRIBUTES ((DWORD)0xFFFFFFFF)
#define FILE_ATTRIBUTE_DIRECTORY 0x00000010
#define FILE_ATTRIBUTE_REPARSE_POINT 0x00000400
#define HEAP_ZERO_MEMORY 0x00000008
#define MAX_WIDE_PATH 32768
#define MB_OK 0x00000000
#define MB_ICONERROR 0x00000010

typedef struct _FILETIME {
  DWORD dwLowDateTime;
  DWORD dwHighDateTime;
} FILETIME;

typedef struct _WIN32_FIND_DATAW {
  DWORD dwFileAttributes;
  FILETIME ftCreationTime;
  FILETIME ftLastAccessTime;
  FILETIME ftLastWriteTime;
  DWORD nFileSizeHigh;
  DWORD nFileSizeLow;
  DWORD dwReserved0;
  DWORD dwReserved1;
  wchar_t cFileName[260];
  wchar_t cAlternateFileName[14];
} WIN32_FIND_DATAW;

typedef struct _STARTUPINFOW {
  DWORD cb;
  LPWSTR lpReserved;
  LPWSTR lpDesktop;
  LPWSTR lpTitle;
  DWORD dwX;
  DWORD dwY;
  DWORD dwXSize;
  DWORD dwYSize;
  DWORD dwXCountChars;
  DWORD dwYCountChars;
  DWORD dwFillAttribute;
  DWORD dwFlags;
  WORD wShowWindow;
  WORD cbReserved2;
  BYTE *lpReserved2;
  HANDLE hStdInput;
  HANDLE hStdOutput;
  HANDLE hStdError;
} STARTUPINFOW;

typedef struct _PROCESS_INFORMATION {
  HANDLE hProcess;
  HANDLE hThread;
  DWORD dwProcessId;
  DWORD dwThreadId;
} PROCESS_INFORMATION;

__declspec(dllimport) HANDLE __stdcall GetProcessHeap(void);
__declspec(dllimport) void *__stdcall HeapAlloc(HANDLE hHeap, DWORD dwFlags, ULONGLONG dwBytes);
__declspec(dllimport) DWORD __stdcall GetModuleFileNameW(HANDLE hModule, LPWSTR lpFilename, DWORD nSize);
__declspec(dllimport) LPWSTR __stdcall GetCommandLineW(void);
__declspec(dllimport) DWORD __stdcall GetFileAttributesW(LPCWSTR lpFileName);
__declspec(dllimport) HANDLE __stdcall FindFirstFileW(LPCWSTR lpFileName, WIN32_FIND_DATAW *lpFindFileData);
__declspec(dllimport) BOOL __stdcall FindNextFileW(HANDLE hFindFile, WIN32_FIND_DATAW *lpFindFileData);
__declspec(dllimport) BOOL __stdcall FindClose(HANDLE hFindFile);
__declspec(dllimport) BOOL __stdcall SetEnvironmentVariableW(LPCWSTR lpName, LPCWSTR lpValue);
__declspec(dllimport) BOOL __stdcall CreateProcessW(
  LPCWSTR lpApplicationName,
  LPWSTR lpCommandLine,
  void *lpProcessAttributes,
  void *lpThreadAttributes,
  BOOL bInheritHandles,
  DWORD dwCreationFlags,
  void *lpEnvironment,
  LPCWSTR lpCurrentDirectory,
  STARTUPINFOW *lpStartupInfo,
  PROCESS_INFORMATION *lpProcessInformation
);
__declspec(dllimport) BOOL __stdcall CloseHandle(HANDLE hObject);
__declspec(dllimport) __attribute__((noreturn)) void __stdcall ExitProcess(DWORD uExitCode);
__declspec(dllimport) int __stdcall MessageBoxW(HANDLE hWnd, LPCWSTR lpText, LPCWSTR lpCaption, DWORD uType);

static DWORD wlen(LPCWSTR s) {
  DWORD n = 0;
  while (s[n]) n++;
  return n;
}

static void wcopy(LPWSTR dst, LPCWSTR src) {
  while ((*dst++ = *src++) != 0) {}
}

static void wappend(LPWSTR dst, LPCWSTR src) {
  wcopy(dst + wlen(dst), src);
}

static BOOL is_regular_file(LPCWSTR path) {
  DWORD attr = GetFileAttributesW(path);
  if (attr == INVALID_FILE_ATTRIBUTES) return 0;
  if (attr & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT)) return 0;
  return 1;
}

static BOOL is_safe_dir(LPCWSTR path) {
  DWORD attr = GetFileAttributesW(path);
  if (attr == INVALID_FILE_ATTRIBUTES) return 0;
  if (!(attr & FILE_ATTRIBUTE_DIRECTORY)) return 0;
  if (attr & FILE_ATTRIBUTE_REPARSE_POINT) return 0;
  return 1;
}

/* Parses strict `app-<major>.<minor>.<patch>` directory name. */
static BOOL parse_app_semver(LPCWSTR name, DWORD *maj, DWORD *min, DWORD *pat) {
  if (name[0] != L'a' || name[1] != L'p' || name[2] != L'p' || name[3] != L'-') return 0;
  LPCWSTR p = name + 4;
  DWORD parts[3] = {0, 0, 0};
  for (int i = 0; i < 3; i++) {
    if (*p < L'0' || *p > L'9') return 0;
    if (*p == L'0' && (p[1] >= L'0' && p[1] <= L'9')) return 0;
    DWORD val = 0, digits = 0;
    while (*p >= L'0' && *p <= L'9') {
      if (++digits > 8) return 0;
      val = val * 10 + (DWORD)(*p - L'0');
      p++;
    }
    parts[i] = val;
    if (i < 2) {
      if (*p != L'.') return 0;
      p++;
    }
  }
  if (*p != 0) return 0;
  *maj = parts[0];
  *min = parts[1];
  *pat = parts[2];
  return 1;
}

static int cmp_semver(DWORD a0, DWORD a1, DWORD a2, DWORD b0, DWORD b1, DWORD b2) {
  if (a0 != b0) return a0 > b0 ? 1 : -1;
  if (a1 != b1) return a1 > b1 ? 1 : -1;
  if (a2 != b2) return a2 > b2 ? 1 : -1;
  return 0;
}

/* Skips argv[0] in raw Win32 command line and returns pointer to trailing whitespace + args. */
static LPCWSTR extract_args_tail(LPCWSTR cmd) {
  if (!cmd) return L"";
  LPCWSTR p = cmd;
  while (*p == L' ' || *p == L'\t') p++;
  if (*p == L'"') {
    p++;
    while (*p && *p != L'"') p++;
    if (*p == L'"') p++;
  } else {
    while (*p && *p != L' ' && *p != L'\t') p++;
  }
  return p;
}

static BOOL resolve_version_exe(
  LPCWSTR installRoot,
  LPCWSTR folderName,
  LPCWSTR selfExeName,
  LPWSTR outDir,
  LPWSTR outExe,
  LPWSTR scratch
) {
  static const wchar_t DEFAULT_EXE[] = {
    L'Q', L'u', 0x1EA3, L'n', L' ', L'l', 0x00ED, L' ',
    L't', L'o', L'k', L'e', L'n', L' ', L'C', L'o', L'd', L'e', L'x', L'.', L'e', L'x', L'e', 0
  };
  wcopy(outDir, installRoot);
  wappend(outDir, L"\\");
  wappend(outDir, folderName);
  if (!is_safe_dir(outDir)) return 0;

  wcopy(scratch, outDir);
  wappend(scratch, L"\\resources\\app.asar");
  if (!is_regular_file(scratch)) return 0;

  wcopy(outExe, outDir);
  wappend(outExe, L"\\");
  wappend(outExe, selfExeName);
  if (is_regular_file(outExe)) return 1;

  wcopy(outExe, outDir);
  wappend(outExe, L"\\");
  wappend(outExe, DEFAULT_EXE);
  if (is_regular_file(outExe)) return 1;

  return 0;
}

void __stdcall LauncherEntry(void) {
  static const wchar_t APP_TITLE[] = {
    L'Q', L'u', 0x1EA3, L'n', L' ', L'l', 0x00ED, L' ',
    L't', L'o', L'k', L'e', L'n', L' ', L'C', L'o', L'd', L'e', L'x', 0
  };
  static const wchar_t ERR_MISSING[] = {
    L'K', L'h', 0x00F4, L'n', L'g', L' ', L't', 0x00EC, L'm', L' ', L't', L'h', 0x1EA5, L'y', L' ',
    L't', L'h', 0x01B0, L' ', L'm', 0x1EE5, L'c', L' ', L'p', L'h', L'i', 0x00EA, L'n', L' ',
    L'b', 0x1EA3, L'n', L' ', L'(', L'a', L'p', L'p', L'-', L'*', L')', L'.', L' ',
    L'V', L'u', L'i', L' ', L'l', 0x00F2, L'n', L'g', L' ', L'g', L'i', 0x1EA3, L'i', L' ',
    L'n', 0x00E9, L'n', L' ', L'l', 0x1EA1, L'i', L' ', L'b', 0x1ED9, L' ', L'c', 0x00E0, L'i', L'.', 0
  };

  HANDLE heap = GetProcessHeap();
  /* Allocate workspace block on process heap (8 buffers x 32768 wchar_t + structures) */
  LPWSTR mem = (LPWSTR)HeapAlloc(heap, HEAP_ZERO_MEMORY, (ULONGLONG)MAX_WIDE_PATH * 8 * sizeof(wchar_t));
  WIN32_FIND_DATAW *fdata = (WIN32_FIND_DATAW *)HeapAlloc(heap, HEAP_ZERO_MEMORY, sizeof(WIN32_FIND_DATAW));
  STARTUPINFOW *si = (STARTUPINFOW *)HeapAlloc(heap, HEAP_ZERO_MEMORY, sizeof(STARTUPINFOW));
  PROCESS_INFORMATION *pi = (PROCESS_INFORMATION *)HeapAlloc(heap, HEAP_ZERO_MEMORY, sizeof(PROCESS_INFORMATION));
  if (!mem || !fdata || !si || !pi) ExitProcess(2);

  LPWSTR selfPath    = mem;
  LPWSTR installRoot = mem + MAX_WIDE_PATH;
  LPWSTR pattern     = mem + MAX_WIDE_PATH * 2;
  LPWSTR bestDir     = mem + MAX_WIDE_PATH * 3;
  LPWSTR bestExe     = mem + MAX_WIDE_PATH * 4;
  LPWSTR candDir     = mem + MAX_WIDE_PATH * 5;
  LPWSTR candExe     = mem + MAX_WIDE_PATH * 6;
  LPWSTR cmdBuf      = mem + MAX_WIDE_PATH * 7;

  DWORD len = GetModuleFileNameW(0, selfPath, MAX_WIDE_PATH - 1);
  if (len == 0 || len >= MAX_WIDE_PATH - 1) ExitProcess(2);

  int lastSep = -1;
  for (DWORD i = 0; i < len; i++) {
    if (selfPath[i] == L'\\' || selfPath[i] == L'/') lastSep = (int)i;
  }
  if (lastSep <= 0) ExitProcess(2);

  for (int i = 0; i < lastSep; i++) installRoot[i] = selfPath[i];
  installRoot[lastSep] = 0;
  LPCWSTR selfExeName = selfPath + lastSep + 1;

  wcopy(pattern, installRoot);
  wappend(pattern, L"\\app-*");

  BOOL found = 0;
  DWORD bestMaj = 0, bestMin = 0, bestPat = 0;

  HANDLE hFind = FindFirstFileW(pattern, fdata);
  if (hFind != INVALID_HANDLE_VALUE) {
    do {
      if (!(fdata->dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY)) continue;
      if (fdata->dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) continue;
      DWORD maj = 0, min = 0, pat = 0;
      if (!parse_app_semver(fdata->cFileName, &maj, &min, &pat)) continue;
      if (found && cmp_semver(maj, min, pat, bestMaj, bestMin, bestPat) <= 0) continue;
      if (resolve_version_exe(installRoot, fdata->cFileName, selfExeName, candDir, candExe, cmdBuf)) {
        found = 1;
        bestMaj = maj;
        bestMin = min;
        bestPat = pat;
        wcopy(bestDir, candDir);
        wcopy(bestExe, candExe);
      }
    } while (FindNextFileW(hFind, fdata));
    FindClose(hFind);
  }

  if (!found) {
    MessageBoxW(0, ERR_MISSING, APP_TITLE, MB_OK | MB_ICONERROR);
    ExitProcess(1);
  }

  SetEnvironmentVariableW(L"CODEX_LAUNCHER_PATH", selfPath);
  SetEnvironmentVariableW(L"CODEX_INSTALL_ROOT", installRoot);

  LPCWSTR tail = extract_args_tail(GetCommandLineW());
  cmdBuf[0] = L'"';
  cmdBuf[1] = 0;
  wappend(cmdBuf, bestExe);
  wappend(cmdBuf, L"\"");
  if (tail && *tail) {
    if (*tail != L' ' && *tail != L'\t') wappend(cmdBuf, L" ");
    wappend(cmdBuf, tail);
  }

  si->cb = sizeof(STARTUPINFOW);
  BOOL ok = CreateProcessW(
    bestExe,
    cmdBuf,
    0,
    0,
    0,
    0,
    0,
    bestDir,
    si,
    pi
  );
  if (!ok) {
    MessageBoxW(0, ERR_MISSING, APP_TITLE, MB_OK | MB_ICONERROR);
    ExitProcess(1);
  }

  CloseHandle(pi->hThread);
  CloseHandle(pi->hProcess);
  ExitProcess(0);
}
