# Quản lí token Codex

Ứng dụng quản lý ví token trên macOS và Windows. Người dùng mở ứng dụng, xem trạng thái Codex và mua token qua trình duyệt. Mã nguồn công khai dự kiến nằm trong thư mục này. [Giao thức và dữ liệu](PROTOCOL.md).

## Chạy và đóng gói cho người phát triển

Chạy `npm ci`, sau đó `npm start`. Kiểm tra bằng `npm test`. Đóng gói với `npm run build -- mac` (Apple Silicon) hoặc `npm run build -- windows` (x64). Thư mục dist chứa ứng dụng có thể mở trực tiếp. build.mjs chỉ sao chép các tệp trong danh sách cho phép sang một thư mục trống rồi đóng gói.

Cấu hình công khai của mỗi bản nằm trong release-config.json. siteOrigin là địa chỉ website ví. identity gồm provider, clientId công khai, deviceEndpoint, tokenEndpoint và verificationOrigin cho luồng OIDC Device Authorization. updateFeed gồm artifactOrigin và keys (bản đồ keyId sang khóa Ed25519 SPKI PEM công khai). Bản 0.2.6 bật updateFeed có chữ ký; identity ví V2 vẫn chưa cấu hình. Khi phát hành cần cặp bộ cài được ký cho Windows/macOS cùng manifest đã ký; khóa ký riêng ở hệ thống phát hành.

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

## 0.2.6: cập nhật tự động toàn bộ người dùng

Ứng dụng kiểm tra bản phát hành sau khi mở 3 giây, mỗi 15–16 phút và khi máy thức dậy. Nó tải nền gói ZIP đúng hệ điều hành/kiến trúc, xác minh Ed25519 và SHA-256, sau đó thay app khi người dùng **thoát ứng dụng**. Nút **Cập nhật và mở lại** áp dụng ngay khi người dùng chủ động chọn. Trên Mac, đóng cửa sổ không phải thoát app; dùng menu Thoát hoặc Cmd+Q.

Không sửa thư mục dữ liệu, số dư hay khóa thiết bị. Lỗi mạng sẽ thử lại; gói sai chữ ký/băm bị từ chối. Nếu thay tệp thất bại, helper khôi phục bản cũ; không cam kết tự rollback khi bản mới đã mở nhưng gặp lỗi nghiệp vụ. Bản sao cũ được dọn khi phiên bản mới mở thành công. App cần nằm trên ổ ghi được; macOS App Translocation yêu cầu di chuyển app ra Applications (hoặc ~/Applications) trước. Bản Mac ký ad-hoc chưa notarize; Windows chưa ký Authenticode và chưa kiểm thử trực tiếp trên Windows.

**Các bản đến 0.2.5 chưa có nguồn tự cập nhật nên phải tải/cài 0.2.6 một lần.** Không thể kích hoạt từ server cho mã updater không tồn tại trong bản cũ. Từ 0.2.6, phát hành manifest mới trên server sẽ đến mọi app tương thích đang chạy/có mạng; máy offline nhận khi kết nối lại. Không cần lệnh terminal phía khách hàng.

Phát hành: build hai nền tảng, tạo ZIP với một thư mục/app gốc, chạy `CODEX_RELEASE_PRIVATE_KEY=/duong-dan-ngoai-repo/key.pem node App_cong_khai/scripts/sign-update.cjs`. `dist/updates.json` chỉ chứa chữ ký và khóa công khai nằm trong app. Khóa riêng không đưa lên Git, server hoặc gói cài. Công cụ `Quản_trị/publish-desktop-release.mjs` trong repo riêng xác minh và kích hoạt toàn cục. Quy trình chi tiết nằm trong tài liệu phát hành repo riêng.

## 0.2.7: menu, chú thích lỗi và gỡ ứng dụng

Menu Tổng quan thu gọn dùng đúng inset, viền 2px, bóng/độ lún 4px và focus của skill Neobrutalism. Biểu đồ: xanh là token local, dấu cam là số sự kiện lỗi tường minh (error/response.failed/response_failed/turn_failed/task_failed). Các dấu không dùng trục token, có số lỗi trong tooltip và mô tả truy cập; không coi hủy tác vụ hoặc dòng tool chứa chữ error là lỗi yêu cầu.

**Gỡ sạch:** Cài đặt → Gỡ ứng dụng trên cả hai nền tảng; menu ứng dụng macOS cũng có Gỡ ứng dụng. Windows đăng ký vào Settings → Apps → Installed apps trong phạm vi người dùng, gọi cùng luồng xác nhận. Bước gỡ khôi phục các trường định tuyến do app sở hữu trong config.toml (giữ chỉnh sửa model/project về sau), dừng launch agent/daemon và bỏ startup, sau khi app thoát mới xóa kho wallet-v2.enc/proxy-vault.enc, khóa connector, mục Safe Storage riêng của app trên macOS hoặc CNG riêng trên Windows, rồi xóa app. Nhật ký, auth.json của Codex và dữ liệu/số dư trên server không bị xóa. Gỡ hoạt động offline và không thực thi mã tải mới từ server. Cài lại có thể cần xác thực lại thiết bị vì khóa ký đã bị xóa.

