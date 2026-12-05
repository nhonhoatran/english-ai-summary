---
title: Sửa nhận dạng giọng nói trong desktop
status: completed
created: 2026-12-05
---

# Nhận dạng giọng nói desktop

## Chẩn đoán

Thông báo được báo lại xuất phát từ nhánh `SpeechRecognition.onerror` với mã `network` trong `src/lib/speech/use-voice-audio.ts`. Kiểm tra constructor không chứng minh dịch vụ nhận dạng hoạt động trong Electron. Electron 45.6.1 không hỗ trợ nhận dạng on-device qua Web Speech; quyền micro và API hội thoại là các bước riêng.

Đã kiểm tra trực tiếp Windows trên máy phát triển: `System.Speech` có recognizer `en-US`. Tạo âm thanh tổng hợp trong bộ nhớ và nhận dạng bằng `DictationGrammar` trả được câu `I learn English everyday`, không dùng dịch vụ mạng hoặc micro thật.

## Phương án đã chọn

- Desktop ghi âm qua quyền micro hiện có, chuyển PCM mono 16 kHz tới bộ nhận dạng Windows đang cài; không gọi Web Speech trong Electron. Website tiếp tục dùng Web Speech như trước.
- Thêm cầu nối preload giới hạn ở đọc khả năng, nhận dạng PCM và hủy nhận dạng. Main chỉ chấp nhận main frame của cửa sổ học tại origin local hiện tại; không cung cấp IPC Settings, đường dẫn file hoặc chạy lệnh tùy ý.
- Helper Windows chạy lệnh cố định bằng PowerShell hệ thống, nhận dữ liệu qua stdin JSON, trả JSON; không nội suy câu nói/ngôn ngữ thành mã. Âm thanh chỉ nằm trong bộ nhớ, không đưa tới AI hoặc ghi xuống đĩa.
- Dò ngôn ngữ thực tế trước khi bật micro. Thiếu ngôn ngữ thì báo rõ cần cài gói Speech trong Windows Settings; không báo mất mạng và không tự chuyển sang dịch vụ khác.
- Giới hạn ghi âm/byte/timeout là cấu hình kỹ thuật tập trung, giá trị ban đầu dùng cho câu trả lời ngắn. Tần số và định dạng PCM là hợp đồng kỹ thuật của bộ nhận dạng, không phải giá trị nghiệp vụ. Không thêm dependency hoặc sửa database.
- Hủy ghi âm và nhận dạng khi đổi tab, ẩn trang, điều hướng, đóng ứng dụng hoặc đổi runtime; bỏ kết quả cũ khi yêu cầu đã bị hủy. Hiển thị trạng thái đang chuyển âm thanh thành chữ và giữ thao tác kiểm tra chữ trước khi gửi.

## Công việc

- [x] Scout và chẩn đoán, kiểm tra engine Windows bằng âm thanh tổng hợp.
- [x] Review phương án; triển khai native runtime và bridge được kiểm tra sender.
- [x] Nối ghi âm, nhận dạng và trạng thái giao diện; giữ hành vi website.
- [x] Kiểm thử engine native thực, cancel/timeout/validation, renderer bằng micro giả lập và thiếu gói ngôn ngữ.
- [x] Build bộ cài sửa lỗi, chạy smoke trên bản đóng gói, review và cập nhật tài liệu/nhật ký.

## Bằng chứng và giới hạn

- Tái hiện Electron 45.6.1 với profile riêng, secure context và micro giả lập đang chạy: Web Speech phát `start`, `audiostart`, `error:network`. Script chẩn đoán và profile tạm đã được dọn, không thu micro thật.
- Native Windows đạt 10/10 test, IPC đạt 3/3. Âm thanh tổng hợp nhiều câu trả `Hello my friend I learn English everyday`; im lặng trả `no-speech`. Kiểm tra input/output bounds, timeout, hủy và thiếu locale đã đạt.
- Nhóm frontend giọng nói/API hội thoại đạt 40/40 test trong 6 file. Toàn bộ desktop: 57 đạt, 1 PostgreSQL fixture bỏ qua trong 58 test; không thất bại. TypeScript, lint và Next.js desktop build đạt.
- Development và packaged đều đạt micro giả → AudioWorklet → Windows → bản nháp → gửi thủ công → trả lời, với 6 lời gọi provider giả lập mỗi lượt. Đổi tab và mở Settings dừng track, giữ bản nháp; fixture không gọi Web Speech hoặc thu micro thật.
- Review phát hiện và đã xác minh sửa race cấp mic/hủy cùng khoảng trống cleanup khi mở Settings. Regression microtask từ 0 lần dừng track trước sửa thành đúng 1 lần sau sửa. Không còn blocker được ghi nhận.
- NSIS 0.2.1 đã build: `release/desktop/English AI Summary-Setup-0.2.1.exe`, 282198320 byte, SHA-256 `BBF36698AD672934295FB036251504E41849497DB7128F160269A2FD25ABF5EF`. Audit 4175 resource, ASAR 15 tệp đúng allowlist, 14 hash nguồn và worklet khớp; không có `.env*` hoặc symlink/junction.
- Đã cập nhật [hướng dẫn desktop](../docs/desktop-app.md), [runtime](../docs/desktop-local-runtime.md) và [nhật ký](../docs/journals/261205-desktop-speech-recognition.md). Kế hoạch hoàn tất 5/5 mục. Chưa chạy trình cài đặt trên máy Windows sạch hoặc kiểm thử lại PostgreSQL thành công trong lượt sửa này.
- [Electron 45.6.1 browser client](https://github.com/electron/electron/blob/v45.6.1/shell/browser/electron_browser_client.cc): `OnDeviceSpeechRecognitionStub` trả unavailable.
- [System.Speech SpeechRecognitionEngine](https://learn.microsoft.com/en-us/dotnet/api/system.speech.recognition.speechrecognitionengine?view=netframework-4.8): recognizer cài trên máy, dictation và audio stream.
- Chưa đo chất lượng với giọng nói người thật; kiểm thử âm thanh tổng hợp không thay thế kiểm thử micro/phòng thực tế. Ngôn ngữ khả dụng phụ thuộc engine được cài trong Windows.
