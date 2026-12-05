---
title: Sửa nhận dạng giọng nói Windows trong desktop
date: 2026-12-05
status: completed
---

# Nhận dạng giọng nói desktop

## Bối cảnh

Desktop 0.2.0 báo “Dịch vụ nhận dạng mất kết nối” khi dùng micro trong phiên luyện nói. Thông báo thuộc nhánh Web Speech `network`, chưa đi tới Codex. Smoke hội thoại trước đó chỉ kiểm API bằng text, không kiểm đường micro → chữ.

## Chẩn đoán và thay đổi

Tái hiện bằng Electron 45.6.1 với profile riêng và micro giả lập: secure context hợp lệ, có constructor Web Speech và audio track đang chạy, nhưng chuỗi sự kiện là `start`, `audiostart`, `error:network`. Kiểm tra constructor chỉ chứng minh API tồn tại, không chứng minh dịch vụ nhận dạng hoạt động.

Bản 0.2.1 chuyển desktop sang `System.Speech` cài trên Windows. Renderer thu audio có cấp quyền, AudioWorklet chuyển thành PCM, helper nhận dạng nhiều câu trong bộ nhớ rồi trả bản nháp. Không lưu audio xuống đĩa, không gửi audio tới AI và không thêm dịch vụ/key nhận dạng. Website tiếp tục dùng Web Speech.

Preload giọng nói chỉ có `capabilities`, `transcribe`, `cancel`; IPC kiểm tra main frame và origin local hiện tại. Helper PowerShell chạy script cố định, nhận JSON qua stdin và môi trường hệ điều hành cho phép. Giới hạn PCM, output và timeout được kiểm tra; ID lượt nhận dạng chặn việc hủy/kết quả cũ ảnh hưởng lượt mới. Điều hướng, đổi tab, ẩn trang và đóng app đều có luồng hủy. Settings gửi sự kiện cố định để dừng micro trước khi thay runtime; thay hash trong cùng tài liệu không hủy probe khả năng native.

Review phát hiện race khi `getUserMedia` đã resolve nhưng tín hiệu hủy chạy trước đoạn gán stream: bản đầu bỏ sót track. Regression đúng thứ tự microtask thất bại với 0 lần dừng track trước sửa; sau khi cleanup luôn chạy và tháo từng resource ref, track được dừng đúng 1 lần.

Ngôn ngữ được dò từ recognizer thực, không suy từ danh sách ngôn ngữ giao diện. Thiếu `en-US` hoặc `zh-CN` thì hướng dẫn tải Speech recognition trong Windows Language options rồi mở lại app; không retry dịch vụ mạng hoặc nhận dạng bằng ngôn ngữ khác.

## Bằng chứng đã ghi nhận

| Phạm vi | Kết quả |
|---|---|
| Tái hiện Web Speech | Electron 45.6.1, micro giả lập hoạt động; kết quả `network` |
| Native Windows và quản lý helper | 10/10 test đạt, không bỏ qua; gồm input/output bounds, timeout, hủy, thiếu ngôn ngữ và nhiều câu |
| Nhận dạng native thực | Âm thanh tổng hợp trả `Hello my friend I learn English everyday`; im lặng trả `no-speech` |
| Phân quyền IPC | 3/3 test đạt; chặn Settings, renderer khác, subframe, frame rời và origin cũ |
| Frontend giọng nói và API hội thoại | 40/40 test trong 6 file đạt; gồm 10 test recorder/khả năng native, regression microtask, worklet và locale |
| Toàn bộ desktop | 57 đạt, 1 PostgreSQL fixture bỏ qua trong 58 test; không thất bại |
| Micro toàn luồng | Development và packaged đều đạt: micro giả → AudioWorklet → Windows → bản nháp → gửi thủ công → trả lời; 6 lời gọi provider giả lập mỗi lượt chạy |
| Hủy và giữ bản nháp | Đổi tab và mở Settings dừng mọi track; kiểm tra mở Settings hoàn tất trong giới hạn 5 giây; bản nháp được giữ |
| Build và audit | TypeScript, lint, Next.js desktop và NSIS đạt; 4175 resource, ASAR đúng 15 tệp, 14 hash nguồn khớp và worklet khớp; không có cấu hình riêng tư hoặc liên kết |
| Review cuối | Hai lỗi cleanup đã được kiểm tra lại, không còn blocker được ghi nhận |

Kết quả test được ghi từ `pnpm desktop:test`, `pnpm exec vitest run src/lib/speech src/lib/voice src/app/api/voice-conversation/route.test.ts`, `node scripts/test-desktop-ui.cjs --speech` và `node scripts/test-desktop-ui.cjs --packaged --speech`. Fixture dùng profile tạm riêng, không đọc database hay key thật. PostgreSQL thành công không chạy lại trong lượt sửa giọng nói vì không bật fixture riêng; kiểm thử lỗi kết nối và SQLite vẫn đạt.

Artifact: `release/desktop/English AI Summary-Setup-0.2.1.exe`, **282198320 byte**, SHA-256 `BBF36698AD672934295FB036251504E41849497DB7128F160269A2FD25ABF5EF`. Packaged smoke chạy app `win-unpacked` tương ứng bộ cài này, chưa chạy trình cài đặt trên máy Windows sạch.

## Bài học và quyết định

Kiểm thử API hội thoại không thay thế kiểm thử thiết bị thu và chuyển giọng nói thành chữ. Cần kiểm đường micro giả lập tới bản nháp ngay trong Electron đóng gói để phát hiện sai khác với trình duyệt Chrome.

Giữ nhận dạng desktop trên máy, dò khả năng thực trước khi bật micro, và giữ thao tác sửa chữ trước khi gửi. Chỉ dữ liệu chữ được dùng để luyện hội thoại; không dùng kết quả này để chấm phát âm.

Âm thanh giả lập qua pipeline thực trả `Hello lighter and I learned English everyday`. Kiểm tra nội dung nhận dạng cần chấp nhận biến thể như `learn`/`learned`, không buộc trùng từng chữ. Kết quả này cũng cho thấy bản nháp cần được kiểm tra, chỉnh sửa trước khi gửi.

## Giới hạn kiểm chứng

[Kế hoạch sửa nhận dạng](../../plans/261205-desktop-speech-recognition-fix.md) đã hoàn tất kiểm thử, bộ cài, packaged smoke, review và tài liệu.

Chưa đo chất lượng giọng người thật, micro trong phòng thực tế, recognizer tiếng Trung hoặc mọi phiên bản Windows. Máy kiểm thử hiện có `en-US`; ngôn ngữ khả dụng trên máy khác cần được dò riêng. Hướng dẫn sử dụng nằm trong [tài liệu desktop](../desktop-app.md).
