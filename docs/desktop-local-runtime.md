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

Electron chỉ gắn khóa truy cập cho origin runtime đang chạy. Trang nội dung không có Node.js hay IPC thiết lập. Từ 0.2.1, trang có preload giới hạn ở ba thao tác nhận dạng giọng nói; không cung cấp IPC tổng quát hoặc quyền chạy lệnh. Trang Settings dùng file nội bộ với IPC có kiểm tra sender. Static asset có thể đọc như tệp public; dữ liệu và thao tác nghiệp vụ vẫn qua xác thực.

Route worker đối chiếu Origin desktop với `http://127.0.0.1:${PORT}` từ runtime. Không dùng Origin của URL đã chuẩn hóa trong `NextRequest`, vì Next.js có thể đổi địa chỉ loopback IP thành `localhost`. Middleware vẫn kiểm tra token, Host và Origin; route không mở rộng danh sách Origin được phép.

## Lưu trữ và migration

SQLite mặc định nằm tại `userData/data/lessons.db`. PostgreSQL lấy đúng URL Settings đã chuẩn hóa, dùng schema riêng; không đọc `.env` của website. Đổi kho dữ liệu không tự chuyển bài học. Hồ sơ cá nhân nằm trong database, nên nhập lại cùng URL/schema PostgreSQL có thể mở lại dữ liệu sau khi cài lại app.

Client Prisma SQLite lưu `GrammarPoint.examples` và `QuizQuestion.options` bằng JSON array; PostgreSQL dùng string array. Hai client có cùng biểu diễn dữ liệu ứng dụng. Schema/migration desktop được kiểm tra theo schema nguồn; không dùng `prisma db push`.

Kiểm tra PostgreSQL chỉ mở kết nối và `SELECT 1`, không tạo bảng/hồ sơ. Lưu cấu hình áp dụng migration đã đóng gói trong schema desktop rồi tạo/mở hồ sơ cá nhân. Lỗi database không chuyển sang kho khác. Key và URL database được mã hóa bằng Electron safeStorage, không đưa vào HTML hoặc IPC đọc Settings.

## Nhận dạng giọng nói Windows

Bản sửa 0.2.1 dùng `System.Speech.Recognition.SpeechRecognitionEngine` thay cho Web Speech trong Electron. Mã trình duyệt của website vẫn dùng Web Speech. `desktop/speech-runtime.cjs` dò recognizer thực được cài, đối chiếu chính xác locale, rồi dùng `DictationGrammar` và `RecognizeAsync(Multiple)` để nhận đủ các câu trong lượt ghi. Thiếu engine hoặc locale được báo riêng, không tự nhận dạng bằng ngôn ngữ khác hoặc gọi dịch vụ mạng.

Renderer xin micro qua `getUserMedia`, thu bằng AudioWorklet, đổi thành PCM mono 16-bit little-endian 16 kHz rồi gửi qua `desktopSpeech`. `desktop/speech-preload.cjs` chỉ cung cấp `capabilities`, `transcribe` và `cancel`. `desktop/speech-ipc.cjs` kiểm tra đúng cửa sổ học, main frame và origin local hiện tại trước khi gọi runtime; cửa sổ Settings, subframe và origin cũ bị từ chối.

Helper chạy PowerShell hệ thống với script cố định được mã hóa, không dùng shell hoặc profile cá nhân. Âm thanh và locale là dữ liệu JSON qua stdin, không được nội suy vào mã lệnh. Helper C# nhận audio stream trong bộ nhớ; không tự mở micro, không nhận đường dẫn tệp và không ghi âm thanh xuống đĩa. Môi trường child chỉ nhận các biến hệ điều hành được cho phép, không nhận API key hoặc URL database.

`SPEECH_LIMITS` tập trung giới hạn tài nguyên native; renderer nhận giới hạn ghi và byte từ `capabilities`. Giá trị ban đầu: 60 giây/lượt ghi, tối đa 1920000 byte PCM, 30 giây/helper và 32768 byte output. PCM 16 kHz/16-bit/mono là hợp đồng dữ liệu; các giới hạn tài nguyên có thể điều chỉnh trong cấu hình kỹ thuật này. Runtime kiểm dữ liệu trước copy/base64, chỉ cho một lượt nhận dạng đang chạy và dùng ID để việc hủy/kết quả cũ không tác động lượt mới.

