# Tra từng trang tài liệu

Đã đối chiếu 70 trang trong sidebar đang phát hành với [mã nguồn tại commit cố định](https://github.com/ekmas/neobrutalism-components/commit/d9bc68914485a1d7761c7c48a7d10c23844e8468). Bộ tra cứu nối đến 339 tệp mã riêng biệt, gồm implementation và ví dụ. [Phạm vi kiểm tra](coverage.json)

Chọn trang cần dùng để xem quyết định áp dụng, các mục tài liệu, mã được nhúng và dependency registry nếu có. Mã gốc đi kèm giấy phép MIT.

## Getting started

- [Introduction](pages/docs.md) · Chọn component theo hành vi, rồi đọc ví dụ và primitive gốc.
- [Changelog](pages/changelog.md) · Tra theo mốc thay đổi trước khi sửa code cũ.
- [Figma](pages/figma.md) · So với file thiết kế gốc để đánh giá spacing và trạng thái, đồng thời đọc code đang phát hành để giải quyết sai lệch giữa file thiết kế và primitive.
- [Installation](pages/installation.md) · React mới dùng registry shadcn/Base UI, còn ứng dụng cũ phải xem diff trước khi import.
- [Migrating to Base UI](pages/migrating-to-base-ui.md) · Lập danh sách primitive Radix, chuyển asChild thành render, đổi selector từ data-state sang trạng thái thực tế và rà popup props.

## Components

- [Accordion](pages/accordion.md) · Dùng nhiều nhóm nội dung có tiêu đề.
- [Alert](pages/alert.md) · Dùng cho thông báo nằm trong luồng đọc.
- [Alert Dialog](pages/alert-dialog.md) · Dùng khi hành động bắt buộc xác nhận.
- [Attachment](pages/attachment.md) · Với danh sách tệp người dùng, giữ tên, loại và trạng thái tải.
- [Avatar](pages/avatar.md) · Dùng ảnh có nguồn và chữ viết tắt fallback.
- [Badge](pages/badge.md) · Nhãn ngắn, viền đen 2 px, không có bóng riêng.
- [Breadcrumb](pages/breadcrumb.md) · Link cho các cấp trước, trang hiện tại có ngữ nghĩa current.
- [Bubble](pages/bubble.md) · Chọn biến thể theo vai trò tin nhắn.
- [Button](pages/button.md) · Default và Neutral có bóng 4 px, khi hover dịch đúng 4 px làm mất bóng.
- [Button Group](pages/button-group.md) · Nối các cạnh trong, giữ radius ở hai đầu.
- [Calendar](pages/calendar.md) · Ngày chọn, hôm nay, ngoài tháng và không khả dụng cần phân biệt.
- [Card](pages/card.md) · CardHeader, CardContent và CardFooter dùng chung --card-spacing.
- [Carousel](pages/carousel.md) · Kiểm tra điều khiển trước và sau theo chiều vuốt.
- [Chart](pages/chart.md) · Dùng ChartContainer, ChartConfig và token chart-1 đến chart-5 theo nhãn series.
- [Checkbox](pages/checkbox.md) · Dùng cho chọn nhiều hoặc chọn hàng.
- [Collapsible](pages/collapsible.md) · Dùng cho một khối thông tin phụ có thể gập.
- [Combobox](pages/combobox.md) · Dùng khi cần tìm trong danh sách lớn hoặc chọn nhiều.
- [Command](pages/command.md) · Dùng cho tìm lệnh và điều hướng qua bàn phím.
- [Context Menu](pages/context-menu.md) · Dành cho thao tác ngữ cảnh chuột phải, keyboard Menu và Shift+F10.
- [Data Table](pages/data-table.md) · Kết hợp Table và TanStack v9.
- [Date Picker](pages/date-picker.md) · Popup ngày dùng Calendar.
- [Dialog](pages/dialog.md) · Hiển thị overlay có tên và mô tả truy cập được.
- [Direction](pages/direction.md) · Dùng provider cho hướng LTR hoặc RTL khi sản phẩm đa hướng.
- [Drawer](pages/drawer.md) · Drawer Base UI, chọn hướng và snap point theo không gian.
- [Dropdown Menu](pages/dropdown-menu.md) · Dùng cho hành động hoặc tuỳ chọn hiển thị.
- [Empty](pages/empty.md) · Cho biết không có dữ liệu hay không khớp bộ lọc.
- [Field](pages/field.md) · Title, label, control, description và error cần đúng liên kết.
- [Form](pages/form.md) · Dùng Field và trạng thái gửi/lỗi rõ ràng.
- [Hover Card](pages/hover-card.md) · Mở nội dung xem nhanh, giữ focus trigger và chỉ chứa thông tin có thể truy cập theo cách khác.
- [Image Card](pages/image-card.md) · Khung ảnh có mục đích, giữ ratio, alt và caption khi cần.
- [Input](pages/input.md) · Gốc cao 40 px, mặt trắng, viền 2 px, focus ring đen tách khỏi viền.
- [Input Group](pages/input-group.md) · Control và các addon cùng nằm trong một viền.
- [Input OTP](pages/input-otp.md) · Mỗi slot có trạng thái focus và disabled.
- [Item](pages/item.md) · Component hàng nội dung cho avatar, title, mô tả và action.
- [Kbd](pages/kbd.md) · Thể hiện đúng phím Windows/macOS.
- [Label](pages/label.md) · Đặt name trực quan bên cạnh control và dùng for/id hoặc nesting.
- [Marker](pages/marker.md) · Dùng marker cho tín hiệu ngắn nằm cạnh văn bản.
- [Marquee](pages/marquee.md) · Dùng khi nội dung lặp có mục đích.
- [Menubar](pages/menubar.md) · Dành cho thanh trình đơn của ứng dụng có nhiều nhóm lệnh.
- [Message](pages/message.md) · Message, header, footer và actions là một đơn vị đọc.
- [Message Scroller](pages/message-scroller.md) · Khi thêm tin mới, tự theo dõi nếu đang ở cuối và tôn trọng người đang đọc phía trên.
- [Native Select](pages/native-select.md) · Dùng select HTML cho danh sách đơn giản và thao tác chọn gốc trên điện thoại.
- [Navigation Menu](pages/navigation-menu.md) · Dùng link cho điều hướng giữa tài nguyên, giữ current cho route hiện hành.
- [Pagination](pages/pagination.md) · Ghi tên Trước/Tiếp rõ ràng và trang hiện tại.
- [Popover](pages/popover.md) · Dành cho nội dung phụ có anchor, gồm form ngắn.
- [Progress](pages/progress.md) · Dùng track mặt trắng có viền 2 px và indicator màu main.
- [Questionnaire](pages/questionnaire.md) · Đi qua các bước có kiểm tra hợp lệ, lưu dữ liệu khi tiến/lùi.
- [Radio Group](pages/radio-group.md) · Dùng khi chọn đúng một giá trị.
- [Resizable](pages/resizable.md) · Dành cho panel cần thay đổi kích thước thực.
- [Scroll Area](pages/scroll-area.md) · Dùng viewport cuộn nội bộ, một thumb/track cho mỗi hướng cần thiết.
- [Select](pages/select.md) · Popup chọn một giá trị khi cần style hoặc danh sách lớn.
- [Sheet](pages/sheet.md) · Panel mở từ cạnh màn hình.
- [Sidebar](pages/sidebar.md) · SidebarProvider lưu trạng thái, panel mobile và desktop phải giữ khả năng đến từng mục.
- [Skeleton](pages/skeleton.md) · Giữ hình dáng gần nội dung thật để tránh nhảy bố cục.
- [Slider](pages/slider.md) · Dùng giá trị liên tục có min, max, step.
- [Spinner](pages/spinner.md) · Dùng lúc đang xử lý, có tên truy cập khi đứng một mình.
- [Switch](pages/switch.md) · Dùng cho tuỳ chọn bật/tắt có hiệu lực ngay.
- [Table](pages/table.md) · Bảng dữ liệu có thead/tbody, đường kẻ ngang 2 px, token nền và cột số canh phải.
- [Tabs](pages/tabs.md) · Default dùng nhóm nổi với trigger active màu main, Line dùng nét nhấn.
- [Textarea](pages/textarea.md) · Dùng nội dung nhiều dòng, giữ label, hint và lỗi.
- [Toast](pages/toast.md) · Dùng xác nhận ngắn hoặc theo dõi Promise.
- [Toggle](pages/toggle.md) · Dùng một hành động nhấn giữ có aria-pressed.
- [Toggle Group](pages/toggle-group.md) · Gom các tuỳ chọn cùng nhóm.
- [Tooltip](pages/tooltip.md) · Dùng cho giải thích ngắn khi hover và focus.

## Stars

- [Stars Installation](pages/stars.md) · Trang riêng cho hình sao, kiểm tra props chiều rộng, chiều cao và stroke.
