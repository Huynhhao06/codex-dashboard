# App desktop gửi và nhận gì?

| Khi nào | Đích | Dữ liệu |
| --- | --- | --- |
| Mở app hoặc bấm Kiểm tra kết nối | Tiến trình Codex chính thức trên máy, qua stdio | `initialize`, `account/read` với `refreshToken:false`, `account/rateLimits/read`, `config/read` với `includeLayers:false`. App lấy email, gói, hai phần trăm hạn mức để hiển thị tại máy. |
| Bấm Liên kết tài khoản | Nhà cung cấp danh tính của ví đã cấu hình trong bản phát hành | OAuth Device Authorization. Người dùng xác nhận bằng trình duyệt. App đổi ID token của **dịch vụ ví** lấy phiên ví. Email hiển thị từ Codex không xác thực ví. |
| Đăng ký máy | `/api/v2/auth/exchange`, `/api/v2/devices/challenge`, `/api/v2/devices/register` | Chứng thực nhà cung cấp ví, mã nhận tiền TB ngẫu nhiên, khóa công khai Ed25519, chữ ký cho nonce và tài khoản. |
| Mở lại app | `/api/v2/devices/session`, `/api/v2/account/me` | Chứng minh quyền giữ khóa thiết bị. Trả về số dư và thiết bị. Số dư tính theo token nguyên. |
| Mở quản trị | `/api/v2/admin/accounts`, `/api/v2/admin/credit`, `/api/v2/admin/ban` | Phiên ví của thiết bị, bộ lọc hoặc thao tác cụ thể. Máy chủ quyết định quyền. Cộng token dùng mã thao tác để chống cộng hai lần. |
| Mua token | Trình duyệt hệ thống, trang `/mua-token` | App điền mã TB đã xác minh. Người mua kiểm tra mã và số B. Máy chủ đối soát trước khi cộng vào ví chung của tài khoản. |
| Cập nhật | `/api/v2/updates/latest` và máy chủ phát hành cố định | Gửi nền tảng, kiến trúc, phiên bản và kênh. Xác minh Ed25519 bằng khóa phát hành ghim sẵn trong app, kiểm tra kích thước và SHA-256 trước khi giải nén gói ZIP; helper chỉ thay chính ứng dụng sau khi tiến trình thoát, không chạy lệnh do server gửi. |

Khóa riêng của thiết bị được mã hóa qua Electron safeStorage (Keychain trên macOS, DPAPI trên Windows). Phiên ví nằm trong bộ nhớ tiến trình chính. Trang giao diện chỉ dùng các lời gọi có tên trong preload. Nhật ký xuất từ app chứa số liệu yêu cầu cục bộ và lịch sử trạng thái kết nối Codex.

Bản này không mở auth.json hay cookie trình duyệt. Bộ đọc truy cập các tệp JSONL của Codex, vốn có thể chứa nội dung chat, nhưng chỉ giữ các trường thống kê cho phép; không chuyển nội dung chat sang giao diện, tệp xuất hoặc máy chủ. Nó không chuyển phiên ChatGPT lên máy chủ, không quét serial phần cứng và không cài dịch vụ chạy ngầm. Đóng ứng dụng sẽ dừng việc kiểm tra định kỳ. Từ 0.2.6, kiểm tra cập nhật sau khi mở 3 giây, mỗi 15–16 phút và khi máy thức dậy. Bản đã xác minh được tự cài khi thoát app hoặc qua nút Cập nhật và mở lại; giữ nguyên dữ liệu và khóa thiết bị. App Translocation/thư mục không ghi được phải được xử lý trước. Bản cũ đến 0.2.5 cần nâng cấp nền một lần.

Mã TB là địa chỉ nhận token. Người biết mã có thể nạp, không thể đăng nhập chỉ bằng mã này. Ví, giao dịch và trạng thái khóa thuộc tài khoản đã xác minh trên máy chủ. Mã public có thể bị sao chép hoặc một bản app khác có thể tự tạo cặp khóa mới. Danh tính mới hoàn toàn vẫn là giới hạn của cơ chế chống tạo lại tài khoản.


## Nhật ký và biểu đồ chạy tại máy

