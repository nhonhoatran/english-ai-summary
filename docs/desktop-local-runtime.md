# Runtime nội bộ của desktop

## Phạm vi

Desktop đóng gói giao diện, backend và database client. Không yêu cầu website đã triển khai, tài khoản website, Node.js hoặc PostgreSQL cài trên máy. Dịch vụ Next.js là chi tiết nội bộ; người dùng không nhập địa chỉ truy cập.

## HTTP nội bộ

Electron khởi động utility process riêng, chỉ bind `127.0.0.1` trên cổng do hệ điều hành chọn. Mỗi lần mở hoặc đổi cấu hình tạo `x-desktop-access` ngẫu nhiên mới và session ký HMAC cho hồ sơ cá nhân trong database đã chọn.

| Trường hợp | Hành vi desktop |
|---|---|
| Thiếu/sai token truy cập, sai Host hoặc Origin | HTTP 403; không chạy nghiệp vụ |
| Token hợp lệ, session hợp lệ | Dùng các API bài học/luyện tập hiện có |
| Đăng nhập, đăng xuất, phòng học và cron web | HTTP 404; không cung cấp trong bản cá nhân |
| Request AI | Thêm token worker; Codex đi kèm thực hiện trên máy |
| Worker mất kết nối | Báo lỗi, không dùng CLI/provider của website |

Electron chỉ gắn khóa truy cập cho origin runtime đang chạy. Trang nội dung không có Node.js/preload hay IPC thiết lập. Trang Settings dùng file nội bộ với IPC có kiểm tra sender. Static asset có thể đọc như tệp public; dữ liệu và thao tác nghiệp vụ vẫn qua xác thực.

Route worker đối chiếu Origin desktop với `http://127.0.0.1:${PORT}` từ runtime. Không dùng Origin của URL đã chuẩn hóa trong `NextRequest`, vì Next.js có thể đổi địa chỉ loopback IP thành `localhost`. Middleware vẫn kiểm tra token, Host và Origin; route không mở rộng danh sách Origin được phép.

## Lưu trữ và migration

SQLite mặc định nằm tại `userData/data/lessons.db`. PostgreSQL lấy đúng URL Settings đã chuẩn hóa, dùng schema riêng; không đọc `.env` của website. Đổi kho dữ liệu không tự chuyển bài học. Hồ sơ cá nhân nằm trong database, nên nhập lại cùng URL/schema PostgreSQL có thể mở lại dữ liệu sau khi cài lại app.

Client Prisma SQLite lưu `GrammarPoint.examples` và `QuizQuestion.options` bằng JSON array; PostgreSQL dùng string array. Hai client có cùng biểu diễn dữ liệu ứng dụng. Schema/migration desktop được kiểm tra theo schema nguồn; không dùng `prisma db push`.

Kiểm tra PostgreSQL chỉ mở kết nối và `SELECT 1`, không tạo bảng/hồ sơ. Lưu cấu hình áp dụng migration đã đóng gói trong schema desktop rồi tạo/mở hồ sơ cá nhân. Lỗi database không chuyển sang kho khác. Key và URL database được mã hóa bằng Electron safeStorage, không đưa vào HTML hoặc IPC đọc Settings.

## Đóng gói

Build Next.js riêng tại `.next-desktop`, chép standalone cùng static/public vào `desktop/build/application`. Mọi `.env*` bị loại khỏi staging và được kiểm lại trước chạy. Hai client Prisma, engine migration và SQL nằm ở resource `database` ngoài ASAR. Utility process nhận môi trường cho phép rõ ràng; không thừa hưởng database, key hoặc cấu hình Codex của máy build.

`prepare-application.cjs` chép các tệp dependency đã được Next.js trace thành cây `node_modules` bằng tệp thường. Junction của pnpm không được giữ lại; package trùng tên trong trace làm build dừng để xử lý xung đột. Audit từ chối symlink/junction và cấu hình riêng tư trong staging.

`build-desktop.cjs` chép resource ứng dụng trong hook `afterPack`, vì bộ lọc `extraResources` của electron-builder có thể bỏ `node_modules` ở gốc nguồn. Hook so sánh đường dẫn và dung lượng từng tệp với staging, rồi kiểm tra dependency Next.js giải quyết bên trong runtime đã đóng gói. Regression test di chuyển runtime ra ngoài repo và xóa nguồn để phát hiện việc phụ thuộc máy build.

Đóng ứng dụng dừng cả backend và Codex. Nếu runtime dừng bất ngờ, Settings báo lỗi để mở lại; không điều hướng về website.

## Tham khảo

- [Next.js standalone output](https://nextjs.org/docs/app/api-reference/config/next-config-js/output)
- [Electron utilityProcess](https://www.electronjs.org/docs/latest/api/utility-process)
- [Prisma migration trong production](https://www.prisma.io/docs/orm/v6/prisma-migrate/workflows/development-and-production)
