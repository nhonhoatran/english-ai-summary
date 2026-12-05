# Desktop Windows với backend local và Codex CLI

Trạng thái: phương án lịch sử; phạm vi hiện tại nằm trong [kế hoạch desktop độc lập với dữ liệu local và PostgreSQL tùy chọn](261205-desktop-standalone-plan.md).

## Phạm vi thay thế ngày 2026-12-05

Bản 0.1.0 từng dùng [kế hoạch desktop kèm Codex CLI riêng](261205-desktop-bundled-codex-plan.md), giữ website và PostgreSQL trên server. Bản 0.2.0 chuyển sang backend nội bộ, SQLite mặc định và PostgreSQL qua URL tùy chọn. Những mục bên dưới là phương án cũ để tham khảo, không phải mô tả bản desktop hiện tại.

## Phạm vi phương án cũ

- Electron mở giao diện Next.js chạy trên chính máy Windows.
- Backend gọi Codex CLI đã cài và đăng nhập trên máy đó.
- PostgreSQL kết nối riêng; chưa chọn dùng database hiện có hay database riêng cho desktop.
- Không đóng gói thông tin đăng nhập Codex, API key hay `.env` của máy phát triển vào bộ cài.

## Kế hoạch

1. Thay khung kết nối website bằng bộ quản lý backend local: mở ứng dụng thì khởi động server, chờ sẵn sàng, sau đó mở giao diện; đóng ứng dụng thì dừng tiến trình con.
2. Đóng gói runtime Node và bản production của Next.js, Socket.IO, Prisma cho Windows. Giữ custom server để hỗ trợ lớp học. Bind server local vào loopback; cổng lấy động. Lớp học nhiều máy cần thiết kế kết nối riêng nếu được yêu cầu.
3. Thêm thiết lập database và Codex CLI trên máy. Phát hiện CLI đã cài, kiểm tra đăng nhập, hướng dẫn cài/đăng nhập nếu thiếu. Chưa tự kèm binary Codex cho tới khi xác minh cách phân phối và cập nhật chính thức.
4. Lưu cấu hình runtime trong thư mục dữ liệu ứng dụng. Giữ bí mật ở tiến trình backend; không expose khả năng chạy lệnh tùy ý cho trang web.
5. Không tự chạy migration lên database có sẵn. Xác định host và tên database, xác nhận đích trước khi thực hiện thao tác database; chỉ dùng migration.
6. Kiểm tra khởi động, thiếu CLI, hết phiên đăng nhập, database không kết nối được, lỗi server, đóng/mở lại và bộ cài trên Windows. Kiểm tra mic/giọng đọc riêng; không mặc định Electron tương thích đầy đủ Web Speech API.

## Điểm cần quyết định

- Database hiện có để giữ chung dữ liệu hay PostgreSQL riêng cho desktop.
- Luồng lớp học trên nhiều máy khi backend chạy local.

## Bổ sung sau rà soát kế hoạch

- Bind rõ `127.0.0.1` trong `listen`, dùng port `0` và báo cổng thật về Electron qua IPC. Thêm single-instance lock, startup timeout và màn hình thử lại.
- Stage backend cùng production dependencies, Prisma Windows engine và runtime Node ngoài ASAR; pin phiên bản công cụ và cập nhật lockfile. Không dùng standalone mặc định vì custom server hiện tại.
- Bảo vệ database secret bằng cơ chế Windows; tạo `AUTH_SECRET` ổn định theo installation. Chỉ renderer thiết lập cục bộ được gọi IPC cấu hình.
- Kiểm tra cookie đăng nhập ở production trên loopback; giữ chính sách HTTPS của bản web.
- Khi thoát hoặc restart, dừng backend và cây tiến trình Codex đang chạy.
- Kiểm tra CLI version và trạng thái đăng nhập với timeout. Phạm vi ban đầu dùng CLI cài sẵn, chưa kèm CLI vào bộ cài.
- Lớp học nhiều máy không tự đồng bộ presence giữa các backend local riêng. Giữ chế độ kết nối server từ xa cho nhu cầu này.
- Đã tìm thấy công cụ ngoài sandbox: `C:/nvm4w/nodejs/node.exe` và `C:/nvm4w/nodejs/pnpm.ps1`.

Rà soát độc lập đã hoàn tất; chưa triển khai backend local và chưa chạy migration.

## Hiện trạng kiểm chứng

- `src/lib/ai/codex-cli-client.ts` gọi CLI bằng `spawn` ở backend.
- `server.js` chạy Next.js và Socket.IO trên cùng HTTP server.
- `desktop/` mới có khung mở website; chưa cài Electron/Electron Builder và chưa tạo bộ cài.
- Shell hiện tại chưa tìm thấy `node` hoặc `pnpm`; cần khôi phục đường dẫn hoặc quyền công cụ trước khi build.