- `local-logs.cjs` đọc `$CODEX_HOME/sessions` và `$CODEX_HOME/archived_sessions`; mặc định là `~/.codex`. Không sửa hoặc xóa log. Không đi theo liên kết tượng trưng bên trong cây log.
- `log-worker.cjs` chạy bộ đọc ngoài luồng giao diện. Đọc lần đầu toàn bộ tệp, sau đó chỉ đọc phần được ghi thêm; giữ lại dòng cuối còn dở và đọc lại khi tệp bị thay thế/cắt ngắn.
- Chỉ giữ thời gian, mã response/turn, model, mức suy luận, input/output/reasoning/cache/total. Không giữ prompt, câu trả lời, công cụ, đường dẫn project, chỉ dẫn hệ thống hay token đăng nhập.
- Ưu tiên `token_usage_record`, khử trùng bằng response ID kể cả tệp sao chép. Với turn chỉ có định dạng cũ, lấy chênh lệch `token_count`; không cộng lại tổng kế thừa từ lịch sử phiên.
- Biểu đồ chia khoảng chọn thành 60 ô bằng nhau, cộng total vào ô theo thời điểm. Ngày được tính theo UTC+7. Bảng cộng các cột độc lập: suy luận thuộc output, cache thuộc input, không cộng hai lần vào total. Trường không được ghi là `—`, không tự đoán bằng 0. Không suy ra tốc độ khi thiếu thời gian sinh token.
- Nhật ký phân trang 100 dòng; xuất JSON chứa toàn bộ phép chiếu thống kê, không bị giới hạn theo trang. Các số liệu này có thể bao gồm nhiều tài khoản Codex từng dùng chung thư mục log. Chúng phản ánh log trên máy, không chứng thực mức tiêu thụ thực của nhà cung cấp và không dùng để ghi nợ ví.
- IPC `localLogs({from,to,search,offset})` chỉ nhận bộ lọc, không nhận đường dẫn hoặc lệnh. Không gọi API mạng trong bộ đọc. `ui/desktop.js` tính khoảng thời gian và vẽ biểu đồ; `codex-profile.cjs` tính phần trăm hạn mức còn lại từ dữ liệu Codex chính thức trên máy. Tất cả các tệp này thuộc gói nguồn công khai.
- Số **token còn lại** lấy từ `account/me` trên server; nếu chưa có dữ liệu thì hiển thị `—`, không lấy số local thay thế. Các API tài khoản, quản trị, thanh toán và cập nhật vẫn hoạt động riêng như bảng trên. Dịch vụ xử lý riêng và dữ liệu server không nằm trong gói app.


## Bản 0.2.0: khóa ký bền vững và bố cục Dashboard

`device-signer.cjs` tạo cặp Ed25519 một lần khi app khởi tạo, lưu trong `wallet-v2.enc` được mã hóa qua Electron safeStorage. Khóa đã tồn tại được kiểm tra và dùng lại; tệp lỗi/không giải mã được không bị ghi đè hay âm thầm tạo danh tính khác. Khóa mới chưa liên kết không được coi là tài khoản đã xác minh. Cấp phiên vẫn đòi hỏi challenge dùng một lần và chữ ký được server chấp nhận. Không có serial/MAC hoặc token đăng nhập Codex trong bằng chứng.

Giao diện chỉ nhận mã thiết bị, cấu hình hiển thị, trạng thái kết nối và fingerprint SHA-256 của khóa công khai. Khóa riêng không đưa qua IPC. Đây là khóa phần mềm được hệ điều hành mã hóa, chưa phải khóa không xuất được trong TPM/Secure Enclave, và không cung cấp attestation phần cứng. Sao chép được khóa riêng vẫn có thể sao chép danh tính.

Tổng quan hiển thị tổng token từ log trên máy theo vị trí tương ứng của Dashboard web. Số token còn lại của ví nằm trong Cài đặt, chỉ nhận từ server. Mã nhận tiền TB của máy mới chưa đăng ký chỉ là định danh cục bộ; phải liên kết tài khoản trước khi server chấp nhận nạp tiền vào mã đó.

## Bản 0.2.2: tự động kiểm tra, thiết lập và nối Proxy cục bộ

`proxy-connector.cjs` kiểm tra tiến trình cầu nối cục bộ `127.0.0.1:8787` và cấu hình `~/.codex/config.toml` ngay khi mở ứng dụng:

