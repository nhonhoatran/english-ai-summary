---
title: Desktop Windows kèm Codex CLI riêng
status: completed
priority: P1
effort: medium
branch: main
tags: [desktop, codex, electron]
created: 2026-12-05
---

# Desktop Windows kèm Codex CLI riêng

> Kế hoạch lịch sử của bản 0.1.0 dùng website đã triển khai. Phạm vi hiện tại đã được thay thế bởi [desktop độc lập với SQLite local và PostgreSQL tùy chọn](261205-desktop-standalone-plan.md); các kết quả bộ cài dưới đây chỉ áp dụng cho 0.1.0.

Trạng thái: hoàn tất triển khai và kiểm chứng trong phạm vi đóng gói CLI Windows đã xác nhận.

## Thiết kế đã rà soát

- Giữ website và PostgreSQL trên server hiện tại. Không đóng gói database hay tự chạy migration.
- Kèm binary Codex Windows x64 chính thức, pin phiên bản và giữ LICENSE/NOTICE. Không tìm CLI trong PATH.
- Electron main quản lý key bằng safeStorage, cấu hình provider/model/header riêng và CODEX_HOME riêng trong dữ liệu ứng dụng. Không đóng gói key hoặc .env.
- Cầu nối HTTP polling cùng origin: app đăng ký worker bằng phiên đăng nhập website, server cấp token ngẫu nhiên; request AI được gắn worker tương ứng, kiểm tra đúng user trước khi giao job. Không mở cổng local hay expose shell cho renderer.
- Job chỉ có prompt + JSON schema; app tự quyết định binary, tham số, thư mục và cấu hình. Tắt công cụ shell/MCP để nội dung bài học không thể chạy lệnh.
- Giữ việc kiểm tra quyền truy cập và xác thực kết quả ở server; request desktop không được âm thầm chuyển qua CLI của server khi mất kết nối.
- Provider URL, model, header và timeout là thiết lập sửa được. Không bật image/goals/search mặc định cho luồng JSON của bài học.
- Bridge dùng bộ nhớ của một server process; nhiều replica cần sticky routing hoặc broker chung trong phạm vi tiếp theo.

## Công việc

- [x] Settings và lưu bí mật cục bộ; giới hạn IPC vào trang thiết lập.
- [x] Runtime CLI riêng, timeout/cancel/cleanup và kiểm tra kết nối.
- [x] Bridge có xác thực và tích hợp các luồng tạo bài, chấm viết, hội thoại.
- [x] Pin dependency, stage binary và giấy phép.
- [x] Build NSIS cuối cùng; kiểm tra nội dung bộ cài chỉ có runtime desktop cần thiết.
- [x] Test cách ly key/config, job routing, mất kết nối và native CLI trên Responses API giả lập.
- [x] Kiểm tra UI Electron development và app đóng gói cuối: Settings, API probe, DPAPI, lưu/đọc lại key, worker header và renderer isolation.
- [x] Kiểm thử HTTP đầu-cuối qua Next.js development với JSON fixture và CLI native; 7 nhóm kiểm tra đạt.
- [x] Smoke HTTP bridge với Next.js production và CLI native; 7 nhóm kiểm tra đạt.
- [x] Rà soát adversarial; cập nhật tài liệu và nhật ký.

## Bằng chứng kiểm chứng hiện có

- `pnpm --filter english-summary-desktop test`: 17 test pass, 0 fail, 0 skip. Bao gồm CLI Windows thực gọi provider loopback, header/key/model/schema đúng, timeout và dọn thư mục, cancel trước spawn, giữ key đúng endpoint, token/heartbeat và response có giới hạn byte.
- Test native xác nhận danh sách công cụ gửi tới API là `[]`; không chỉ dựa vào cấu hình tắt tools.
- `pnpm desktop:test:ui` và `node scripts/test-desktop-ui.cjs --packaged` đạt: cửa sổ Settings, probe native CLI tới provider giả lập, mã hóa/lưu/đọc lại key bằng DPAPI, header worker theo origin và remote renderer không có preload.
- `pnpm desktop:dist` đạt. Artifact: `release/desktop/English AI Summary-Setup-0.1.0.exe`, 221624443 byte, SHA-256 `668F52B4174539583B91632BDDE0EDF8537F4122FEEE762EFB2C648486A34EE2`. ASAR cuối có đúng 9 tệp runtime allowlist, không có dependency web, `.env` hoặc cấu hình cá nhân.
- Nhóm Vitest liên quan: 50 test/8 file đạt. TypeScript, lint phạm vi thay đổi và `git diff --check` đạt; build Next.js production đạt với cảnh báo middleware deprecated đã có trước.
- `pnpm desktop:test:bridge` và `pnpm desktop:test:bridge --native` đạt 7 nhóm kiểm tra HTTP trên Next.js development.
- `node scripts/test-desktop-bridge.cjs --production --native`: 7/7 nhóm kiểm tra đạt, exit 0 trên `next start` với `NODE_ENV=production`; xác nhận API route và luồng chấm viết dùng chung singleton broker dù được build thành bundle riêng. Tiến trình và cổng fixture đã đóng sau kiểm thử.
- Rà soát đã xử lý việc reuse key khi đổi endpoint, cancel trong giai đoạn chuẩn bị tệp và giới hạn đọc response bằng stream. Kiểm tra API trong Settings dùng runtime riêng để không tranh tiến trình với job bài học.

## Giới hạn kiểm chứng

Không sử dụng key đã xuất hiện trong chat. API provider thật chỉ được coi là tương thích sau khi thử bằng key mới trong Settings. Kiểm thử tự động dùng provider giả lập trên loopback. Chưa cài NSIS trên máy Windows sạch; kiểm chứng packaged UI dùng app unpacked cuối của bộ cài. Bộ cài chưa ký mã.