**Giới hạn cần nói rõ:** Kéo .app vào Thùng rác trên macOS hoặc xóa trực tiếp thư mục ZIP trên Windows không gọi uninstaller; muốn khôi phục proxy và xóa khóa, phải dùng luồng Gỡ ứng dụng ở trên trước. Không cài trình theo dõi xóa app chạy nền. macOS kiểm thử bằng dữ liệu giả lập và helper thật, lệnh Keychain được thay bằng stub để không xóa khóa người dùng đang làm việc. Windows chưa kiểm thử trực tiếp trên Windows; không tuyên bố đã xác minh native cho nền tảng này.

## 0.2.8: hỗ trợ, biểu đồ theo web, gỡ qua Thùng rác và cập nhật bắt buộc

Số dư ghi Vô Hạn chỉ khi server trả quota:null rõ ràng; null do lỗi mạng vẫn là chưa có dữ liệu. Tab Thiết bị được thay bằng Hỗ trợ với hai liên kết Zalo đã cấu hình. Biểu đồ dùng hình sóng dồn lớp và legend Thành công/Lỗi/Chưa rõ cùng màu bản web (#5294ff/#facc00/#b7bac4); thống kê yêu cầu từ log local, không suy đoán thành công từ sự tồn tại của token. Kết quả tường minh gắn response hoặc lượt gần nhất; phần thiếu kết quả được phân loại Chưa rõ.

Trên macOS, native/trash-monitor.m dùng bookmark của riêng bundle app, chạy bằng LaunchAgent site.huynhhao.codex.trash-monitor. Helper nằm trong userData/maintenance, kiểm tra khi Thùng rác thay đổi hoặc mỗi 10 giây. Khi app được kéo vào Thùng rác, helper đưa nó về đúng vị trí cũ rồi mở app với --uninstall để hiển thị xác nhận. Huỷ giữ app; Tôi đồng tính chạy gỡ sạch. Di chuyển bình thường chỉ cập nhật bookmark, không hỏi xoá. Nếu có app mới ở vị trí cũ thì không ghi đè. Gỡ sạch cũng dừng/xóa LaunchAgent này. Helper không quét tài khoản, không gửi dữ liệu mạng và không thực thi lệnh từ server. Cần mở bản 0.2.8 ít nhất một lần để đăng ký; nếu đã xóa vĩnh viễn app trước khi helper xử lý hoặc hệ điều hành chặn quyền truy cập thì không thể phục hồi bundle để mở xác nhận. Windows tiếp tục dùng Installed apps với cùng câu hỏi; việc xóa thư mục portable trực tiếp không gọi uninstaller.

Từ 0.2.8, app nghe /api/v2/updates/events (SSE). Thông báo chỉ kích hoạt tải lại manifest; chỉ chữ ký Ed25519 đã ghim mới được phép khóa phiên bản và áp dụng bản mới. Khi có bản cao hơn đã xác minh, main process khóa các IPC nghiệp vụ, tạm ngắt proxy/khôi phục định tuyến Codex, hiện popup, tải/xác minh gói rồi tự cài và mở lại sau 7 giây. Huỷ đóng bản cũ; Tôi đồng tính áp dụng ngay khi gói sẵn sàng. Lỗi tải thì thử lại; yêu cầu cập nhật được lưu có chữ ký để mở offline không bỏ qua được trạng thái bắt buộc đã biết. Bản mới khôi phục chế độ tự nối trước đó. SSE không thể báo cho máy offline và cơ chế này không phải attestation chống app đã sửa mã nguồn. Bản <=0.2.7 phải nhận lần nâng cấp này bằng updater cũ trước khi có khả năng popup/bắt buộc. Không thêm metadata vào manifest làm hỏng tương thích chữ ký của client cũ.

## 0.2.9

Biểu đồ chỉ vẽ hai nhóm có kết quả xác nhận: Thành công và Lỗi; bản ghi thiếu kết quả vẫn được giữ trong nhật ký và không được tự coi là thành công. Hiệu ứng vẽ chỉ chạy khi vào tab, không chạy lại do polling, đổi khoảng hoặc resize. Tốc độ x1/x1.5 phản ánh service_tier đọc qua config/read của Codex, không phải phép đo token/giây.

Bấm nền tối đóng chi tiết yêu cầu; bỏ nhãn Nhật ký cục bộ và dùng phông sans cho nhãn, monospace cho giá trị thông tin. Cài đặt chỉ hiển thị phiên bản đang cài và changelog được đóng gói cùng app, không có nút kiểm tra cập nhật. Khi nhận bản mới đã xác minh chữ ký, popup khóa giao diện và main process khóa IPC; Huỷ thoát bản cũ, Tôi đồng tính cập nhật ngay khi gói sẵn sàng.

## 0.2.10

Biểu đồ lấy lại nét đứt tại tâm cột, tooltip UTC+7 và bấm chọn thời điểm để mở nhật ký như web. Khoảng chọn được giữ cố định qua polling, lọc và phân trang; Bỏ chọn hoặc về Tổng quan khôi phục khoảng hiện tại. Chỉ hiển thị hai loại kết quả như 0.2.9. Xóa dòng Token đã dùng trong Cài đặt, giữ nguyên sổ số dư trên server. Hover giữ vị trí/bóng nút; chỉ nhấn mới lún. Thông báo góc dùng cùng cơ chế với web: tối đa ba, chống trùng, dừng hẹn giờ khi focus/hover, lỗi cần đóng chủ động, hỗ trợ dialog và giảm chuyển động. Thông báo phiên bản dùng nguyên văn chủ dự án duyệt trong release-notes.json; quy tắc văn phong ở COMMUNICATION.md.