- Khi chế độ tự nối đang bật, ứng dụng tải metadata SHA-256 từ `/api/download/bootstrap`, xác minh mã băm SHA-256 của runtime Node `v22.23.5` chính thức và `connector.mjs` trước khi lưu vào `~/.huynhhao-server`, đồng thời sao lưu cấu hình `~/.codex/config.toml` gốc.
- Khi chưa liên kết mã dịch vụ hoặc chưa đăng nhập Dashboard web, tiến trình cục bộ tự động chuyển tiếp trực tiếp tới ChatGPT/OpenAI để Codex không bao giờ đứt mạng. Người dùng có thể nhập mã dịch vụ trực tiếp trong mục Cài đặt hoặc bấm **Liên kết trên Web** để kích hoạt HuynhHao Server.
- Khóa ký thiết bị (`signing-key-v2`) và trạng thái phiên được sao lưu mã hóa trong `proxy-vault.enc` qua Electron `safeStorage` (macOS Keychain / Windows DPAPI). Khi bấm **Tắt Proxy** hoặc cài đặt lại ứng dụng, `config.toml` gốc được khôi phục nguyên vẹn và khóa thiết bị vẫn được giữ lại để không mất liên kết tài khoản trên máy chủ.


## Gỡ ứng dụng (0.2.7)

IPC `uninstall()` chỉ chấp nhận từ cửa sổ app chính, luôn có hộp xác nhận gỡ/xóa khóa. Khôi phục cấu hình trước khi dừng proxy; nếu dừng tiến trình thất bại thì giữ ứng dụng và khóa để thử lại. Helper tĩnh đã đóng gói đợi app thoát trước khi xóa các đường dẫn riêng đã kiểm tra. Không gửi log hoặc khóa lên mạng khi gỡ, không sửa số dư server, không xóa auth.json/nhật ký Codex và không xóa DPAPI master key của Windows. Nhấp Gỡ ứng dụng trong app/menu macOS hoặc Windows Installed apps mới kích hoạt luồng này; kéo thẳng vào Thùng rác không có hook dọn dẹp.


## 0.2.8

SSE `/api/v2/updates/events` chỉ truyền revision công khai. Mỗi thông báo dẫn tới xác minh manifest hiện có; không có lệnh shell trong dữ liệu server. Sau thông báo bản mới hợp lệ, IPC nghiệp vụ bị chặn cho đến khi cập nhật; người dùng vẫn được thoát hoặc gỡ app. Kho yêu cầu cập nhật giữ manifest có chữ ký, không chứa token tài khoản. File update-reconnect.json chỉ lưu version và lựa chọn tự nối trước đó. Helper macOS dùng bookmark riêng của app; chỉ phục hồi bundle từ Thùng rác để hỏi Huỷ/Tôi đồng tính, không tự xóa khi chưa xác nhận. Mã helper và giao thức đều công khai.

## 0.2.9

Bộ đọc hồ sơ chỉ chiếu service_tier từ config/read thành tốc độ hiển thị: fast/priority = x1.5, mặc định = x1; lỗi hoặc tier lạ = chưa có dữ liệu. Cấu hình đầy đủ không được đưa sang renderer hay gửi lên server. Hai nhóm biểu đồ là kết quả tường minh, không suy đoán thành công từ số token. Nội dung phiên bản lấy từ release-notes.json đi kèm gói đã ký.

## 0.2.10

localLogs nhận thêm selectionFrom/selectionTo (mili giây) để lọc nhật ký theo ô biểu đồ được chọn, dùng khoảng nửa mở [từ, đến). Số liệu toàn biểu đồ và tổng token không đổi vì lọc này. Đây là xử lý local, không gửi dữ liệu mới lên máy chủ.

## Nhật ký 0.2.11

Khi có phiên Dashboard của ứng dụng, biểu đồ và bảng đọc cùng API `/api/overview` và cùng nguồn đầu tiên trong `/api/me` như website. Bộ lọc thời gian, kết quả, cụm tìm kiếm và số trang được gửi đến máy chủ Dashboard. Phiên Dashboard chỉ được dùng trong tiến trình chính. App tiếp tục đọc log Codex tại máy cho thống kê token và dùng nhật ký cục bộ khi chưa có phiên Dashboard. Khi máy chủ trả lỗi, app hiển thị lỗi tải dữ liệu.

Dọn nhật ký lưu mã yêu cầu đã xóa khỏi danh sách trong `journal-view.sqlite` của app, theo tài khoản và nguồn. Xóa từng dòng và dọn cả khoảng đều cần xác nhận. Việc dọn không xóa lịch sử hội thoại, mẫu thống kê trên máy chủ hoặc số dư ví. Biểu đồ vẫn phản ánh lịch sử yêu cầu thực tế. Số đếm trên màn hình được rút gọn, có số nguyên đầy đủ khi rê chuột.
