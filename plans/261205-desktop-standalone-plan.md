---
title: Desktop độc lập với dữ liệu local và PostgreSQL tùy chọn
status: completed
created: 2026-12-05
---

# Desktop độc lập

## Phạm vi đã xác nhận

Ứng dụng Windows hoạt động độc lập, không mở hoặc kết nối website đã triển khai. Mặc định lưu SQLite trong thư mục dữ liệu ứng dụng. Có thể chọn PostgreSQL bằng URL riêng; không tự đồng bộ hoặc sao chép dữ liệu giữa các kho. Dữ liệu local không có cam kết khôi phục sau khi xóa dữ liệu ứng dụng. AI và YouTube vẫn cần Internet.

## Thiết kế đã rà soát

- Đóng gói giao diện Next.js và backend cùng Electron; dịch vụ nội bộ chỉ lắng nghe 127.0.0.1 trên cổng ngẫu nhiên, có token riêng mỗi lần mở.
- Giữ schema/migration PostgreSQL của website nguyên vẹn. Sinh client SQLite riêng; hai trường mảng chuỗi lưu bằng Json. Migration SQLite được track trong git và áp dụng trước khi mở giao diện.
- URL PostgreSQL tùy chọn được mã hóa cùng key. Chỉ dùng URL nhập trong Settings; không đọc `.env` hoặc cấu hình database của website. PostgreSQL dùng schema riêng cho desktop và migration đã rà soát; không tự đụng các bảng website.
- Hồ sơ cá nhân được khởi tạo trong kho đã chọn, session chỉ dành cho app. Không dùng tài khoản website, không yêu cầu đăng nhập.
- Codex tiếp tục chạy binary đi kèm; job chỉ trao đổi trong máy. Các tính năng phòng học/chia sẻ nhiều người không hiển thị trong desktop vì app hoạt động độc lập.
- Next standalone có thể chép `.env` khi build: staging phải loại mọi `.env*`, không kèm key/cấu hình cá nhân. Kèm client Prisma và engine Windows cho cả hai loại database.
- Kiểm tra kết nối PostgreSQL là thao tác riêng không thay đổi schema; lưu cấu hình sẽ áp dụng migration trong schema desktop trên database được nhập rõ ràng. Lỗi PostgreSQL không được âm thầm chuyển sang local.

## Công việc

- [x] Triển khai runtime local, schema SQLite, migration và staging Next/Prisma; kiểm chứng runtime cuối thuộc các mục bên dưới.
- [x] Settings local/PostgreSQL, mã hóa, kiểm tra kết nối, bỏ URL website.
- [x] Giao diện desktop cá nhân, session và cách ly HTTP nội bộ.
- [x] Kiểm thử SQLite thực, dữ liệu tồn tại sau restart, JSON/mối quan hệ/flashcards, lỗi PostgreSQL và mã hóa.
- [x] Build bộ cài và kiểm thử Electron development/packaged bằng provider giả lập.
- [x] Review độc lập; cập nhật tài liệu, nhật ký và trạng thái kế hoạch.

## Tiến độ kiểm chứng ngày 2026-12-05

Settings đạt 10/10 test, LocalApplication đạt 11/11, middleware đạt 33/33. Nhóm Vitest auth/worker/AI liên quan đạt 56/56 trong 9 file. Sau sửa Origin loopback, middleware và route worker đạt 41/41 trong 2 file; các nhóm có phần trùng nhau. Staging portable và hook `afterPack` đạt 6/6 regression test. TypeScript và lint giao diện cá nhân đạt. Next.js desktop build/stage đạt; audit staging không có `.env*`, còn cảnh báo middleware deprecated đã có trước.

Database native đạt 6/6 test, không bỏ qua: SQLite migration/JSON/quan hệ/flashcard/cascade/restart, runtime di chuyển và đường dẫn có dấu/khoảng trắng; PostgreSQL probe chỉ đọc, schema riêng, khôi phục hồ sơ sau cài lại và không sửa `public` trên fixture loopback. Không dùng database website.

Electron development và packaged đều đạt toàn luồng: mở hồ sơ mới không cần website/đăng nhập, mã hóa Windows, SQLite qua restart, JSON, lưu từ vựng, ôn flashcard, xác thực HTTP/Origin, chấm viết và hội thoại qua Codex native tới provider giả lập. PostgreSQL qua Settings đạt probe chỉ đọc trước lưu, mã hóa URL, lưu và restart, đổi lại local giữ dữ liệu và ReviewLog; không tự sao chép giữa hai kho. Mỗi lượt smoke gọi provider giả lập 4 lần; backend đóng cổng sau khi Electron kết thúc.

Toàn bộ test desktop đạt 45/45, không bỏ qua, chạy tuần tự với PostgreSQL fixture riêng. Review độc lập không còn blocker được ghi nhận trong phạm vi thay đổi desktop. Build NSIS 0.2.0 thành công; audit resource cuối không có `.env*`, cấu hình riêng tư hoặc symlink/junction.

Artifact cuối: `release/desktop/English AI Summary-Setup-0.2.0.exe`, **282189201 byte** (khoảng 269,12 MiB), SHA-256 `EAE273E7A22B5DA012C8241D9F0A5096BD453DD109E8BD1A6BD75CCA832ACDE3`.

Đã cập nhật [hướng dẫn desktop](../docs/desktop-app.md), [runtime nội bộ](../docs/desktop-local-runtime.md), [hợp đồng worker](../docs/desktop-worker-api.md) và [nhật ký](../docs/journals/261205-desktop-standalone.md). Toàn bộ 6/6 mục đã hoàn tất. Hai kế hoạch desktop trước được giữ làm lịch sử, có liên kết tới phạm vi này; kế hoạch hiện tại không có file phase riêng cần sync thêm.

Giới hạn được giữ rõ: chưa thử nhà cung cấp AI thật bằng key thực, PostgreSQL public/SSL thực tế hoặc cài NSIS trên máy Windows sạch. Kiểm thử packaged dùng app `win-unpacked` tương ứng bộ cài cuối.

## Tiêu chí hoàn thành

Mở app trên hồ sơ mới không cần website/PostgreSQL, lưu và đọc bài học bằng SQLite sau khi mở lại; có thể chọn PostgreSQL riêng bằng URL mã hóa. Giao diện, API học tập và Codex chạy từ bộ cài mà không cần Node.js, Docker hay database cài ngoài. Không đóng gói `.env` hoặc bí mật. Có kết quả kiểm thử và giới hạn kiểm chứng được báo rõ.
