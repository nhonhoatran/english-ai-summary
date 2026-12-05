---
title: Giọng đọc, tùy chọn lưu trên máy và mức phản hồi hội thoại
date: 2026-12-05
status: completed
---

# Điều khiển giọng đọc và phản hồi hội thoại

## Bối cảnh

Tiếp nối bản nhận dạng Windows 0.2.1, bản 0.2.2 cho phép chọn giọng đọc, điều chỉnh tốc độ và mức xử lý AI trong **Luyện nói (Voice)**. Giữ desktop độc lập, provider/model đã chọn và nội dung hội thoại chỉ trong phiên trang. Tùy chọn cần tồn tại khi mở lại app dù cổng runtime thay đổi hoặc chuyển kho SQLite/PostgreSQL.

## Thay đổi đã triển khai

- Liệt kê giọng thực có trên thiết bị, cập nhật khi giọng nạp muộn hoặc biến mất; desktop chỉ cho giọng local cùng ngôn ngữ. Thiếu giọng đọc và thiếu recognizer micro được báo riêng.
- Thêm nghe thử, tám mức tốc độ ban đầu 0,5×–1,5×, mặc định 0,85×. Đổi giữa lúc đọc hủy lượt cũ và đọc lại câu hiện tại một lần; callback cũ không ảnh hưởng lượt mới.
- Lưu `rate`, `voiceURI`, `responseMode` riêng theo locale. Desktop dùng bridge hẹp và file JSON trong userData, ghi atomic/tuần tự; website dùng localStorage và giữ lựa chọn trong bộ nhớ khi không lưu được, kèm thao tác thử lại.
- Chờ tải tùy chọn trước khi gửi lượt AI, đồng thời giữ thay đổi người dùng thực hiện trong lúc đọc preferences.
- Thêm Nhanh/Cân bằng/Kỹ hơn, ánh xạ `low`/`medium`/`high`; mặc định Nhanh ưu tiên câu ngắn. Không đổi provider/model hoặc nhận cờ CLI tùy ý từ UI.
- Giới hạn từng section ngữ cảnh bài học, dùng chỉ dẫn hội thoại cố định gọn hơn và giữ chuỗi lượt hợp lệ để tổng kết. Job không phải hội thoại giữ cấu hình trước đó.
- Giảm mặc định poll của worker desktop từ 1000 xuống 200 ms, giữ mặc định hosted 1000 ms. Broker vẫn đọc override nếu có trong môi trường backend; utility process của bộ cài không nhận biến này từ môi trường máy, nên desktop dùng mặc định 200 ms.

## Bằng chứng và cách diễn giải

Diagnostic metadata trên Electron 0.2.1 ghi nhận Windows có David, Mark và Zira cho `en-US`, đều là giọng local; chưa có giọng tiếng Trung. Đây là danh sách thực trên máy kiểm thử, không phải danh sách fix cứng hoặc bảo đảm cho mọi máy.

Fixture hàng đợi đo các lượt chờ **985/752/251 ms** ở poll 1000 ms, tương ứng **186/154/47 ms** ở poll 200 ms. Các số này chỉ phản ánh thời gian lấy job trên loopback.

Nghiên cứu CLI 0.173.0 cô lập trước triển khai đã xác nhận mặc định reasoning là `low`, cùng hỗ trợ `model_instructions_file` với `--strict-config`. Request provider giả lập giảm từ **53699 byte** xuống **32402/32408/32404 byte** với chỉ dẫn gọn ở ba mức xử lý. Đây là số đo phần bao chỉ dẫn trong lượt nghiên cứu, không phải kích thước ngữ cảnh JSON cuối hoặc kết quả benchmark lặp lại của bản phát hành. Thời gian fixture không cải thiện ổn định; không kết luận độ trễ provider/model thật đã giảm.

Kiểm chứng mới cho 0.2.2:

