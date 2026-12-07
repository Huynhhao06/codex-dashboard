---
name: neobrutalism-design
description: Thiết kế, triển khai và rà soát giao diện theo Neobrutalism Components. Dùng cho dashboard, bảng dữ liệu, biểu đồ, form, điều hướng, preset màu và chuyển từ Radix sang Base UI. Áp dụng được cho React hoặc giao diện HTML hiện có.
---

# Neobrutalism Design

1. Xác định vai trò của giao diện và hành vi cần giữ. Tra [từng trang tài liệu](references/sidebar-study.md) để đọc ghi chú, MDX, implementation, ví dụ và registry của đúng component. Dùng [phạm vi đối chiếu](references/coverage.json) khi cần tra nhiều trang bằng công cụ.
2. Đối chiếu [token và biến thể](references/design.md) trước khi chọn font, màu, viền, radius hoặc bóng. Phân biệt component trong registry với khung demo của website. Dùng preset màu người dùng chọn.
3. Dùng registry Base UI nếu stack hiện tại phù hợp. Khi chỉnh giao diện HTML có sẵn, lấy semantics từ HTML và chuyển token, hình dáng, trạng thái tương tác sang CSS. Giữ đường dẫn, nguồn dữ liệu, trạng thái và luồng nghiệp vụ đã có.
4. Kiểm tra trên trình duyệt ở chiều rộng máy tính và điện thoại. Thử bàn phím, focus, disabled, empty, lỗi, giảm chuyển động và các luồng người dùng đã có. Rà sự khác biệt với nguồn và nêu những điểm thích nghi theo sản phẩm.

Mã nguồn đã ghim theo commit nằm trong [upstream](references/upstream). Font DM Sans tự lưu trữ nằm trong [assets](assets), đi kèm giấy phép OFL.
