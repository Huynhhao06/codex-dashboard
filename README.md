# Codex Dashboard Standalone

Dashboard đọc nhật ký Codex trên máy để vẽ biểu đồ, lọc yêu cầu và xuất JSON. Chọn một điểm trên biểu đồ để mở các yêu cầu trong khoảng đó. Trong tab Nhật ký, bấm chuột phải để xem chi tiết, chép mã, chọn hoặc xóa dòng. Dọn nhật ký chỉ ẩn dòng trong Dashboard trên máy này.

Ứng dụng đọc hồ sơ, gói và hạn mức qua Codex CLI đã cài trên máy. Số liệu biểu đồ phụ thuộc vào những gì Codex ghi trong nhật ký cục bộ. Nhật ký web và số dư ví máy chủ thuộc Dashboard trực tuyến.

Tải ZIP phù hợp từ GitHub Releases, giải nén rồi mở ứng dụng. Các bản độc lập được phát hành riêng trên GitHub. Gói macOS dành cho Apple Silicon và được ký ad hoc. Gói Windows dành cho x64.

Để chạy từ mã nguồn, dùng Node phù hợp với Electron Packager, chạy `npm ci --prefix App_cong_khai` rồi `npm run start:app`. Kiểm thử bằng `npm test`. Đóng gói bằng `npm run build:mac` trên macOS hoặc `npm run build:windows`.