| Phạm vi | Kết quả |
|---|---|
| Test frontend, API, client và broker liên quan | 87/87 test trong 12 file đạt; log `release/desktop/conversation-vitest.log` |
| Toàn bộ test desktop | 68 đạt, 1 PostgreSQL fixture bỏ qua trong 69 test, không thất bại; log `release/desktop/conversation-desktop-tests.log` |
| TypeScript | Đạt `tsc --noEmit` |
| ESLint | 29 tệp source/test thay đổi đạt; log `release/desktop/conversation-eslint.log` |
| Next.js desktop và staging portable | Build đạt; log `release/desktop/conversation-build.log` |
| Review cuối | Không còn blocker được ghi nhận sau sửa argv Windows và ngân sách từng section |
| NSIS và audit resource | Build đạt; ASAR đúng 17 tệp, 16 tệp nguồn khớp SHA-256, 4176 tệp resource thường, worklet khớp nguồn; không có `.env*` hoặc symlink/junction |
| Smoke development và packaged | Cả hai đạt, mỗi lượt có 7 lần gọi provider giả lập; log `release/desktop/conversation-ui-development.log` và `release/desktop/conversation-ui-packaged.log` |
| Điều khiển phát giọng | 3 giọng local tiếng Anh thực có trên máy; spy xác nhận voice/rate đã chọn, thay đổi giữa lúc đọc replay một lần, callback cũ không làm hỏng trạng thái; không phát tiếng tổng hợp |
| Preferences qua restart | Đọc native bị trì hoãn chặn lượt AI đầu nhưng vẫn cho sửa điều khiển; voice/rate/mức Kỹ hơn lưu qua origin mới và áp dụng ngay lượt đầu |
| Micro và quyền audio | Micro giả → AudioWorklet PCM → Windows dictation → bản nháp sửa được → gửi thủ công; đổi tab và mở Settings dừng mọi track |
| Kiểm tra hình ảnh | Ảnh app đóng gói `release/desktop/conversation-preferences-verified.png` và crop điều khiển hiển thị đúng lựa chọn, không tràn trong cửa sổ kiểm thử |

Artifact cuối: `release/desktop/English AI Summary-Setup-0.2.2.exe`, **282207306 byte**, SHA-256 `B2ECBC478E3659206AF8E5CFF6C6ADDE50F16CF67B6F57E51564FAAAEB7326A2`. Log build ở `release/desktop/conversation-installer-build.log`, audit tại `release/desktop/conversation-package-audit.json`.

Các log trong `release/` là output kiểm chứng cục bộ, không được track. Kết quả 0.2.1 được giữ làm lịch sử trong [hướng dẫn desktop](../desktop-app.md), không tính thay cho smoke 0.2.2.

## Quyết định và bài học

Tách tùy chọn phát giọng khỏi database bài học giúp đổi kho dữ liệu không làm mất lựa chọn. Lưu tại main thay vì origin localStorage của desktop tránh phụ thuộc cổng ngẫu nhiên. Không lưu audio, hội thoại, key hoặc URL database trong file preferences.

Tốc độ đọc và mức suy luận AI là hai điều khiển khác nhau. Tối ưu phần chờ hàng đợi và dữ liệu đầu vào có thể đo bằng fixture; chất lượng giọng nghe và thời gian phản hồi provider thật cần kiểm tra riêng. Không đổi model chỉ để tạo cảm giác nhanh hơn.

## Hoàn tất và giới hạn

Đã cập nhật [hướng dẫn hội thoại](../voice-practice.md), [desktop](../desktop-app.md) và [runtime](../desktop-local-runtime.md). Kiểm chứng tính năng, bộ cài và audit 0.2.2 đã hoàn tất trong phạm vi fixture; không dùng kết quả 0.2.1 thay cho kiểm thử mới. Kế hoạch hiện tại nằm tại [conversation voice controls](../../plans/261205-conversation-voice-controls-plan.md).

Chưa kiểm chứng độ dễ nghe với người dùng thật, micro trong môi trường thực tế, mọi gói giọng/ngôn ngữ Windows, độ trễ provider AI thật hoặc cài NSIS trên máy Windows sạch. Fixture PostgreSQL thành công được bỏ qua trong lượt kiểm chứng 0.2.2; kết quả phiên trước được giữ riêng trong tài liệu lịch sử.
