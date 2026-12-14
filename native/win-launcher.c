/*
 * Native Win32 x64 Single-File SFX Bootstrapper & Side-by-Side Stub Launcher
 * for "Quản lí token Codex" — with Neobrutalism Blue First-Run Installer UI.
 */

#include "inflate_sfx.h"

typedef unsigned short wchar_t;
typedef unsigned char BYTE;
typedef unsigned short WORD;
typedef unsigned int DWORD;
typedef long LONG;
typedef long long LONGLONG;
typedef unsigned long long ULONGLONG;
typedef long long LRESULT;
typedef unsigned long long WPARAM;
typedef long long LPARAM;
typedef int BOOL;
typedef long HRESULT;
typedef void *HANDLE;
typedef void *HWND;
typedef void *HINSTANCE;
typedef void *HDC;
typedef void *HBITMAP;
typedef void *HBRUSH;
typedef void *HPEN;
typedef void *HFONT;
typedef void *HICON;
typedef void *HCURSOR;
typedef void *HGDIOBJ;
typedef const wchar_t *LPCWSTR;
typedef wchar_t *LPWSTR;

#define WIN_RGB(r, g, b) ((DWORD)(((BYTE)(r)) | ((WORD)((BYTE)(g)) << 8) | (((DWORD)(BYTE)(b)) << 16)))

#define INVALID_HANDLE_VALUE ((HANDLE)(long long)-1)
#define INVALID_FILE_ATTRIBUTES ((DWORD)0xFFFFFFFF)
#define FILE_ATTRIBUTE_DIRECTORY 0x00000010
#define FILE_ATTRIBUTE_REPARSE_POINT 0x00000400
#define FILE_ATTRIBUTE_NORMAL 0x00000080
#define GENERIC_READ 0x80000000u
#define GENERIC_WRITE 0x40000000u
#define FILE_SHARE_READ 0x00000001u
#define FILE_SHARE_WRITE 0x00000002u
#define FILE_SHARE_DELETE 0x00000004u
#define CREATE_ALWAYS 2u
#define OPEN_EXISTING 3u
#define FILE_BEGIN 0u
#define MOVEFILE_REPLACE_EXISTING 0x00000001u
#define MOVEFILE_COPY_ALLOWED 0x00000002u
#define HEAP_ZERO_MEMORY 0x00000008u
#define CP_UTF8 65001u
#define MAX_WIDE_PATH 32768
#define MB_OK 0x00000000u
#define MB_ICONERROR 0x00000010u

#define CSIDL_PROGRAMS 0x0002
#define CSIDL_DESKTOPDIRECTORY 0x0010
#define CSIDL_LOCAL_APPDATA 0x001c

#define COINIT_APARTMENTTHREADED 0x2u
#define CLSCTX_INPROC_SERVER 0x1u

#define WS_POPUP 0x80000000u
#define WS_VISIBLE 0x10000000u
#define WS_EX_TOPMOST 0x00000008u
#define WS_EX_TOOLWINDOW 0x00000080u
#define WS_EX_LAYERED 0x00080000u
#define LWA_COLORKEY 0x00000001u
#define SW_SHOWNOACTIVATE 4
#define SM_CXSCREEN 0
#define SM_CYSCREEN 1
#define PM_REMOVE 0x0001u
#define WM_PAINT 0x000Fu
#define WM_ERASEBKGND 0x0014u
#define GWLP_USERDATA (-21)

#define LOGPIXELSX 88
#define TRANSPARENT_BK 1
#define PS_SOLID 0
#define NULL_PEN_OBJ 8
#define SRCCOPY_ROP 0x00CC0020u
#define CLEARTYPE_QUAL 5
#define DEFAULT_CHARSET_VAL 1
#define IMAGE_ICON_TYPE 1
#define DI_NORMAL_FLAG 0x0003u
#define IDC_ARROW_ID ((LPCWSTR)(ULONGLONG)32512)

#define DT_LEFT_F 0x00000000u
#define DT_RIGHT_F 0x00000002u
#define DT_SINGLELINE_F 0x00000020u
#define DT_NOPREFIX_F 0x00000800u

typedef union _LARGE_INTEGER {
  struct {
    DWORD LowPart;
    LONG HighPart;
  } u;
  LONGLONG QuadPart;
} LARGE_INTEGER;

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

typedef struct _RECT {
  LONG left;
  LONG top;
  LONG right;
  LONG bottom;
} RECT;

typedef struct _PAINTSTRUCT {
  HDC hdc;
  BOOL fErase;
  RECT rcPaint;
  BOOL fRestore;
  BOOL fIncUpdate;
  BYTE rgbReserved[32];
} PAINTSTRUCT;

typedef LRESULT (__stdcall *WNDPROC)(HWND, DWORD, WPARAM, LPARAM);

typedef struct _WNDCLASSEXW {
  DWORD cbSize;
  DWORD style;
  WNDPROC lpfnWndProc;
  int cbClsExtra;
  int cbWndExtra;
  HINSTANCE hInstance;
  HICON hIcon;
  HCURSOR hCursor;
  HBRUSH hbrBackground;
  LPCWSTR lpszMenuName;
  LPCWSTR lpszClassName;
  HICON hIconSm;
} WNDCLASSEXW;

typedef struct _MSG {
  HWND hwnd;
  DWORD message;
  WPARAM wParam;
  LPARAM lParam;
  DWORD time;
  LONG pt_x;
  LONG pt_y;
} MSG;

typedef struct _GUID {
  DWORD Data1;
  WORD Data2;
  WORD Data3;
  BYTE Data4[8];
} GUID;

typedef struct IShellLinkWVtbl {
  HRESULT (__stdcall *QueryInterface)(void *This, const GUID *riid, void **ppvObject);
  DWORD   (__stdcall *AddRef)(void *This);
  DWORD   (__stdcall *Release)(void *This);
  HRESULT (__stdcall *GetPath)(void *This, LPWSTR pszFile, int cch, void *pfd, DWORD fFlags);
  HRESULT (__stdcall *GetIDList)(void *This, void **ppidl);
  HRESULT (__stdcall *SetIDList)(void *This, const void *pidl);
  HRESULT (__stdcall *GetDescription)(void *This, LPWSTR pszName, int cch);
  HRESULT (__stdcall *SetDescription)(void *This, LPCWSTR pszName);
  HRESULT (__stdcall *GetWorkingDirectory)(void *This, LPWSTR pszDir, int cch);
  HRESULT (__stdcall *SetWorkingDirectory)(void *This, LPCWSTR pszDir);
  HRESULT (__stdcall *GetArguments)(void *This, LPWSTR pszArgs, int cch);
  HRESULT (__stdcall *SetArguments)(void *This, LPCWSTR pszArgs);
  HRESULT (__stdcall *GetHotkey)(void *This, WORD *pwHotkey);
  HRESULT (__stdcall *SetHotkey)(void *This, WORD wHotkey);
  HRESULT (__stdcall *GetShowCmd)(void *This, int *piShowCmd);
  HRESULT (__stdcall *SetShowCmd)(void *This, int iShowCmd);
  HRESULT (__stdcall *GetIconLocation)(void *This, LPWSTR pszIconPath, int cch, int *piIcon);
  HRESULT (__stdcall *SetIconLocation)(void *This, LPCWSTR pszIconPath, int iIcon);
  HRESULT (__stdcall *SetRelativePath)(void *This, LPCWSTR pszPathRel, DWORD dwReserved);
  HRESULT (__stdcall *Resolve)(void *This, HWND hwnd, DWORD fFlags);
  HRESULT (__stdcall *SetPath)(void *This, LPCWSTR pszFile);
} IShellLinkWVtbl;

typedef struct IShellLinkW {
  const IShellLinkWVtbl *lpVtbl;
} IShellLinkW;

typedef struct IPersistFileVtbl {
  HRESULT (__stdcall *QueryInterface)(void *This, const GUID *riid, void **ppvObject);
  DWORD   (__stdcall *AddRef)(void *This);
  DWORD   (__stdcall *Release)(void *This);
  HRESULT (__stdcall *GetClassID)(void *This, GUID *pClassID);
  HRESULT (__stdcall *IsDirty)(void *This);
  HRESULT (__stdcall *Load)(void *This, LPCWSTR pszFileName, DWORD dwMode);
  HRESULT (__stdcall *Save)(void *This, LPCWSTR pszFileName, BOOL fRemember);
  HRESULT (__stdcall *SaveCompleted)(void *This, LPCWSTR pszFileName);
  HRESULT (__stdcall *GetCurFile)(void *This, LPWSTR *ppszFileName);
} IPersistFileVtbl;

typedef struct IPersistFile {
  const IPersistFileVtbl *lpVtbl;
} IPersistFile;

