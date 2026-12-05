---
title: Desktop độc lập với dữ liệu local và PostgreSQL tùy chọn
date: 2026-12-05
status: completed
---

# Desktop độc lập

## Bối cảnh và phạm vi

Yêu cầu đã xác nhận: desktop tách khỏi website; lưu local mặc định, PostgreSQL qua URL riêng là tùy chọn. Chấp nhận không khôi phục dữ liệu khi xóa dữ liệu ứng dụng. Không yêu cầu tài khoản website hoặc đồng bộ dữ liệu giữa các kho.

## Thay đổi đã triển khai

- Đóng gói Next.js và backend nội bộ trong Electron, bind loopback với cổng ngẫu nhiên, khóa truy cập mỗi lần mở và phiên cá nhân.
- Thêm SQLite local, client Prisma và migration riêng cho SQLite/PostgreSQL. PostgreSQL dùng schema desktop, không lấy cấu hình `.env` của website.
- Settings chọn nơi lưu, mã hóa URL PostgreSQL, kiểm tra kết nối riêng và bỏ địa chỉ website. Kiểm tra chỉ đọc; lưu cấu hình mới áp dụng migration.
- Trang chính cá nhân có tạo bài, danh sách bài học, điểm và flashcard; ẩn phòng học/chia sẻ. Codex dùng binary đi kèm, job trao đổi nội bộ.
- Staging loại `.env*`; tài liệu cũ được đánh dấu lịch sử, trỏ tới [kế hoạch hiện tại](../../plans/261205-desktop-standalone-plan.md).
- Dependency Next.js được chép bằng tệp thường thay cho junction pnpm trỏ về máy build. Hook `afterPack` giữ đầy đủ `node_modules`, đối chiếu resource với staging và kiểm tra dependency không giải quyết ra ngoài runtime.
- Route worker dùng Origin loopback thực của runtime; giữ kiểm tra token, Host và Origin khi `NextRequest` chuẩn hóa `127.0.0.1` thành `localhost`.

## Bằng chứng đã ghi nhận

| Phạm vi | Kết quả |
|---|---|
| Toàn bộ test desktop | 45/45 đạt, không bỏ qua, chạy tuần tự với PostgreSQL fixture riêng |
| Settings / LocalApplication | 10/10 và 11/11 test đạt |
| Middleware desktop | 33/33 test đạt |
| Nhóm Vitest auth, worker, AI và voice | 56/56 test trong 9 file đạt |
| Middleware và route worker sau sửa Origin | 41/41 test trong 2 file đạt; có phần trùng nhóm Vitest bên trên |
| Đóng gói portable | 6/6 regression test đạt cho staging và `afterPack`, gồm chạy dependency ngoài repo sau khi xóa nguồn |
| Giao diện cá nhân | TypeScript và lint phạm vi thay đổi đạt |
| Next.js desktop và staging | Build/stage đạt; không có `.env*` trong staging; cảnh báo middleware deprecated đã có trước |
| Database native | 6/6 test, không bỏ qua; SQLite migration/JSON/quan hệ/flashcard/cascade/restart và runtime di chuyển/đường dẫn có dấu, khoảng trắng đạt |
| PostgreSQL native | Probe chỉ đọc, schema riêng, hồ sơ sau cài lại và không sửa `public` đạt trên fixture loopback |
| Electron development và packaged | Cả hai đạt mở hồ sơ mới, không website/đăng nhập, mã hóa Windows, SQLite qua restart, JSON, lưu từ vựng, ôn flashcard, xác thực HTTP/Origin và dừng backend |
| Codex trong Electron | Chấm viết lưu PracticeAttempt và hội thoại start/finish đạt bằng binary native; mỗi lượt smoke có 4 lần gọi provider giả lập, gồm probe |
| PostgreSQL qua Settings trong Electron | Đạt probe chỉ đọc, mã hóa URL, lưu và restart, đổi về local giữ dữ liệu và ReviewLog; không tự sao chép giữa hai kho |
| Review độc lập | Không còn blocker được ghi nhận trong phạm vi thay đổi desktop |
| NSIS 0.2.0 và audit resource | Build thành công; app `win-unpacked` tương ứng đạt smoke; 4175 tệp resource, ASAR đúng 12 tệp allowlist, 11 tệp runtime/giao diện có SHA-256 khớp nguồn; không có `.env*`, cấu hình riêng tư hoặc symlink/junction |

Artifact cuối: `release/desktop/English AI Summary-Setup-0.2.0.exe`, **282189201 byte**, SHA-256 `EAE273E7A22B5DA012C8241D9F0A5096BD453DD109E8BD1A6BD75CCA832ACDE3`.

PostgreSQL fixture tạm trong WSL2 đã dừng và tự xóa sau kiểm thử; không dùng hoặc thay đổi database website.

## Bài học kỹ thuật

Kiểm thử development không thay thế kiểm thử resource đã đóng gói. Next standalone trên Windows có thể chứa junction pnpm về máy build; electron-builder cũng có thể bỏ `node_modules` khi chép `extraResources`. Cần audit cây tệp và kiểm tra dependency sau bước đóng gói.

Lỗi worker HTTP 403 xuất phát từ việc so sánh Origin thực với URL đã được Next.js chuẩn hóa. Diagnostic Electron xác nhận cookie, access token và Origin vẫn được gửi đúng; bản sửa giữ nguyên cơ chế cookie và fetch.

## Giới hạn kiểm chứng

Chưa kiểm chứng nhà cung cấp AI thật bằng key thực, PostgreSQL public/SSL thực tế hoặc cài NSIS trên máy Windows sạch. Kết quả fixture không được dùng thay cho các kiểm chứng này.

## Quyết định duy trì

Không tự chuyển dữ liệu giữa các kho hoặc chuyển sang SQLite khi PostgreSQL lỗi. Không triển khai phòng học nhiều người trong bản cá nhân. Dữ liệu local không có sao lưu tự động. Chi tiết sử dụng và giới hạn nằm trong [hướng dẫn desktop](../desktop-app.md). [Kế hoạch triển khai](../../plans/261205-desktop-standalone-plan.md) đã hoàn tất 6/6 mục; không còn công việc bắt buộc trong phạm vi này.