Dừng ghi sẽ đóng track và AudioContext; hủy bỏ âm thanh và kết quả đang chờ. Cleanup luôn kiểm tra lại resource, kể cả khi micro được cấp đúng lúc tín hiệu hủy chạy. Đổi tab bài học, ẩn trang, điều hướng, đóng cửa sổ, đổi runtime hoặc kết thúc app đều hủy công việc liên quan. Mở Settings gửi sự kiện cố định `desktop:speech-stop` qua preload thành `desktop-speech-stop`, để hook dừng ghi trước khi backend khởi động lại. Đổi hash trong cùng tài liệu không hủy probe khả năng native; hook xử lý việc đổi tab. Audio chỉ dùng để tạo bản nháp có thể sửa; API hội thoại nhận nội dung chữ sau thao tác gửi của người dùng.

Kiểm thử đã ghi nhận recognizer `en-US` hoạt động với âm thanh tổng hợp nhiều câu và im lặng. Micro giả lập toàn luồng của 0.2.1 đạt trong development và packaged: AudioWorklet thu PCM, Windows trả bản nháp, người dùng gửi chữ rồi nhận phản hồi từ provider giả lập. Đổi tab và mở Settings dừng mọi track; Web Speech bị thay bằng constructor ném lỗi trong fixture để phát hiện dùng nhầm nhánh. Bộ cài NSIS và audit resource đã đạt; xem [kế hoạch sửa nhận dạng](../plans/261205-desktop-speech-recognition-fix.md). Ngôn ngữ khả dụng phụ thuộc Windows trên từng máy; chưa suy rộng kết quả sang micro thật, nhận dạng tiếng Trung hoặc mọi phiên bản Windows.

## Đóng gói

Build Next.js riêng tại `.next-desktop`, chép standalone cùng static/public vào `desktop/build/application`. Mọi `.env*` bị loại khỏi staging và được kiểm lại trước chạy. Hai client Prisma, engine migration và SQL nằm ở resource `database` ngoài ASAR. Utility process nhận môi trường cho phép rõ ràng; không thừa hưởng database, key hoặc cấu hình Codex của máy build.

`prepare-application.cjs` chép các tệp dependency đã được Next.js trace thành cây `node_modules` bằng tệp thường. Junction của pnpm không được giữ lại; package trùng tên trong trace làm build dừng để xử lý xung đột. Audit từ chối symlink/junction và cấu hình riêng tư trong staging.

`build-desktop.cjs` chép resource ứng dụng trong hook `afterPack`, vì bộ lọc `extraResources` của electron-builder có thể bỏ `node_modules` ở gốc nguồn. Hook so sánh đường dẫn và dung lượng từng tệp với staging, rồi kiểm tra dependency Next.js giải quyết bên trong runtime đã đóng gói. Regression test di chuyển runtime ra ngoài repo và xóa nguồn để phát hiện việc phụ thuộc máy build.

Đóng ứng dụng dừng backend, Codex và helper nhận dạng giọng nói. Nếu runtime dừng bất ngờ, Settings báo lỗi để mở lại; không điều hướng về website.

## Tham khảo

- [Next.js standalone output](https://nextjs.org/docs/app/api-reference/config/next-config-js/output)
- [Electron utilityProcess](https://www.electronjs.org/docs/latest/api/utility-process)
- [Prisma migration trong production](https://www.prisma.io/docs/orm/v6/prisma-migrate/workflows/development-and-production)
- [System.Speech SpeechRecognitionEngine](https://learn.microsoft.com/en-us/dotnet/api/system.speech.recognition.speechrecognitionengine?view=netframework-4.8)
- [Electron 45.6.1 browser client](https://github.com/electron/electron/blob/v45.6.1/shell/browser/electron_browser_client.cc)