/* KERNEL32.dll */
__declspec(dllimport) HANDLE __stdcall GetProcessHeap(void);
__declspec(dllimport) void *__stdcall HeapAlloc(HANDLE hHeap, DWORD dwFlags, ULONGLONG dwBytes);
__declspec(dllimport) BOOL __stdcall HeapFree(HANDLE hHeap, DWORD dwFlags, void *lpMem);
__declspec(dllimport) HINSTANCE __stdcall GetModuleHandleW(LPCWSTR lpModuleName);
__declspec(dllimport) DWORD __stdcall GetModuleFileNameW(HANDLE hModule, LPWSTR lpFilename, DWORD nSize);
__declspec(dllimport) LPWSTR __stdcall GetCommandLineW(void);
__declspec(dllimport) DWORD __stdcall GetEnvironmentVariableW(LPCWSTR lpName, LPWSTR lpBuffer, DWORD nSize);
__declspec(dllimport) BOOL __stdcall SetEnvironmentVariableW(LPCWSTR lpName, LPCWSTR lpValue);
__declspec(dllimport) DWORD __stdcall GetFileAttributesW(LPCWSTR lpFileName);
__declspec(dllimport) BOOL __stdcall CreateDirectoryW(LPCWSTR lpPathName, void *lpSecurityAttributes);
__declspec(dllimport) BOOL __stdcall DeleteFileW(LPCWSTR lpFileName);
__declspec(dllimport) BOOL __stdcall RemoveDirectoryW(LPCWSTR lpPathName);
__declspec(dllimport) BOOL __stdcall MoveFileExW(LPCWSTR lpExistingFileName, LPCWSTR lpNewFileName, DWORD dwFlags);
__declspec(dllimport) HANDLE __stdcall FindFirstFileW(LPCWSTR lpFileName, WIN32_FIND_DATAW *lpFindFileData);
__declspec(dllimport) BOOL __stdcall FindNextFileW(HANDLE hFindFile, WIN32_FIND_DATAW *lpFindFileData);
__declspec(dllimport) BOOL __stdcall FindClose(HANDLE hFindFile);
__declspec(dllimport) HANDLE __stdcall CreateFileW(LPCWSTR lpFileName, DWORD dwDesiredAccess, DWORD dwShareMode, void *lpSecurityAttributes, DWORD dwCreationDisposition, DWORD dwFlagsAndAttributes, HANDLE hTemplateFile);
__declspec(dllimport) BOOL __stdcall GetFileSizeEx(HANDLE hFile, LARGE_INTEGER *lpFileSize);
__declspec(dllimport) BOOL __stdcall SetFilePointerEx(HANDLE hFile, LARGE_INTEGER liDistanceToMove, LARGE_INTEGER *lpNewFilePointer, DWORD dwMoveMethod);
__declspec(dllimport) BOOL __stdcall ReadFile(HANDLE hFile, void *lpBuffer, DWORD nNumberOfBytesToRead, DWORD *lpNumberOfBytesRead, void *lpOverlapped);
__declspec(dllimport) BOOL __stdcall WriteFile(HANDLE hFile, const void *lpBuffer, DWORD nNumberOfBytesToWrite, DWORD *lpNumberOfBytesWritten, void *lpOverlapped);
__declspec(dllimport) BOOL __stdcall CloseHandle(HANDLE hObject);
__declspec(dllimport) HANDLE __stdcall CreateMutexW(void *lpMutexAttributes, BOOL bInitialOwner, LPCWSTR lpName);
__declspec(dllimport) DWORD __stdcall WaitForSingleObject(HANDLE hHandle, DWORD dwMilliseconds);
__declspec(dllimport) BOOL __stdcall ReleaseMutex(HANDLE hMutex);
__declspec(dllimport) DWORD __stdcall GetTickCount(void);
__declspec(dllimport) void __stdcall Sleep(DWORD dwMilliseconds);
__declspec(dllimport) int __stdcall MultiByteToWideChar(DWORD CodePage, DWORD dwFlags, const char *lpMultiByteStr, int cbMultiByte, LPWSTR lpWideCharStr, int cchWideChar);
__declspec(dllimport) BOOL __stdcall CreateProcessW(LPCWSTR lpApplicationName, LPWSTR lpCommandLine, void *lpProcessAttributes, void *lpThreadAttributes, BOOL bInheritHandles, DWORD dwCreationFlags, void *lpEnvironment, LPCWSTR lpCurrentDirectory, STARTUPINFOW *lpStartupInfo, PROCESS_INFORMATION *lpProcessInformation);
__declspec(dllimport) __attribute__((noreturn)) void __stdcall ExitProcess(DWORD uExitCode);

/* USER32.dll */
__declspec(dllimport) int __stdcall MessageBoxW(HWND hWnd, LPCWSTR lpText, LPCWSTR lpCaption, DWORD uType);
__declspec(dllimport) WORD __stdcall RegisterClassExW(const WNDCLASSEXW *lpwcx);
__declspec(dllimport) LRESULT __stdcall DefWindowProcW(HWND hWnd, DWORD Msg, WPARAM wParam, LPARAM lParam);
__declspec(dllimport) HWND __stdcall CreateWindowExW(DWORD dwExStyle, LPCWSTR lpClassName, LPCWSTR lpWindowName, DWORD dwStyle, int X, int Y, int nWidth, int nHeight, HWND hWndParent, HANDLE hMenu, HINSTANCE hInstance, void *lpParam);
__declspec(dllimport) BOOL __stdcall DestroyWindow(HWND hWnd);
__declspec(dllimport) BOOL __stdcall ShowWindow(HWND hWnd, int nCmdShow);
__declspec(dllimport) BOOL __stdcall UpdateWindow(HWND hWnd);
__declspec(dllimport) BOOL __stdcall InvalidateRect(HWND hWnd, const RECT *lpRect, BOOL bErase);
__declspec(dllimport) BOOL __stdcall SetLayeredWindowAttributes(HWND hwnd, DWORD crKey, BYTE bAlpha, DWORD dwFlags);
__declspec(dllimport) LONGLONG __stdcall SetWindowLongPtrW(HWND hWnd, int nIndex, LONGLONG dwNewLong);
__declspec(dllimport) LONGLONG __stdcall GetWindowLongPtrW(HWND hWnd, int nIndex);
__declspec(dllimport) HDC __stdcall BeginPaint(HWND hWnd, PAINTSTRUCT *lpPaint);
__declspec(dllimport) BOOL __stdcall EndPaint(HWND hWnd, const PAINTSTRUCT *lpPaint);
__declspec(dllimport) HDC __stdcall GetDC(HWND hWnd);
__declspec(dllimport) int __stdcall ReleaseDC(HWND hWnd, HDC hDC);
__declspec(dllimport) int __stdcall FillRect(HDC hDC, const RECT *lprc, HBRUSH hbr);
__declspec(dllimport) int __stdcall DrawTextW(HDC hdc, LPCWSTR lpchText, int cchText, RECT *lprc, DWORD format);
__declspec(dllimport) HANDLE __stdcall LoadImageW(HINSTANCE hInst, LPCWSTR name, DWORD type, int cx, int cy, DWORD fuLoad);
__declspec(dllimport) HCURSOR __stdcall LoadCursorW(HINSTANCE hInstance, LPCWSTR lpCursorName);
__declspec(dllimport) BOOL __stdcall DrawIconEx(HDC hdc, int xLeft, int yTop, HICON hIcon, int cxWidth, int cyWidth, DWORD istepIfAniCur, HBRUSH hbrFlickerFreeDraw, DWORD diFlags);
__declspec(dllimport) BOOL __stdcall PeekMessageW(MSG *lpMsg, HWND hWnd, DWORD wMsgFilterMin, DWORD wMsgFilterMax, DWORD wRemoveMsg);
__declspec(dllimport) BOOL __stdcall TranslateMessage(const MSG *lpMsg);
__declspec(dllimport) LRESULT __stdcall DispatchMessageW(const MSG *lpMsg);
__declspec(dllimport) int __stdcall GetSystemMetrics(int nIndex);

