# Quy tắc triển khai Neobrutalism Components

## Token và typography

| Thành phần | Preset Blue chính thức | Cách áp dụng |
| --- | --- | --- |
| `background` | `hsl(214 95% 93%)` | Nền xanh nhạt, gồm nền Table và Card mặc định |
| `secondary-background` | `oklch(100% 0 0)` | Mặt trắng của input, nút Neutral và popup |
| `main` | `hsl(217 100% 66%)` | Action chính, vùng đang chọn hoặc thanh chỉ số |
| `foreground`, `main-foreground`, `border`, `ring` | `oklch(0% 0 0)` | Chữ, nét viền và vòng focus |
| `overlay` | `oklch(0% 0 0 / .8)` | Overlay khi primitive có modal |
| `radius-base` | `5px` | Bo nhẹ các wrapper gọi `rounded-base`. Table có góc vuông, Switch dùng bo tròn |
| `shadow` | `4px 4px 0 0 var(--border)` | Bóng cứng cho Card, Alert và Button phù hợp |
| `font-base` / `font-heading` | DM Sans 500 / 700 | Dùng đúng family, cỡ chữ và màu theo vai trò, kiểm tra glyph của ngôn ngữ |
| Biểu đồ | `#5294ff`, `#ff4d50`, `#facc00`, `#05e17a`, `#7a83ff` | Ghép series với tên, legend, tooltip và màu giống nhau |

DM Sans gốc không bao phủ mọi chữ tiếng Việt. Dùng file gốc và fallback trình duyệt khi cần giữ đúng family. Nếu yêu cầu Việt hóa đầy đủ về glyph, kiểm tra phạm vi thực tế và trình bày rõ cách bổ sung, tránh đổi cả font giao diện.

Nguồn: [preset Blue](upstream/public/r/styling/blue.json) · [CSS website](upstream/src/styling/globals.css) · [bố cục nạp font](upstream/src/app/layout.tsx).

## Chọn biến thể theo vai trò

- **Button.** Default màu main, Neutral mặt trắng, cả hai có bóng cứng. Hover dịch 4 px về phía bóng và triệt bóng. Reverse dịch theo hướng ngược và tạo bóng. No Shadow phù hợp cho thao tác lặp trong bảng. Native button cần focus và disabled riêng. [Button](pages/button.md)
- **Navigation Menu, Tabs và Toggle Group.** Liên kết đổi URL và lịch sử dùng navigation với `aria-current`. Panel trong cùng không gian dùng Tabs. Line variant có viền nhấn và trigger đang hoạt động. Tùy chọn thay đổi dữ liệu cùng một panel dùng nhóm nút có `aria-pressed`. [Navigation Menu](pages/navigation-menu.md) · [Tabs](pages/tabs.md) · [Toggle Group](pages/toggle-group.md)
- **Card, Badge và Marker.** Một Card gom một nhóm thông tin, nhất quán padding header/content/footer. Badge gắn trạng thái bằng chữ và màu; Marker dành cho tín hiệu nhỏ có ngữ nghĩa. [Card](pages/card.md) · [Badge](pages/badge.md) · [Marker](pages/marker.md)
- **Table và Data Table.** Giữ khung viền 2 px, đường ngang 2 px, số canh phải. Đặt tìm kiếm và menu cột phía trên, bộ đếm và phân trang phía dưới. Status cần đọc được bằng chữ. Kiểm tra ẩn cột, trang cuối, không có dữ liệu và chọn theo bàn phím. [Table](pages/table.md) · [Data Table](pages/data-table.md)
- **Input Group, Dropdown, Popover và Switch.** Control và nút có một cạnh chung khi cùng một hành động. Popup phải nằm trong màn hình, có Escape và đường về focus. Switch giữ nhãn và phản ánh checked. [Input Group](pages/input-group.md) · [Dropdown Menu](pages/dropdown-menu.md) · [Popover](pages/popover.md) · [Switch](pages/switch.md)
- **Accordion, Collapsible và Alert.** Nhiều câu hỏi dùng Accordion. Một nhóm phụ dùng Collapsible. Alert phù hợp khi một lưu ý cần nhìn thấy ngay trong dòng đọc. [Accordion](pages/accordion.md) · [Collapsible](pages/collapsible.md) · [Alert](pages/alert.md)
- **Chart, Progress và Scroll Area.** Chart giữ trục đúng và tooltip có thông tin tương đương. Dữ liệu đo giới hạn dùng meter HTML, lấy hình dáng từ Progress. ScrollArea dành cho vùng có cuộn nội bộ. Thanh cuộn toàn trang trong docs là CSS riêng của website. [Chart](pages/chart.md) · [Progress](pages/progress.md) · [Scroll Area](pages/scroll-area.md)

## Cài đặt và thích nghi

- Dự án React mới dùng Tailwind 4 và shadcn Base UI. Với dự án đang chạy, xem diff của preset và registry để giữ aliases, layout và token hiện có khi cần. [Installation](pages/installation.md)
- Trong React, dùng `render` và selector trạng thái Base UI hiện hành. Kiểm tra cách đặt portal, `side`, `sideOffset`, `align`, `alignOffset` trên từng primitive. [Migrating to Base UI](pages/migrating-to-base-ui.md)
- Với trang HTML hiện có, ưu tiên `button`, `label`, `details`, `table`, `input` và live region nếu đủ. Khi cần popup, ưu tiên top layer hoặc primitive có sẵn. Giữ border, màu, focus và quy tắc disabled của variant đã chọn.
- Khung caro sau ví dụ là cách website trình bày preview. Khi sản phẩm có nền caro, giữ các mặt chứa số liệu đủ đặc và tôn trọng `prefers-reduced-motion`. [Component Preview](upstream/src/components/app/component-preview.tsx)
