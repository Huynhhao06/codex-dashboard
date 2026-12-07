# Codex Dashboard

Ứng dụng quản lý ví token trên macOS và Windows. Người dùng mở ứng dụng, xem trạng thái Codex và mua token qua trình duyệt. Mã nguồn công khai dự kiến nằm trong thư mục này. [Giao thức và dữ liệu](PROTOCOL.md).

## Chạy và đóng gói cho người phát triển

Chạy `npm ci`, sau đó `npm start`. Kiểm tra bằng `npm test`. Đóng gói với `npm run build -- mac` (Apple Silicon) hoặc `npm run build -- windows` (x64). Thư mục dist chứa ứng dụng có thể mở trực tiếp. build.mjs chỉ sao chép các tệp trong danh sách cho phép sang một thư mục trống rồi đóng gói.

Cấu hình công khai của mỗi bản nằm trong release-config.json. siteOrigin là địa chỉ website ví. identity gồm provider, clientId công khai, deviceEndpoint, tokenEndpoint và verificationOrigin cho luồng OIDC Device Authorization. updateFeed gồm artifactOrigin và keys (bản đồ keyId sang khóa Ed25519 SPKI PEM công khai). Bản thử để trống hai cấu hình này. Khi phát hành cần cặp bộ cài được ký cho Windows/macOS cùng manifest đã ký; khóa ký riêng ở hệ thống phát hành.

Khi phát triển, CODEX_WALLET_DEV_ORIGIN có thể trỏ đến http://127.0.0.1:PORT. Bản đã đóng gói sử dụng origin từ cấu hình đi kèm. Quyền đăng nhập ví độc lập với phiên Codex trên máy. Bản local hiện đọc hồ sơ và hạn mức qua Codex, chưa tự sửa định tuyến chat.

Khi tạo repo công khai, lấy riêng nội dung thư mục này, bỏ node_modules và dist; các gói phân phối có thể đăng dưới dạng release. Mã máy chủ, cơ sở dữ liệu và lịch sử Git của dự án riêng không thuộc gói nguồn desktop.

Hai gói thử của lượt này dùng cờ `--local`: nút Mua mở website thử trên chính máy tại http://127.0.0.1:18787. Bản phát hành cho khách dùng siteOrigin HTTPS của dịch vụ.


## Nhật ký cục bộ và giao diện

Bộ đọc `local-logs.cjs`, worker, cách tính khoảng thời gian, biểu đồ và phép tính hạn mức Codex đều nằm trong nguồn công khai của app. Chỉ số dư token của ví được lấy từ server. App không gửi nhật ký Codex lên server. Xem PROTOCOL.md để kiểm tra danh sách trường đọc, công thức cộng và giới hạn dữ liệu.

Giao diện dùng lại CSS Dashboard và bộ lịch trong `ui/pickers.js`, kèm bộ font Manrope hỗ trợ đầy đủ tiếng Việt (và DM Sans của theme) được đóng gói tại máy. Lịch có phím mũi tên, Escape và bộ chỉnh giờ/phút. Nút, hộp nhập, drawer và hiệu ứng tôn trọng thiết lập giảm chuyển động. Không tải font từ bên ngoài.