/* GDI32.dll */
__declspec(dllimport) int __stdcall GetDeviceCaps(HDC hdc, int index);
__declspec(dllimport) HDC __stdcall CreateCompatibleDC(HDC hdc);
__declspec(dllimport) HBITMAP __stdcall CreateCompatibleBitmap(HDC hdc, int cx, int cy);
__declspec(dllimport) HGDIOBJ __stdcall SelectObject(HDC hdc, HGDIOBJ h);
__declspec(dllimport) BOOL __stdcall BitBlt(HDC hdc, int x, int y, int cx, int cy, HDC hdcSrc, int x1, int y1, DWORD rop);
__declspec(dllimport) BOOL __stdcall DeleteDC(HDC hdc);
__declspec(dllimport) BOOL __stdcall DeleteObject(HGDIOBJ ho);
__declspec(dllimport) HBRUSH __stdcall CreateSolidBrush(DWORD color);
__declspec(dllimport) HPEN __stdcall CreatePen(int iStyle, int cWidth, DWORD color);
__declspec(dllimport) HGDIOBJ __stdcall GetStockObject(int i);
__declspec(dllimport) BOOL __stdcall RoundRect(HDC hdc, int left, int top, int right, int bottom, int width, int height);
__declspec(dllimport) BOOL __stdcall Rectangle(HDC hdc, int left, int top, int right, int bottom);
__declspec(dllimport) BOOL __stdcall MoveToEx(HDC hdc, int x, int y, void *lppt);
__declspec(dllimport) BOOL __stdcall LineTo(HDC hdc, int x, int y);
__declspec(dllimport) HFONT __stdcall CreateFontW(int cHeight, int cWidth, int cEscapement, int cOrientation, int cWeight, DWORD bItalic, DWORD bUnderline, DWORD bStrikeOut, DWORD iCharSet, DWORD iOutPrecision, DWORD iClipPrecision, DWORD iQuality, DWORD iPitchAndFamily, LPCWSTR pszFaceName);
__declspec(dllimport) int __stdcall SetBkMode(HDC hdc, int mode);
__declspec(dllimport) DWORD __stdcall SetTextColor(HDC hdc, DWORD color);

/* SHELL32.dll */
__declspec(dllimport) HRESULT __stdcall SHGetFolderPathW(HWND hwnd, int csidl, HANDLE hToken, DWORD dwFlags, LPWSTR pszPath);

/* OLE32.dll */
__declspec(dllimport) HRESULT __stdcall CoInitializeEx(void *pvReserved, DWORD dwCoInit);
__declspec(dllimport) void __stdcall CoUninitialize(void);
__declspec(dllimport) HRESULT __stdcall CoCreateInstance(const GUID *rclsid, void *pUnkOuter, DWORD dwClsContext, const GUID *riid, void **ppv);

/* Vietnamese UI Strings (UTF-16LE, ASCII "..." instead of U+2026 for universal font compatibility) */
static const wchar_t APP_NAME[] = {
  L'Q', L'u', 0x1EA3, L'n', L' ', L'l', 0x00ED, L' ',
  L't', L'o', L'k', L'e', L'n', L' ', L'C', L'o', L'd', L'e', L'x', 0
};
static const wchar_t DEFAULT_EXE[] = {
  L'Q', L'u', 0x1EA3, L'n', L' ', L'l', 0x00ED, L' ',
  L't', L'o', L'k', L'e', L'n', L' ', L'C', L'o', L'd', L'e', L'x', L'.', L'e', L'x', L'e', 0
};
static const wchar_t DEFAULT_EXE_NFD[] = {
  L'Q', L'u', L'a', 0x0309, L'n', L' ', L'l', L'i', 0x0301, L' ',
  L't', L'o', L'k', L'e', L'n', L' ', L'C', L'o', L'd', L'e', L'x', L'.', L'e', L'x', L'e', 0
};
static const wchar_t SHORTCUT_LNK[] = {
  L'\\', L'Q', L'u', 0x1EA3, L'n', L' ', L'l', 0x00ED, L' ',
  L't', L'o', L'k', L'e', L'n', L' ', L'C', L'o', L'd', L'e', L'x', L'.', L'l', L'n', L'k', 0
};
/* "Đang cài đặt & tạo biểu tượng Desktop..." */
static const wchar_t SPLASH_SUB[] = {
  0x0110, L'a', L'n', L'g', L' ', L'c', 0x00E0, L'i', L' ', 0x0111, 0x1EB7, L't', L' ',
  L'&', L' ', L't', 0x1EA1, L'o', L' ', L'b', L'i', 0x1EC3, L'u', L' ',
  L't', 0x01B0, 0x1EE3, L'n', L'g', L' ', L'D', L'e', L's', L'k', L't', L'o', L'p', L'.', L'.', L'.', 0
};
/* "Tiến độ khởi tạo" */
static const wchar_t SPLASH_PROG_LABEL[] = {
  L'T', L'i', 0x1EBF, L'n', L' ', 0x0111, 0x1ED9, L' ',
  L'k', L'h', 0x1EDF, L'i', L' ', L't', 0x1EA1, L'o', 0
};
static const wchar_t SPLASH_CLASS[] = L"CodexNeoSplashWnd";
static const wchar_t FONT_SEGOE[] = L"Segoe UI";

static const wchar_t ERR_MISSING[] = {
  L'K', L'h', 0x00F4, L'n', L'g', L' ', L'k', L'h', 0x1EDF, L'i', L' ', L't', 0x1EA1, L'o', L' ',
  0x0111, 0x01B0, 0x1EE3, L'c', L' ', L't', L'h', 0x01B0, L' ', L'm', 0x1EE5, L'c', L' ',
  0x1EE9, L'n', L'g', L' ', L'd', 0x1EE5, L'n', L'g', L'.', L' ',
  L'V', L'u', L'i', L' ', L'l', 0x00F2, L'n', L'g', L' ', L't', 0x1EA3, L'i', L' ',
  L'l', 0x1EA1, L'i', L' ', L'b', 0x1EA3, L'n', L' ', L'm', 0x1EDB, L'i', L'.', 0
};

typedef struct {
  HWND hwnd;
  int dpi;
  int winW;
  int winH;
  int pct;
  HICON hIcon;
  HFONT hFontTitle;
  HFONT hFontSub;
  HFONT hFontLabel;
  HFONT hFontPct;
} splash_ui_state;

static int spx(int px, int dpi) {
  return (px * dpi + 48) / 96;
}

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

static wchar_t wlower(wchar_t c) {
  if (c >= L'A' && c <= L'Z') return (wchar_t)(c + 32);
  return c;
}

static BOOL weq_ci_trimmed(LPCWSTR a, LPCWSTR b) {
  DWORD la = wlen(a), lb = wlen(b);
  while (la > 0 && (a[la - 1] == L'\\' || a[la - 1] == L'/')) la--;
  while (lb > 0 && (b[lb - 1] == L'\\' || b[lb - 1] == L'/')) lb--;
  if (la != lb) return 0;
  for (DWORD i = 0; i < la; i++) {
    wchar_t ca = a[i] == L'/' ? L'\\' : wlower(a[i]);
    wchar_t cb = b[i] == L'/' ? L'\\' : wlower(b[i]);
    if (ca != cb) return 0;
  }
  return 1;
}

static void append_u32(LPWSTR dst, DWORD val) {
  wchar_t rev[16];
  int n = 0;
  if (val == 0) {
    rev[n++] = L'0';
  } else {
    while (val > 0) {
      rev[n++] = (wchar_t)(L'0' + (val % 10));
      val /= 10;
    }
  }
  DWORD pos = wlen(dst);
  for (int i = n - 1; i >= 0; i--) dst[pos++] = rev[i];
  dst[pos] = 0;
}

