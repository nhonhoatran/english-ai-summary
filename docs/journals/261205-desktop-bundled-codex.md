---
date: 2026-12-05
topic: desktop-bundled-codex
status: completed
---

# Desktop Windows với Codex CLI riêng

## Bối cảnh và quyết định

Mục tiêu là cài ứng dụng, nhập API key và dùng Codex mà không phụ thuộc CLI hoặc cấu hình Codex cá nhân. Phạm vi được chọn giữ website/PostgreSQL trên server, kèm Codex CLI Windows x64 trong Electron; không thêm Alpine hoặc backend/database local.

## Thay đổi

- Settings quản lý website, API URL, model, header và timeout; key/header được mã hóa qua Electron `safeStorage`.
- Runtime pin Codex `0.173.0`, dùng thư mục và `CODEX_HOME` riêng mỗi lượt, truyền key qua môi trường con; không tìm executable trong `PATH`.
- Bridge `/api/desktop-worker` dùng cookie đăng nhập và token gắn với user để giao prompt/schema cho desktop. Server vẫn kiểm tra quyền và schema kết quả; mất cầu nối không chuyển sang CLI server.
- Tạo bài từ phụ đề, chấm viết và hội thoại dùng chung cầu nối. Queue chỉ nằm trong một server process; nhiều replica cần sticky routing hoặc broker chung.

## Kiểm chứng và bài học

`pnpm --filter english-summary-desktop test` đạt 17/17, không bỏ qua test. CLI Windows thực gọi Responses API giả lập với đúng key/model/header/schema và danh sách tools `[]`. Kiểm tra timeout, cleanup, cancel trước spawn, thay API endpoint và heartbeat đều đạt. Electron host mở được cửa sổ Settings; kiểm tra mã hóa/giải mã DPAPI đạt. Provider thật chưa thử bằng key thực.

Build NSIS cuối đạt sau khi tách stage ra thư mục tạm ngoài pnpm workspace. Artifact `English AI Summary-Setup-0.1.0.exe` có 221624443 byte, SHA-256 `668F52B4174539583B91632BDDE0EDF8537F4122FEEE762EFB2C648486A34EE2`. ASAR chỉ có 9 tệp runtime allowlist; không thu gom dependency web hoặc cấu hình cá nhân.

UI smoke development và packaged đều đạt, bao gồm probe CLI, lưu/đọc lại key qua DPAPI, worker header và remote renderer isolation. 50 test Vitest/8 file đạt; TypeScript/lint phạm vi thay đổi và `git diff --check` đạt. Next.js production build đạt với cảnh báo middleware deprecated đã có trước. Bridge HTTP development đạt 7 nhóm kiểm tra ở cả chế độ fixture JSON và native CLI.

`node scripts/test-desktop-bridge.cjs --production --native` đạt 7/7 trên `next start` với `NODE_ENV=production`, xác nhận singleton broker được chia sẻ giữa bundle API và chấm viết. Tiến trình/cổng kiểm thử đã được đóng. Build và smoke packaged cuối vẫn giữ cùng SHA-256 đã ghi phía trên.

Review phát hiện hai ranh giới dễ bỏ sót: key cũ không được tự chuyển sang API URL mới; cancel phải có hiệu lực cả trước khi tiến trình con được tạo. Việc giới hạn response cần thực hiện trong lúc đọc stream, không chờ buffer toàn bộ.

## Giới hạn sau bàn giao

Bộ cài chưa ký mã; chưa thử cài NSIS trên Windows sạch hoặc provider thật bằng key thực. Không đóng gói `.env`, key hoặc cấu hình cá nhân; không chạy migration. [Kế hoạch triển khai](../../plans/261205-desktop-bundled-codex-plan.md) đã hoàn tất toàn bộ công việc trong phạm vi xác nhận.
