# Quản lí token Codex — Ứng dụng Quản lý Ví Token & Giao thức Minh bạch

Kho mã nguồn **công khai** của ứng dụng **Quản lí token Codex** (macOS & Windows) cùng giao diện web **Catalog / Nạp Token** (`1B = 10.000 ₫`).

Toàn bộ mã giao diện, bộ đọc thống kê nhật ký Codex cục bộ, logic đọc hạn mức từ tiến trình Codex chính thức trên máy, bộ tự kiểm tra/nối Proxy xác minh SHA-256, trình xác minh bản cập nhật ký số Ed25519 và giao thức HTTP trao đổi với máy chủ đều được công khai để người dùng tự kiểm chứng.

## Tải ứng dụng đã đóng gói (`v0.2.5`)

- **macOS (Apple Silicon `arm64`)**: [Tải từ GitHub Releases](https://github.com/Huynhhao06/codex-dashboard/releases/latest/download/Codex-Dashboard-mac-arm64.zip) · [Tải từ Website](https://codex.huynhhao.site/tai/mac)
- **Windows (`x64`)**: [Tải từ GitHub Releases](https://github.com/Huynhhao06/codex-dashboard/releases/latest/download/Codex-Dashboard-windows-x64.zip) · [Tải từ Website](https://codex.huynhhao.site/tai/windows)
- **Manifest & SHA-256**: [release.json](https://github.com/Huynhhao06/codex-dashboard/releases/latest/download/release.json)

---

## 1. Cấu trúc thư mục

```text
codex-dashboard/
├── App_cong_khai/                  # Ứng dụng Electron (macOS arm64 & Windows x64)
│   ├── PROTOCOL.md                 # Bảng dữ liệu gửi/nhận, công thức tính & giới hạn quyền riêng tư
│   ├── README.md                   # Hướng dẫn chạy, kiểm thử và đóng gói theo allowlist
│   ├── build.mjs                   # Đóng gói chỉ từ danh sách tệp công khai cho phép
│   ├── main.cjs / preload.cjs      # Tiến trình chính & cầu IPC giới hạn tên hàm
│   ├── proxy-connector.cjs         # Tự tải, xác minh SHA-256 & nối Proxy cục bộ + bảo toàn khóa ký
│   ├── local-logs.cjs              # Bộ đọc chỉ-thống-kê từ nhật ký JSONL Codex tại máy
│   ├── log-worker.cjs              # Worker đọc log ngoài luồng UI (không giữ nội dung chat)
│   ├── codex-profile.cjs           # Đọc email/gói/hạn mức qua stdio Codex CLI chính thức
│   ├── wallet.cjs                  # Giao thức OIDC Device Flow + khóa thiết bị Ed25519
│   ├── updates.cjs                 # Xác minh manifest cập nhật bằng khóa công khai Ed25519 + SHA-256
│   ├── release-config.json         # Cấu hình mặc định cho bản thử local
│   ├── release-config.example.json # Mẫu cấu hình công khai khi phát hành (chỉ chứa khóa CÔNG KHAI)
│   ├── ui/                         # Giao diện Dashboard, Nhật ký, Thiết bị, Quản trị & Lịch UTC+7
│   └── test/                       # Kiểm thử đơn vị với dữ liệu giả lập
├── Giao_Diện/
│   ├── *.css, *.ttf, *-OFL.txt     # Bộ token giao diện Neobrutalism & font tiếng Việt đóng gói sẵn
│   ├── neobrutalism-design/        # Chuẩn thiết kế & tham chiếu component Neobrutalism
│   └── web-token-v2/               # Trang Catalog (/) & Thanh toán nạp B token (/mua-token)
│       ├── catalog.html / .js
│       ├── index.html / checkout.js / checkout.css
│       ├── site.mjs                # Máy chủ tĩnh công khai (chuyển tiếp /api/v2/* sang WALLET_API_ORIGIN)
│       └── test/                   # Kiểm thử giao diện & hợp đồng API với dữ liệu giả
└── package.json
```

---

## 2. Sơ đồ luồng dữ liệu & ranh giới quyền riêng tư

```mermaid
sequenceDiagram
    participant C as Tiến trình Codex trên máy
    participant A as App Codex Dashboard (Local)
    participant B as Trình duyệt hệ thống
    participant S as Máy chủ Ví Token V2 (/api/v2/*)

    A->>C: stdio: initialize, account/read, account/rateLimits/read
    C-->>A: Email, gói, % hạn mức 5h & 1 tuần (chỉ hiển thị tại máy)
    A->>A: Đọc thống kê token từ $CODEX_HOME/sessions/*.jsonl (không giữ nội dung chat, không gửi server)
    A->>B: Mở OAuth Device Flow (khi liên kết tài khoản ví)
    B->>S: Xác thực danh tính nhà cung cấp ví
    A->>S: POST /api/v2/auth/exchange + /devices/challenge + /devices/register (khóa công khai Ed25519, mã TB-...)
    S-->>A: Phiên thiết bị & số dư token có thẩm quyền từ server
    A->>B: Mở /mua-token?device=TB-... (1B = 10.000 ₫)
    B->>S: POST /api/v2/orders -> QR chuyển khoản (hiệu lực 5 phút, cookie HttpOnly v2_receipt)
    S-->>A: GET /api/v2/account/me -> Cập nhật số dư ví chung của tài khoản
```

### Cam kết minh bạch
- **Không đọc `auth.json` hoặc cookie trình duyệt để tải phiên ChatGPT lên server.**
- **Không tải nội dung đoạn chat hay nhật ký Codex cục bộ lên server:** biểu đồ và bảng nhật ký trong app được đọc và cộng hoàn toàn tại máy; số liệu log cục bộ **không** dùng làm căn cứ ghi nợ ví.
- **Số dư có thẩm quyền nằm trên server:** chỉ bán theo đơn vị `B` token (`1B = 1.000.000.000 token = 10.000 ₫`), không bán key rời hay gói theo giờ/ngày. Một tài khoản có thể liên kết nhiều thiết bị dùng chung một số dư.
- **Quyền quản trị do server quyết định:** giao diện quản trị nằm công khai trong mã nguồn, mọi thao tác `/api/v2/admin/*` đều do máy chủ xác thực phiên thiết bị và danh sách quyền.
- **Chỉ chứa khóa công khai:** app chỉ ghim khóa công khai Ed25519 để kiểm tra chữ ký bản cập nhật; khóa ký riêng và bí mật vận hành tuyệt đối không nằm trong repo này.

Chi tiết giao thức và công thức tính xem tại [App_cong_khai/PROTOCOL.md](App_cong_khai/PROTOCOL.md).

---

## 3. Kiểm thử & chạy cục bộ

```bash
# Cài đặt phụ thuộc cho ứng dụng Electron (lần đầu)
npm --prefix App_cong_khai ci

# Chạy toàn bộ bộ kiểm thử công khai (dữ liệu giả lập, không cần kết nối ngoài)
npm test

# Mở giao diện web Catalog & Nạp token cục bộ (mặc định fail-closed 503 nếu chưa trỏ WALLET_API_ORIGIN)
WALLET_API_ORIGIN=http://127.0.0.1:8788 npm run start:web

# Mở ứng dụng Electron ở chế độ phát triển
CODEX_WALLET_DEV_ORIGIN=http://127.0.0.1:18787 npm run start:app
```

> **Lưu ý về trạng thái gói đóng gói thử (`--local`):**
> Bản đóng gói macOS (Apple Silicon) đã chạy kiểm thử cục bộ; bản đóng gói Windows (x64) được tạo chéo để kiểm tra cấu trúc gói, **chưa kiểm thử trên máy Windows thật** và cấu hình `release-config.json` hiện để trống nhà cung cấp đăng nhập / nguồn auto-update production.