/* Custom double-buffered Neobrutalism Blue card renderer */
static LRESULT __stdcall SplashWndProc(HWND hwnd, DWORD msg, WPARAM wParam, LPARAM lParam) {
  if (msg == WM_ERASEBKGND) return 1;
  if (msg == WM_PAINT) {
    PAINTSTRUCT ps;
    HDC hdc = BeginPaint(hwnd, &ps);
    splash_ui_state *ui = (splash_ui_state *)GetWindowLongPtrW(hwnd, GWLP_USERDATA);
    if (hdc && ui) {
      int d = ui->dpi;
      int W = ui->winW;
      int H = ui->winH;
      int sh = spx(5, d);
      int cardW = W - sh;
      int cardH = H - sh;
      int rad = spx(12, d);

      HDC memDC = CreateCompatibleDC(hdc);
      HBITMAP memBmp = CreateCompatibleBitmap(hdc, W, H);
      HGDIOBJ oldBmp = SelectObject(memDC, memBmp);

      /* 1. Clear outside region to chroma-key magenta (100% transparent via LWA_COLORKEY) */
      HBRUSH keyBrush = CreateSolidBrush(WIN_RGB(255, 0, 255));
      RECT fullRc = {0, 0, W, H};
      FillRect(memDC, &fullRc, keyBrush);
      DeleteObject(keyBrush);

      /* 2. Hard Neo-Brutalist offset drop shadow (5px 5px 0 #000000) */
      HBRUSH blackBrush = CreateSolidBrush(WIN_RGB(0, 0, 0));
      HGDIOBJ nullPen = GetStockObject(NULL_PEN_OBJ);
      HGDIOBJ oldPen = SelectObject(memDC, nullPen);
      HGDIOBJ oldBr  = SelectObject(memDC, blackBrush);
      RoundRect(memDC, sh, sh, W, H, rad, rad);

      /* 3. Main paper card (#FFFFFF with 2px solid #000000 border) */
      HPEN borderPen = CreatePen(PS_SOLID, spx(2, d), WIN_RGB(0, 0, 0));
      HBRUSH whiteBrush = CreateSolidBrush(WIN_RGB(255, 255, 255));
      SelectObject(memDC, borderPen);
      SelectObject(memDC, whiteBrush);
      RoundRect(memDC, 0, 0, cardW, cardH, rad, rad);

      /* 4. Footer strip (#F7F8FA with 1px #D8DADF top divider, matching desktop.css dialog footer) */
      int bw = spx(2, d);
      int footY = spx(104, d);
      HBRUSH footBrush = CreateSolidBrush(WIN_RGB(247, 248, 250));
      RECT footRc1 = {bw, footY, cardW - bw, cardH - spx(6, d)};
      RECT footRc2 = {spx(6, d), cardH - spx(8, d), cardW - spx(6, d), cardH - bw};
      FillRect(memDC, &footRc1, footBrush);
      FillRect(memDC, &footRc2, footBrush);
      DeleteObject(footBrush);

      HPEN divPen = CreatePen(PS_SOLID, spx(1, d), WIN_RGB(216, 218, 223));
      SelectObject(memDC, divPen);
      MoveToEx(memDC, bw, footY, 0);
      LineTo(memDC, cardW - bw, footY);

      /* 5. Framed App Icon Badge (52x52 with 2px Neo-Brutalist shadow & #EAE6DF canvas fill) */
      int ix = spx(22, d), iy = spx(22, d), isz = spx(52, d), irad = spx(10, d), ish = spx(2, d);
      SelectObject(memDC, nullPen);
      SelectObject(memDC, blackBrush);
      RoundRect(memDC, ix + ish, iy + ish, ix + isz + ish, iy + isz + ish, irad, irad);

      HBRUSH iconBgBrush = CreateSolidBrush(WIN_RGB(234, 230, 223));
      SelectObject(memDC, borderPen);
      SelectObject(memDC, iconBgBrush);
      RoundRect(memDC, ix, iy, ix + isz, iy + isz, irad, irad);
      DeleteObject(iconBgBrush);

      if (ui->hIcon) {
        int pad = spx(3, d);
        DrawIconEx(memDC, ix + pad, iy + pad, ui->hIcon, isz - pad * 2, isz - pad * 2, 0, 0, DI_NORMAL_FLAG);
      }

      /* 6. ClearType Typography */
      SetBkMode(memDC, TRANSPARENT_BK);

      HGDIOBJ oldFont = SelectObject(memDC, ui->hFontTitle);
      SetTextColor(memDC, WIN_RGB(0, 0, 0));
      RECT titleRc = {spx(90, d), spx(24, d), cardW - spx(20, d), spx(52, d)};
      DrawTextW(memDC, APP_NAME, -1, &titleRc, DT_LEFT_F | DT_SINGLELINE_F | DT_NOPREFIX_F);

      SelectObject(memDC, ui->hFontSub);
      SetTextColor(memDC, WIN_RGB(74, 77, 82));
      RECT subRc = {spx(90, d), spx(53, d), cardW - spx(18, d), spx(82, d)};
      DrawTextW(memDC, SPLASH_SUB, -1, &subRc, DT_LEFT_F | DT_SINGLELINE_F | DT_NOPREFIX_F);

      SelectObject(memDC, ui->hFontLabel);
      SetTextColor(memDC, WIN_RGB(82, 96, 120));
      RECT lblRc = {spx(22, d), spx(111, d), cardW - spx(90, d), spx(130, d)};
      DrawTextW(memDC, SPLASH_PROG_LABEL, -1, &lblRc, DT_LEFT_F | DT_SINGLELINE_F | DT_NOPREFIX_F);

      wchar_t pctText[16];
      pctText[0] = 0;
      int clampedPct = ui->pct < 0 ? 0 : (ui->pct > 100 ? 100 : ui->pct);
      append_u32(pctText, (DWORD)clampedPct);
      wappend(pctText, L"%");
      SelectObject(memDC, ui->hFontPct);
      SetTextColor(memDC, WIN_RGB(23, 59, 140));
      RECT pctRc = {cardW - spx(90, d), spx(111, d), cardW - spx(22, d), spx(130, d)};
      DrawTextW(memDC, pctText, -1, &pctRc, DT_RIGHT_F | DT_SINGLELINE_F | DT_NOPREFIX_F);

      /* 7. Neobrutalism Blue Progress Bar (#E0EBFF track + #5294FF active fill + 2px black border & shadow) */
      int tx1 = spx(22, d), ty1 = spx(132, d), tx2 = cardW - spx(22, d), ty2 = spx(148, d);
      SelectObject(memDC, nullPen);
      SelectObject(memDC, blackBrush);
      Rectangle(memDC, tx1 + ish, ty1 + ish, tx2 + ish, ty2 + ish);

      HBRUSH trackBrush = CreateSolidBrush(WIN_RGB(224, 235, 255));
      SelectObject(memDC, borderPen);
      SelectObject(memDC, trackBrush);
      Rectangle(memDC, tx1, ty1, tx2, ty2);
      DeleteObject(trackBrush);

      if (clampedPct > 0) {
        int availW = (tx2 - tx1) - bw * 2;
        int fillW = (availW * clampedPct) / 100;
        if (fillW > 0) {
          HBRUSH fillBrush = CreateSolidBrush(WIN_RGB(82, 148, 255));
          RECT fillRc = {tx1 + bw, ty1 + bw, tx1 + bw + fillW, ty2 - bw};
          FillRect(memDC, &fillRc, fillBrush);
          DeleteObject(fillBrush);
          if (clampedPct < 100 && fillW < availW) {
            SelectObject(memDC, borderPen);
            MoveToEx(memDC, tx1 + bw + fillW, ty1 + 1, 0);
            LineTo(memDC, tx1 + bw + fillW, ty2 - 1);
          }
        }
      }

      BitBlt(hdc, 0, 0, W, H, memDC, 0, 0, SRCCOPY_ROP);

      SelectObject(memDC, oldFont);
      SelectObject(memDC, oldPen);
      SelectObject(memDC, oldBr);
      SelectObject(memDC, oldBmp);
      DeleteObject(divPen);
      DeleteObject(borderPen);
      DeleteObject(whiteBrush);
      DeleteObject(blackBrush);
      DeleteObject(memBmp);
      DeleteDC(memDC);
    }
    EndPaint(hwnd, &ps);
    return 0;
  }
  return DefWindowProcW(hwnd, msg, wParam, lParam);
}

static void pump_ui_messages(void) {
  MSG msg;
  while (PeekMessageW(&msg, 0, 0, 0, PM_REMOVE)) {
    TranslateMessage(&msg);
    DispatchMessageW(&msg);
  }
}

