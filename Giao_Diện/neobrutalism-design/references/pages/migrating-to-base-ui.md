# Migrating to Base UI

Lập danh sách primitive Radix, chuyển asChild thành render, đổi selector từ data-state sang trạng thái thực tế và rà popup props. Giữ 2 bộ primitive song song trong lúc di chuyển từng phần khi cần.

[Trang chính thức](https://www.neobrutalism.dev/docs/migrating-to-base-ui) · [MDX đầy đủ](../upstream/src/markdown/docs/migrating-to-base-ui.mdx)

## Mục trong tài liệu

What's new? · Old docs · 1. Install Base UI · 2. Set up portals · 3. Re-install the components · 4. Remove the old packages · 5. Update your code · asChild becomes render · Button as a link · Accordion · Select · Drawer · Other prop changes · Data attributes · 6. Update the dependencies

## Mã nguồn và ví dụ

- [`package.json`](../upstream/package.json)
- [`src/components/ui/button.tsx`](../upstream/src/components/ui/button.tsx)
- [`src/components/ui/popover.tsx`](../upstream/src/components/ui/popover.tsx)
- [`src/components/ui/dialog.tsx`](../upstream/src/components/ui/dialog.tsx)
