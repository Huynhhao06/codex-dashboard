# Quản lí token Codex

Ứng dụng quản lý ví token trên macOS và Windows. Người dùng mở ứng dụng, xem trạng thái Codex và mua token qua trình duyệt. Mã nguồn công khai dự kiến nằm trong thư mục này. [Giao thức và dữ liệu](PROTOCOL.md).

## Chạy và đóng gói cho người phát triển

Chạy `npm ci`, sau đó `npm start`. Kiểm tra bằng `npm test`. Đóng gói với `npm run build -- mac` (Apple Silicon) hoặc `npm run build -- windows` (x64). Thư mục dist chứa ứng dụng có thể mở trực tiếp. build.mjs chỉ sao chép các tệp trong danh sách cho phép sang một thư mục trống rồi đóng gói.

Cấu hình công khai của mỗi bản nằm trong release-config.json. siteOrigin là địa chỉ website ví. identity gồm provider, clientId công khai, deviceEndpoint, tokenEndpoint và verificationOrigin cho luồng OIDC Device Authorization. updateFeed gồm artifactOrigin và keys (bản đồ keyId sang khóa Ed25519 SPKI PEM công khai). Bản thử để trống hai cấu hình này. Khi phát hành cần cặp bộ cài được ký cho Windows/macOS cùng manifest đã ký; khóa ký riêng ở hệ thống phát hành.

Khi phát triển, CODEX_WALLET_DEV_ORIGIN có thể trỏ đến http://127.0.0.1:PORT. Bản đã đóng gói sử dụng origin từ cấu hình đi kèm. Quyền đăng nhập ví độc lập với phiên Codex trên máy. Bản local hiện đọc hồ sơ và hạn mức qua Codex, chưa tự sửa định tuyến chat.

Khi tạo repo công khai, lấy riêng nội dung thư mục này, bỏ node_modules và dist; các gói phân phối có thể đăng dưới dạng release. Mã máy chủ, cơ sở dữ liệu và lịch sử Git của dự án riêng không thuộc gói nguồn desktop.

Bản 0.2.1 dùng siteOrigin HTTPS của dịch vụ. Cờ `--local` chỉ dành cho kiểm thử trên máy. identity và updateFeed vẫn chưa được cấu hình: đăng nhập ví, tab nhà phát triển thực tế và cập nhật tự động chưa hoạt động trong gói này. Không thay thế connector/proxy đang chạy bằng app này cho đến khi hoàn tất tích hợp.


## Nhật ký cục bộ và giao diện

Bộ đọc `local-logs.cjs`, worker, cách tính khoảng thời gian, biểu đồ và phép tính hạn mức Codex đều nằm trong nguồn công khai của app. Chỉ số dư token của ví được lấy từ server. App không gửi nhật ký Codex lên server. Xem PROTOCOL.md để kiểm tra danh sách trường đọc, công thức cộng và giới hạn dữ liệu.

Giao diện dùng lại CSS Dashboard và bộ lịch trong `ui/pickers.js`, kèm bộ font Manrope hỗ trợ đầy đủ tiếng Việt (và DM Sans của theme) được đóng gói tại máy. Lịch có phím mũi tên, Escape và bộ chỉnh giờ/phút. Nút, hộp nhập, drawer và hiệu ứng tôn trọng thiết lập giảm chuyển động. Không tải font từ bên ngoài.


Bản 0.2.0 thêm `device-signer.cjs`, giữ khóa cũ qua cập nhật và không xoay khóa khi tệp lỗi. Cài đặt trình bày theo hàng nhãn/giá trị của web; nhật ký dùng chung thanh biểu đồ, bộ lọc, chọn cột và drawer. Phần mã công khai vẫn không chứa thuật toán relay trên server.

## 0.2.1

Chi tiết yêu cầu có Tóm tắt, Dữ liệu, Phản hồi và JSON, đọc theo khoảng log cục bộ; nội dung dài có Xem tiếp và xuất JSON đầy đủ. Thông tin xác thực được che trong phần hiển thị/xuất. Không suy diễn mã trạng thái HTTP từ log cục bộ. Tab nhà phát triển có tìm kiếm, phân trang, số dư chính xác, thiết bị, lần kết nối cuối, cộng token chống trùng và khóa tài khoản. Quyền được kiểm tra bằng API server; không lấy email Codex hay cờ local làm quyền quản trị.

Đọc/ghi Keychain dùng API bất đồng bộ của Electron 45; nếu hệ điều hành chờ xác nhận quyền, Dashboard vẫn phản hồi và không tạo khóa thay thế. Bản Mac ký ad-hoc chưa notarize có thể cần xác nhận Keychain lại sau cập nhật.

## 0.2.3

Thêm `proxy-connector.cjs`: khi mở ứng dụng, tự kiểm tra tiến trình Proxy cục bộ (`127.0.0.1:8787/health`) và `~/.codex/config.toml`; tự tải Node runtime `v22.23.5` và `connector.mjs` được đối chiếu mã băm SHA-256 trước khi chạy, đồng thời sao lưu mã hóa khóa thiết bị (`signing-key-v2`) bằng `safeStorage` hệ điều hành để tắt/bật Proxy hoặc cài lại ứng dụng không làm mất liên kết thiết bị.

## 0.2.4

Đổi tên hiển thị thành Quản lí token Codex và dùng ảnh logo do chủ dự án cung cấp. Giữ nguyên bundle ID, tên kho mã hóa và thư mục dữ liệu Codex Dashboard để các khóa ký/liên kết đã có tiếp tục được sử dụng. Ảnh gốc nằm trong assets/logo-original.png; ICNS/ICO được chuyển đổi trực tiếp từ ảnh, không tạo lại nội dung.

## 0.2.5

Tinh gọn giao diện theo yêu cầu: bỏ banner mua hàng trên cùng, nhãn trạng thái proxy ở Tổng quan, khối cấu hình/kích hoạt proxy, thông tin Codex lặp lại trong Cài đặt, mục Kết nối và bảo mật, mục Dữ liệu và kết nối. Giữ tự nối nền, xác thực, thông tin tài khoản trên Tổng quan, số dư, mua token trong Cài đặt và cập nhật.