static splash_ui_state *create_neobrutalist_splash(HANDLE heap) {
  splash_ui_state *ui = (splash_ui_state *)HeapAlloc(heap, HEAP_ZERO_MEMORY, sizeof(splash_ui_state));
  if (!ui) return 0;

  HDC screenDc = GetDC(0);
  int dpi = screenDc ? GetDeviceCaps(screenDc, LOGPIXELSX) : 96;
  if (screenDc) ReleaseDC(0, screenDc);
  if (dpi < 96) dpi = 96;
  if (dpi > 384) dpi = 384;

  ui->dpi = dpi;
  ui->winW = spx(446, dpi);
  ui->winH = spx(168, dpi);
  ui->pct = 0;

  HINSTANCE hInst = GetModuleHandleW(0);
  int iconPx = spx(46, dpi);
  ui->hIcon = (HICON)LoadImageW(hInst, (LPCWSTR)(ULONGLONG)1, IMAGE_ICON_TYPE, iconPx, iconPx, 0);
  ui->hFontTitle = CreateFontW(-spx(19, dpi), 0, 0, 0, 700, 0, 0, 0, DEFAULT_CHARSET_VAL, 0, 0, CLEARTYPE_QUAL, 0, FONT_SEGOE);
  ui->hFontSub   = CreateFontW(-spx(13, dpi), 0, 0, 0, 500, 0, 0, 0, DEFAULT_CHARSET_VAL, 0, 0, CLEARTYPE_QUAL, 0, FONT_SEGOE);
  ui->hFontLabel = CreateFontW(-spx(12, dpi), 0, 0, 0, 600, 0, 0, 0, DEFAULT_CHARSET_VAL, 0, 0, CLEARTYPE_QUAL, 0, FONT_SEGOE);
  ui->hFontPct   = CreateFontW(-spx(12, dpi), 0, 0, 0, 700, 0, 0, 0, DEFAULT_CHARSET_VAL, 0, 0, CLEARTYPE_QUAL, 0, FONT_SEGOE);

  WNDCLASSEXW wc;
  for (DWORD i = 0; i < sizeof(WNDCLASSEXW); i++) ((BYTE *)&wc)[i] = 0;
  wc.cbSize = sizeof(WNDCLASSEXW);
  wc.lpfnWndProc = SplashWndProc;
  wc.hInstance = hInst;
  wc.hCursor = LoadCursorW(0, IDC_ARROW_ID);
  wc.lpszClassName = SPLASH_CLASS;
  RegisterClassExW(&wc);

  int sw = GetSystemMetrics(SM_CXSCREEN);
  int sh = GetSystemMetrics(SM_CYSCREEN);
  HWND hwnd = CreateWindowExW(
    WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_LAYERED,
    SPLASH_CLASS,
    APP_NAME,
    WS_POPUP,
    (sw > ui->winW ? (sw - ui->winW) / 2 : 80),
    (sh > ui->winH ? (sh - ui->winH) / 2 : 80),
    ui->winW,
    ui->winH,
    0, 0, hInst, 0
  );
  if (!hwnd) return ui;

  ui->hwnd = hwnd;
  SetWindowLongPtrW(hwnd, GWLP_USERDATA, (LONGLONG)ui);
  SetLayeredWindowAttributes(hwnd, WIN_RGB(255, 0, 255), 0, LWA_COLORKEY);
  ShowWindow(hwnd, SW_SHOWNOACTIVATE);
  InvalidateRect(hwnd, 0, 0);
  UpdateWindow(hwnd);
  pump_ui_messages();
  return ui;
}

static void splash_set_progress(splash_ui_state *ui, int pct) {
  if (!ui || !ui->hwnd) return;
  if (pct < 0) pct = 0;
  if (pct > 100) pct = 100;
  if (pct == ui->pct) return;
  ui->pct = pct;
  InvalidateRect(ui->hwnd, 0, 0);
  UpdateWindow(ui->hwnd);
  pump_ui_messages();
}

static void destroy_neobrutalist_splash(splash_ui_state *ui, HANDLE heap) {
  if (!ui) return;
  if (ui->hwnd) DestroyWindow(ui->hwnd);
  if (ui->hFontTitle) DeleteObject(ui->hFontTitle);
  if (ui->hFontSub) DeleteObject(ui->hFontSub);
  if (ui->hFontLabel) DeleteObject(ui->hFontLabel);
  if (ui->hFontPct) DeleteObject(ui->hFontPct);
  if (ui->hIcon) DeleteObject(ui->hIcon);
  HeapFree(heap, 0, ui);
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

static void mkdir_recursive(LPWSTR path) {
  DWORD len = wlen(path);
  for (DWORD i = 3; i < len; i++) {
    if (path[i] == L'\\' || path[i] == L'/') {
      wchar_t saved = path[i];
      path[i] = 0;
      CreateDirectoryW(path, 0);
      path[i] = saved;
    }
  }
  CreateDirectoryW(path, 0);
}

static void rmdir_recursive(LPCWSTR dirPath, HANDLE heap) {
  DWORD attr = GetFileAttributesW(dirPath);
  if (attr == INVALID_FILE_ATTRIBUTES || (attr & FILE_ATTRIBUTE_REPARSE_POINT)) return;
  if (!(attr & FILE_ATTRIBUTE_DIRECTORY)) {
    DeleteFileW(dirPath);
    return;
  }
  DWORD baseLen = wlen(dirPath);
  LPWSTR child = (LPWSTR)HeapAlloc(heap, HEAP_ZERO_MEMORY, (ULONGLONG)(baseLen + 300) * sizeof(wchar_t));
  WIN32_FIND_DATAW *fd = (WIN32_FIND_DATAW *)HeapAlloc(heap, HEAP_ZERO_MEMORY, sizeof(WIN32_FIND_DATAW));
  if (child && fd) {
    wcopy(child, dirPath);
    wappend(child, L"\\*");
    HANDLE hf = FindFirstFileW(child, fd);
    if (hf != INVALID_HANDLE_VALUE) {
      do {
        if (fd->cFileName[0] == L'.' && (fd->cFileName[1] == 0 || (fd->cFileName[1] == L'.' && fd->cFileName[2] == 0))) continue;
        wcopy(child, dirPath);
        wappend(child, L"\\");
        wappend(child, fd->cFileName);
        if (fd->dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) {
          if (!(fd->dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT)) rmdir_recursive(child, heap);
        } else {
          DeleteFileW(child);
        }
      } while (FindNextFileW(hf, fd));
      FindClose(hf);
    }
  }
  if (fd) HeapFree(heap, 0, fd);
  if (child) HeapFree(heap, 0, child);
  RemoveDirectoryW(dirPath);
}

static BOOL parse_semver_ascii(const char *s, DWORD *maj, DWORD *min, DWORD *pat) {
  const char *p = s;
  DWORD parts[3] = {0, 0, 0};
  for (int i = 0; i < 3; i++) {
    if (*p < '0' || *p > '9') return 0;
    if (*p == '0' && (p[1] >= '0' && p[1] <= '9')) return 0;
    DWORD val = 0, digits = 0;
    while (*p >= '0' && *p <= '9') {
      if (++digits > 8) return 0;
      val = val * 10 + (DWORD)(*p - '0');
      p++;
    }
    parts[i] = val;
    if (i < 2) {
      if (*p != '.') return 0;
      p++;
    }
  }
  if (*p != 0) return 0;
  *maj = parts[0];
  *min = parts[1];
  *pat = parts[2];
  return 1;
}

static BOOL parse_app_semver_wide(LPCWSTR name, DWORD *maj, DWORD *min, DWORD *pat) {
  if (name[0] != L'a' || name[1] != L'p' || name[2] != L'p' || name[3] != L'-') return 0;
  char ascii[32];
  int i = 0;
  LPCWSTR p = name + 4;
  while (*p && i < 30) {
    if (*p > 127) return 0;
    ascii[i++] = (char)*p++;
  }
  if (*p != 0) return 0;
  ascii[i] = 0;
  return parse_semver_ascii(ascii, maj, min, pat);
}

static int cmp_semver(DWORD a0, DWORD a1, DWORD a2, DWORD b0, DWORD b1, DWORD b2) {
  if (a0 != b0) return a0 > b0 ? 1 : -1;
  if (a1 != b1) return a1 > b1 ? 1 : -1;
  if (a2 != b2) return a2 > b2 ? 1 : -1;
  return 0;
}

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

static BOOL read_exact(HANDLE hFile, void *dst, DWORD len) {
  BYTE *p = (BYTE *)dst;
  DWORD rem = len;
  while (rem > 0) {
    DWORD got = 0;
    if (!ReadFile(hFile, p, rem, &got, 0) || got == 0) return 0;
    p += got;
    rem -= got;
  }
  return 1;
}

static BOOL write_exact(HANDLE hFile, const void *src, DWORD len) {
  const BYTE *p = (const BYTE *)src;
  DWORD rem = len;
  while (rem > 0) {
    DWORD put = 0;
    if (!WriteFile(hFile, p, rem, &put, 0) || put == 0) return 0;
    p += put;
    rem -= put;
  }
  return 1;
}

typedef struct {
  HANDLE hIn;
  splash_ui_state *ui;
  u64 *bytes_done;
  u64 total_payload;
} win_read_ctx;

static int win_sfx_read_cb(void *vp, u8 *dst, u32 want) {
  win_read_ctx *c = (win_read_ctx *)vp;
  DWORD got = 0;
  if (!ReadFile(c->hIn, dst, want, &got, 0)) return -1;
  if (got > 0 && c->bytes_done && c->total_payload > 0) {
    *c->bytes_done += (u64)got;
    int pct = (int)((*c->bytes_done * 95ULL) / c->total_payload);
    if (pct > 95) pct = 95;
    splash_set_progress(c->ui, pct);
  }
  return (int)got;
}

typedef struct {
  HANDLE hOut;
  const u32 *crc_table;
  u32 crc;
} win_write_ctx;

static int win_sfx_flush_cb(void *vp, const u8 *data, u32 len) {
  win_write_ctx *c = (win_write_ctx *)vp;
  c->crc = sfx_crc32_update(c->crc_table, c->crc, data, len);
  return write_exact(c->hOut, data, len) ? 0 : -1;
}

static BOOL check_sfx_trailer(HANDLE hSelf, const u32 crc_table[256], codex_sfx_trailer *out, DWORD *maj, DWORD *min, DWORD *pat) {
  LARGE_INTEGER sz;
  if (!GetFileSizeEx(hSelf, &sz)) return 0;
  if (sz.QuadPart <= (LONGLONG)sizeof(codex_sfx_trailer)) return 0;
  LARGE_INTEGER pos;
  pos.QuadPart = sz.QuadPart - (LONGLONG)sizeof(codex_sfx_trailer);
  if (!SetFilePointerEx(hSelf, pos, 0, FILE_BEGIN)) return 0;
  if (!read_exact(hSelf, out, sizeof(codex_sfx_trailer))) return 0;

  static const char MAGIC[16] = {'C','O','D','E','X','_','S','F','X','_','V','1',0,0,0,0};
  for (int i = 0; i < 16; i++) {
    if (out->magic[i] != MAGIC[i]) return 0;
  }
  out->version[15] = 0;
  if (!parse_semver_ascii(out->version, maj, min, pat)) return 0;
  u32 calc = sfx_crc32_update(crc_table, 0, (const u8 *)out, 60);
  if (calc != out->trailer_crc32) return 0;
  if (out->stub_size < 16384 || out->payload_offset != out->stub_size) return 0;
  if (out->file_count < 1 || out->file_count > 50000) return 0;
  u64 expectedTotal = out->stub_size + out->payload_size + (u64)sizeof(codex_sfx_trailer);
  if (expectedTotal != (u64)sz.QuadPart) return 0;
  return 1;
}

static BOOL move_with_defender_retry(LPCWSTR fromPath, LPCWSTR toPath, DWORD flags) {
  for (int attempt = 0; attempt < 25; attempt++) {
    if (MoveFileExW(fromPath, toPath, flags)) return 1;
    pump_ui_messages();
    Sleep(200);
  }
  return 0;
}

static BOOL unpack_sfx_to_install_root(
  HANDLE hSelf,
  const codex_sfx_trailer *tr,
  const u32 crc_table[256],
  LPCWSTR installRoot,
  HANDLE heap,
  splash_ui_state *ui,
  LPWSTR stageDir,
  LPWSTR pathScratch,
  LPWSTR relWide
) {
  mkdir_recursive((LPWSTR)installRoot);

  wcopy(stageDir, installRoot);
  wappend(stageDir, L"\\.sfx-stage-");
  append_u32(stageDir, GetTickCount());
  rmdir_recursive(stageDir, heap);
  mkdir_recursive(stageDir);

  u8 *inbuf = (u8 *)HeapAlloc(heap, 0, SFX_INBUF_SIZE);
  u8 *dict  = (u8 *)HeapAlloc(heap, 0, SFX_DICT_SIZE);
  char *utf8Rel = (char *)HeapAlloc(heap, 0, 4096);
  if (!inbuf || !dict || !utf8Rel) return 0;

  LARGE_INTEGER seekPos;
  seekPos.QuadPart = (LONGLONG)tr->payload_offset;
  if (!SetFilePointerEx(hSelf, seekPos, 0, FILE_BEGIN)) return 0;

  u64 payloadBytesDone = 0;
  BOOL ok = 1;
  for (u32 idx = 0; idx < tr->file_count; idx++) {
    pump_ui_messages();
    u8 entryHdr[28];
    u32 pathLen = 0;
    if (!read_exact(hSelf, &pathLen, 4) || pathLen == 0 || pathLen >= 2048) { ok = 0; break; }
    if (!read_exact(hSelf, utf8Rel, pathLen)) { ok = 0; break; }
    utf8Rel[pathLen] = 0;
    if (!read_exact(hSelf, entryHdr, 24)) { ok = 0; break; }
    payloadBytesDone += 28ULL + (u64)pathLen;

    u32 method = (u32)entryHdr[0] | ((u32)entryHdr[1] << 8) | ((u32)entryHdr[2] << 16) | ((u32)entryHdr[3] << 24);
    u32 expectedCrc = (u32)entryHdr[4] | ((u32)entryHdr[5] << 8) | ((u32)entryHdr[6] << 16) | ((u32)entryHdr[7] << 24);
    u64 compSize = 0, uncompSize = 0;
    for (int b = 0; b < 8; b++) compSize |= ((u64)entryHdr[8 + b]) << (b * 8);
    for (int b = 0; b < 8; b++) uncompSize |= ((u64)entryHdr[16 + b]) << (b * 8);

    if (utf8Rel[0] == '/' || utf8Rel[0] == '\\') { ok = 0; break; }
    BOOL badSeg = 0;
    for (u32 c = 0; c < pathLen; c++) {
      if (utf8Rel[c] == ':' || (utf8Rel[c] == '.' && utf8Rel[c + 1] == '.')) { badSeg = 1; break; }
      if (utf8Rel[c] == '/') utf8Rel[c] = '\\';
    }
    if (badSeg) { ok = 0; break; }

    int wchars = MultiByteToWideChar(CP_UTF8, 0, utf8Rel, (int)pathLen, relWide, 4090);
    if (wchars <= 0) { ok = 0; break; }
    relWide[wchars] = 0;

    wcopy(pathScratch, stageDir);
    wappend(pathScratch, L"\\");
    wappend(pathScratch, relWide);

    int lastSlash = -1;
    for (int k = 0; pathScratch[k]; k++) {
      if (pathScratch[k] == L'\\') lastSlash = k;
    }
    if (lastSlash > 0) {
      pathScratch[lastSlash] = 0;
      mkdir_recursive(pathScratch);
      pathScratch[lastSlash] = L'\\';
    }

    HANDLE hOut = CreateFileW(pathScratch, GENERIC_WRITE, 0, 0, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, 0);
    if (hOut == INVALID_HANDLE_VALUE) { ok = 0; break; }

    win_write_ctx wctx;
    wctx.hOut = hOut;
    wctx.crc_table = crc_table;
    wctx.crc = 0;

    if (method == 0) {
      if (compSize != uncompSize) { CloseHandle(hOut); ok = 0; break; }
      u64 rem = compSize;
      while (rem > 0) {
        DWORD chunk = rem > SFX_INBUF_SIZE ? SFX_INBUF_SIZE : (DWORD)rem;
        if (!read_exact(hSelf, inbuf, chunk)) { ok = 0; break; }
        if (win_sfx_flush_cb(&wctx, inbuf, chunk) != 0) { ok = 0; break; }
        rem -= chunk;
        payloadBytesDone += chunk;
        if (tr->payload_size > 0) {
          int pct = (int)((payloadBytesDone * 95ULL) / tr->payload_size);
          if (pct > 95) pct = 95;
          splash_set_progress(ui, pct);
        }
      }
    } else if (method == 8) {
      win_read_ctx rctx;
      rctx.hIn = hSelf;
      rctx.ui = ui;
      rctx.bytes_done = &payloadBytesDone;
      rctx.total_payload = tr->payload_size;
      if (sfx_inflate_stream(win_sfx_read_cb, &rctx, compSize, uncompSize, inbuf, dict, win_sfx_flush_cb, &wctx) != 0) {
        ok = 0;
      }
    } else {
      ok = 0;
    }

    CloseHandle(hOut);
    if (!ok || wctx.crc != expectedCrc) { ok = 0; break; }
  }

  if (ok) {
    splash_set_progress(ui, 97);
    int wv = MultiByteToWideChar(CP_UTF8, 0, tr->version, -1, relWide, 64);
    if (wv <= 0) ok = 0;
  }

  if (ok) {
    wcopy(pathScratch, stageDir);
    wappend(pathScratch, L"\\stub.exe");
    HANDLE hStub = CreateFileW(pathScratch, GENERIC_WRITE, 0, 0, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, 0);
    if (hStub != INVALID_HANDLE_VALUE) {
      LARGE_INTEGER zero;
      zero.QuadPart = 0;
      SetFilePointerEx(hSelf, zero, 0, FILE_BEGIN);
      u64 rem = tr->stub_size;
      BOOL stubOk = 1;
      while (rem > 0) {
        DWORD chunk = rem > SFX_INBUF_SIZE ? SFX_INBUF_SIZE : (DWORD)rem;
        if (!read_exact(hSelf, inbuf, chunk) || !write_exact(hStub, inbuf, chunk)) { stubOk = 0; break; }
        rem -= chunk;
      }
      CloseHandle(hStub);
      if (stubOk) {
        LPWSTR dstStub = relWide + 128;
        wcopy(dstStub, installRoot);
        wappend(dstStub, L"\\");
        wappend(dstStub, DEFAULT_EXE);
        move_with_defender_retry(pathScratch, dstStub, MOVEFILE_REPLACE_EXISTING | MOVEFILE_COPY_ALLOWED);
      }
    }

    LPWSTR srcApp = relWide + 128;
    LPWSTR dstApp = relWide + 1024;
    wcopy(srcApp, stageDir);
    wappend(srcApp, L"\\app-");
    wappend(srcApp, relWide);

    wcopy(dstApp, installRoot);
    wappend(dstApp, L"\\app-");
    wappend(dstApp, relWide);

    rmdir_recursive(dstApp, heap);
    if (!move_with_defender_retry(srcApp, dstApp, MOVEFILE_REPLACE_EXISTING)) {
      ok = 0;
    }

    if (ok) {
      wcopy(srcApp, stageDir);
      wappend(srcApp, L"\\resources\\app.asar");
      if (is_regular_file(srcApp)) {
        wcopy(dstApp, installRoot);
        wappend(dstApp, L"\\resources");
        CreateDirectoryW(dstApp, 0);
        wappend(dstApp, L"\\app.asar");
        move_with_defender_retry(srcApp, dstApp, MOVEFILE_REPLACE_EXISTING);
      }

      /* Only commit current.json pointer AFTER app-<version> payload has moved completely */
      wcopy(srcApp, stageDir);
      wappend(srcApp, L"\\current.json");
      if (is_regular_file(srcApp)) {
        wcopy(dstApp, installRoot);
        wappend(dstApp, L"\\current.json");
        if (!move_with_defender_retry(srcApp, dstApp, MOVEFILE_REPLACE_EXISTING)) {
          ok = 0;
        }
      }
      if (ok) splash_set_progress(ui, 100);
    }
  }

  rmdir_recursive(stageDir, heap);
  HeapFree(heap, 0, utf8Rel);
  HeapFree(heap, 0, dict);
  HeapFree(heap, 0, inbuf);
  return ok;
}

static void create_shell_shortcut(LPCWSTR lnkPath, LPCWSTR targetExe, LPCWSTR workDir) {
  static const GUID CLSID_ShellLink = {0x00021401u, 0x0000, 0x0000, {0xC0,0x00,0x00,0x00,0x00,0x00,0x00,0x46}};
  static const GUID IID_IShellLinkW = {0x000214F9u, 0x0000, 0x0000, {0xC0,0x00,0x00,0x00,0x00,0x00,0x00,0x46}};
  static const GUID IID_IPersistFile = {0x0000010Bu, 0x0000, 0x0000, {0xC0,0x00,0x00,0x00,0x00,0x00,0x00,0x46}};

  IShellLinkW *psl = 0;
  HRESULT hr = CoCreateInstance(&CLSID_ShellLink, 0, CLSCTX_INPROC_SERVER, &IID_IShellLinkW, (void **)&psl);
  if (hr >= 0 && psl) {
    psl->lpVtbl->SetPath(psl, targetExe);
    psl->lpVtbl->SetWorkingDirectory(psl, workDir);
    psl->lpVtbl->SetDescription(psl, APP_NAME);
    psl->lpVtbl->SetIconLocation(psl, targetExe, 0);

    IPersistFile *ppf = 0;
    if (psl->lpVtbl->QueryInterface(psl, &IID_IPersistFile, (void **)&ppf) >= 0 && ppf) {
      ppf->lpVtbl->Save(ppf, lnkPath, 1);
      ppf->lpVtbl->Release(ppf);
    }
    psl->lpVtbl->Release(psl);
  }
}

static void ensure_desktop_and_start_shortcuts(LPCWSTR selfDir, LPCWSTR installRoot, LPWSTR bufA, LPWSTR bufB) {
  wcopy(bufA, installRoot);
  wappend(bufA, L"\\");
  wappend(bufA, DEFAULT_EXE);
  if (!is_regular_file(bufA)) return;

  HRESULT coHr = CoInitializeEx(0, COINIT_APARTMENTTHREADED);

  if (SHGetFolderPathW(0, CSIDL_PROGRAMS, 0, 0, bufB) >= 0 && bufB[0]) {
    wappend(bufB, SHORTCUT_LNK);
    create_shell_shortcut(bufB, bufA, installRoot);
  }

  if (SHGetFolderPathW(0, CSIDL_DESKTOPDIRECTORY, 0, 0, bufB) >= 0 && bufB[0]) {
    if (!weq_ci_trimmed(selfDir, bufB)) {
      wappend(bufB, SHORTCUT_LNK);
      create_shell_shortcut(bufB, bufA, installRoot);
    }
  }

  if (coHr >= 0) CoUninitialize();
}

static BOOL resolve_version_exe(
  LPCWSTR installRoot,
  LPCWSTR folderName,
  LPCWSTR selfExeName,
  LPWSTR outDir,
  LPWSTR outExe,
  LPWSTR scratch
) {
  wcopy(outDir, installRoot);
  wappend(outDir, L"\\");
  wappend(outDir, folderName);
  if (!is_safe_dir(outDir)) return 0;

  wcopy(scratch, outDir);
  wappend(scratch, L"\\resources\\app.asar");
  if (!is_regular_file(scratch)) return 0;

  wcopy(outExe, outDir);
  wappend(outExe, L"\\");
  wappend(outExe, DEFAULT_EXE);
  if (is_regular_file(outExe)) return 1;

  wcopy(outExe, outDir);
  wappend(outExe, L"\\");
  wappend(outExe, DEFAULT_EXE_NFD);
  if (is_regular_file(outExe)) return 1;

  wcopy(outExe, outDir);
  wappend(outExe, L"\\");
  wappend(outExe, selfExeName);
  if (is_regular_file(outExe)) return 1;

  return 0;
}

static BOOL scan_highest_installed(
  LPCWSTR installRoot,
  LPCWSTR selfExeName,
  WIN32_FIND_DATAW *fdata,
  LPWSTR pattern,
  LPWSTR bestDir,
  LPWSTR bestExe,
  LPWSTR candDir,
  LPWSTR candExe,
  LPWSTR scratch,
  DWORD *outMaj,
  DWORD *outMin,
  DWORD *outPat
) {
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
      if (!parse_app_semver_wide(fdata->cFileName, &maj, &min, &pat)) continue;
      if (found && cmp_semver(maj, min, pat, bestMaj, bestMin, bestPat) <= 0) continue;
      if (resolve_version_exe(installRoot, fdata->cFileName, selfExeName, candDir, candExe, scratch)) {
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
  if (found) {
    *outMaj = bestMaj;
    *outMin = bestMin;
    *outPat = bestPat;
  }
  return found;
}

static BOOL extract_json_ascii_field(const char *buf, DWORD len, const char *key, char *outVal, DWORD outCap) {
  DWORD keyLen = 0;
  while (key[keyLen]) keyLen++;
  for (DWORD i = 0; i + keyLen + 4 <= len; i++) {
    if (buf[i] != '"') continue;
    BOOL match = 1;
    for (DWORD k = 0; k < keyLen; k++) {
      if (buf[i + 1 + k] != key[k]) { match = 0; break; }
    }
    if (!match || buf[i + 1 + keyLen] != '"') continue;
    DWORD p = i + 2 + keyLen;
    while (p < len && (buf[p] == ' ' || buf[p] == '\t' || buf[p] == '\r' || buf[p] == '\n')) p++;
    if (p >= len || buf[p] != ':') continue;
    p++;
    while (p < len && (buf[p] == ' ' || buf[p] == '\t' || buf[p] == '\r' || buf[p] == '\n')) p++;
    if (p >= len || buf[p] != '"') continue;
    p++;
    DWORD w = 0;
    while (p < len && buf[p] != '"') {
      if (buf[p] == '\\' || (BYTE)buf[p] < 32 || w + 1 >= outCap) { w = 0; break; }
      outVal[w++] = buf[p++];
    }
    if (w > 0 && p < len && buf[p] == '"') {
      outVal[w] = 0;
      return 1;
    }
  }
  return 0;
}

static BOOL try_resolve_semver_slot(
  LPCWSTR installRoot,
  LPCWSTR selfExeName,
  const char *verAscii,
  LPWSTR outDir,
  LPWSTR outExe,
  LPWSTR scratch,
  DWORD *outMaj,
  DWORD *outMin,
  DWORD *outPat
) {
  DWORD maj = 0, min = 0, pat = 0;
  if (!parse_semver_ascii(verAscii, &maj, &min, &pat)) return 0;
  wchar_t folder[48];
  folder[0] = L'a'; folder[1] = L'p'; folder[2] = L'p'; folder[3] = L'-'; folder[4] = 0;
  append_u32(folder, maj);
  wappend(folder, L".");
  append_u32(folder, min);
  wappend(folder, L".");
  append_u32(folder, pat);
  if (!resolve_version_exe(installRoot, folder, selfExeName, outDir, outExe, scratch)) return 0;
  *outMaj = maj;
  *outMin = min;
  *outPat = pat;
  return 1;
}

static BOOL resolve_active_or_fallback_installed(
  LPCWSTR installRoot,
  LPCWSTR selfExeName,
  WIN32_FIND_DATAW *fdata,
  LPWSTR pattern,
  LPWSTR bestDir,
  LPWSTR bestExe,
  LPWSTR candDir,
  LPWSTR candExe,
  LPWSTR scratch,
  DWORD *outMaj,
  DWORD *outMin,
  DWORD *outPat
) {
  wcopy(pattern, installRoot);
  wappend(pattern, L"\\current.json");
  if (is_regular_file(pattern)) {
    HANDLE hCur = CreateFileW(pattern, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, 0, OPEN_EXISTING, 0, 0);
    if (hCur != INVALID_HANDLE_VALUE) {
      char jsonBuf[1024];
      DWORD got = 0;
      BOOL rdOk = ReadFile(hCur, jsonBuf, sizeof(jsonBuf) - 1, &got, 0);
      CloseHandle(hCur);
      if (rdOk && got > 0) {
        jsonBuf[got] = 0;
        char verStr[32];
        if (extract_json_ascii_field(jsonBuf, got, "version", verStr, sizeof(verStr))) {
          if (try_resolve_semver_slot(installRoot, selfExeName, verStr, bestDir, bestExe, scratch, outMaj, outMin, outPat)) {
            return 1;
          }
        }
        /* Automatic rollback to last-good previousVersion if primary version slot is incomplete */
        if (extract_json_ascii_field(jsonBuf, got, "previousVersion", verStr, sizeof(verStr))) {
          if (try_resolve_semver_slot(installRoot, selfExeName, verStr, bestDir, bestExe, scratch, outMaj, outMin, outPat)) {
            return 1;
          }
        }
      }
    }
  }
  return scan_highest_installed(
    installRoot, selfExeName, fdata, pattern, bestDir, bestExe, candDir, candExe, scratch,
    outMaj, outMin, outPat
  );
}

static void resolve_local_appdata_install_root(LPWSTR outRoot) {
  outRoot[0] = 0;
  DWORD n = GetEnvironmentVariableW(L"LOCALAPPDATA", outRoot, MAX_WIDE_PATH - 64);
  if (n == 0 || n >= MAX_WIDE_PATH - 64) {
    if (SHGetFolderPathW(0, CSIDL_LOCAL_APPDATA, 0, 0, outRoot) < 0) outRoot[0] = 0;
  }
  if (outRoot[0]) {
    wappend(outRoot, L"\\Programs\\CodexDashboard");
  }
}

void __stdcall LauncherEntry(void) {
  HANDLE heap = GetProcessHeap();
  LPWSTR mem = (LPWSTR)HeapAlloc(heap, HEAP_ZERO_MEMORY, (ULONGLONG)MAX_WIDE_PATH * 10 * sizeof(wchar_t));
  u32 *crcTable = (u32 *)HeapAlloc(heap, HEAP_ZERO_MEMORY, 256 * sizeof(u32));
  WIN32_FIND_DATAW *fdata = (WIN32_FIND_DATAW *)HeapAlloc(heap, HEAP_ZERO_MEMORY, sizeof(WIN32_FIND_DATAW));
  STARTUPINFOW *si = (STARTUPINFOW *)HeapAlloc(heap, HEAP_ZERO_MEMORY, sizeof(STARTUPINFOW));
  PROCESS_INFORMATION *pi = (PROCESS_INFORMATION *)HeapAlloc(heap, HEAP_ZERO_MEMORY, sizeof(PROCESS_INFORMATION));
  codex_sfx_trailer *tr = (codex_sfx_trailer *)HeapAlloc(heap, HEAP_ZERO_MEMORY, sizeof(codex_sfx_trailer));
  if (!mem || !crcTable || !fdata || !si || !pi || !tr) ExitProcess(2);

  sfx_crc32_init(crcTable);

  LPWSTR selfPath    = mem;
  LPWSTR selfDir     = mem + MAX_WIDE_PATH;
  LPWSTR installRoot = mem + MAX_WIDE_PATH * 2;
  LPWSTR pattern     = mem + MAX_WIDE_PATH * 3;
  LPWSTR bestDir     = mem + MAX_WIDE_PATH * 4;
  LPWSTR bestExe     = mem + MAX_WIDE_PATH * 5;
  LPWSTR candDir     = mem + MAX_WIDE_PATH * 6;
  LPWSTR candExe     = mem + MAX_WIDE_PATH * 7;
  LPWSTR cmdBuf      = mem + MAX_WIDE_PATH * 8;
  LPWSTR scratch2    = mem + MAX_WIDE_PATH * 9;

  DWORD len = GetModuleFileNameW(0, selfPath, MAX_WIDE_PATH - 1);
  if (len == 0 || len >= MAX_WIDE_PATH - 1) ExitProcess(2);

  int lastSep = -1;
  for (DWORD i = 0; i < len; i++) {
    if (selfPath[i] == L'\\' || selfPath[i] == L'/') lastSep = (int)i;
  }
  if (lastSep <= 0) ExitProcess(2);

  for (int i = 0; i < lastSep; i++) selfDir[i] = selfPath[i];
  selfDir[lastSep] = 0;
  LPCWSTR selfExeName = selfPath + lastSep + 1;

  HANDLE hMutex = CreateMutexW(0, 0, L"Local\\CodexDashboardLauncherMutex");
  if (hMutex) WaitForSingleObject(hMutex, 120000);

  HANDLE hSelf = CreateFileW(selfPath, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, 0, OPEN_EXISTING, 0, 0);
  DWORD sfxMaj = 0, sfxMin = 0, sfxPat = 0;
  BOOL isSfx = (hSelf != INVALID_HANDLE_VALUE) && check_sfx_trailer(hSelf, crcTable, tr, &sfxMaj, &sfxMin, &sfxPat);

  if (isSfx) {
    resolve_local_appdata_install_root(installRoot);
    if (!installRoot[0]) wcopy(installRoot, selfDir);
  } else {
    wcopy(installRoot, selfDir);
  }

  DWORD instMaj = 0, instMin = 0, instPat = 0;
  BOOL found = resolve_active_or_fallback_installed(
    installRoot, selfExeName, fdata, pattern, bestDir, bestExe, candDir, candExe, cmdBuf,
    &instMaj, &instMin, &instPat
  );

  if (!isSfx && !found) {
    resolve_local_appdata_install_root(installRoot);
    if (installRoot[0]) {
      found = resolve_active_or_fallback_installed(
        installRoot, selfExeName, fdata, pattern, bestDir, bestExe, candDir, candExe, cmdBuf,
        &instMaj, &instMin, &instPat
      );
    }
  }

  if (isSfx) {
    BOOL needUnpack = (!found) || (cmp_semver(sfxMaj, sfxMin, sfxPat, instMaj, instMin, instPat) > 0);
    if (needUnpack) {
      splash_ui_state *ui = create_neobrutalist_splash(heap);
      unpack_sfx_to_install_root(hSelf, tr, crcTable, installRoot, heap, ui, candDir, candExe, scratch2);
      ensure_desktop_and_start_shortcuts(selfDir, installRoot, candDir, candExe);
      destroy_neobrutalist_splash(ui, heap);

      found = resolve_active_or_fallback_installed(
        installRoot, selfExeName, fdata, pattern, bestDir, bestExe, candDir, candExe, cmdBuf,
        &instMaj, &instMin, &instPat
      );
    } else {
      ensure_desktop_and_start_shortcuts(selfDir, installRoot, candDir, candExe);
    }
  }

  if (hSelf != INVALID_HANDLE_VALUE) CloseHandle(hSelf);
  if (hMutex) {
    ReleaseMutex(hMutex);
    CloseHandle(hMutex);
  }

  if (!found) {
    MessageBoxW(0, ERR_MISSING, APP_NAME, MB_OK | MB_ICONERROR);
    ExitProcess(1);
  }

  wcopy(candDir, installRoot);
  wappend(candDir, L"\\");
  wappend(candDir, DEFAULT_EXE);
  SetEnvironmentVariableW(L"CODEX_LAUNCHER_PATH", is_regular_file(candDir) ? candDir : selfPath);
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
  BOOL launched = CreateProcessW(bestExe, cmdBuf, 0, 0, 0, 0, 0, bestDir, si, pi);
  if (!launched) {
    MessageBoxW(0, ERR_MISSING, APP_NAME, MB_OK | MB_ICONERROR);
    ExitProcess(1);
  }

  CloseHandle(pi->hThread);
  CloseHandle(pi->hProcess);
  ExitProcess(0);
}
