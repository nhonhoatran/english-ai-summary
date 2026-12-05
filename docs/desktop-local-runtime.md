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

Electron chỉ gắn khóa truy cập cho origin runtime đang chạy. Trang nội dung không có Node.js hay IPC thiết lập API/database. Preload cung cấp ba thao tác nhận dạng giọng nói từ 0.2.1; bản 0.2.2 thêm hai thao tác đọc/ghi tùy chọn hội thoại theo locale. Không cung cấp IPC tổng quát, quyền chọn tệp hoặc quyền chạy lệnh. Trang Settings dùng file nội bộ với IPC có kiểm tra sender. Static asset có thể đọc như tệp public; dữ liệu và thao tác nghiệp vụ vẫn qua xác thực.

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

## Phát giọng và tùy chọn hội thoại 0.2.2

`use-conversation-voices.ts` lấy danh sách giọng thực từ `speechSynthesis`, theo dõi `voiceschanged` và chờ giọng nạp muộn. Desktop lọc `localService`, giữ giọng cùng ngôn ngữ và ưu tiên locale khớp. Thiếu giọng đọc không vô hiệu hóa luyện bằng chữ hoặc được coi là thiếu recognizer micro.

`ConversationPlayback` sở hữu một utterance tại một thời điểm. Đổi giọng/tốc độ khi đang đọc hủy utterance cũ và đọc lại câu hiện tại một lần; callback từ utterance đã hủy không đổi trạng thái lượt mới. Bắt đầu ghi micro, đổi tab, ẩn trang, mở Settings hoặc dừng phiên hủy phát giọng. Mức tốc độ và câu nghe thử nằm trong `VOICE_CONFIG`, mặc định 0,85× trong dải cấu hình 0,5×–1,5×.

Bridge `desktopConversationPreferences` chỉ có `get(locale)` và `set(locale, { rate, voiceURI, responseMode })`. Main kiểm tra đúng cửa sổ học, main frame và origin runtime hiện tại trước khi truy cập file cố định `<userData>/conversation-preferences.json`. Không nhận đường dẫn từ renderer. Locale, trường dữ liệu và kích thước đều được giới hạn; ghi tuần tự qua file tạm rồi rename để giữ cập nhật khác locale. App chờ các lần ghi đang chạy khi thoát. Dữ liệu lỗi bị bỏ qua hoặc báo lỗi an toàn, không ngăn ứng dụng dùng tùy chọn trong phiên.

Preferences độc lập với database bài học và origin loopback ngẫu nhiên. Store frontend giữ riêng từng locale, bảo toàn thao tác người dùng trong lúc tải tùy chọn và chờ tải xong trước khi bắt đầu/gửi lượt AI. Website dùng localStorage theo origin; khi đọc/ghi thất bại, store vẫn giữ lựa chọn trong bộ nhớ của phiên trang và cho thử lưu lại. Không lưu hội thoại, audio hoặc thông tin API trong preferences.

## Tùy chọn tạo phản hồi hội thoại

API `/api/voice-conversation` nhận thêm `responseMode` tùy chọn, mặc định `fast`. Server ánh xạ enum thành profile trong `VOICE_CONFIG`; không nhận model, provider, chỉ dẫn hệ thống hay cờ CLI từ trường này.

| Mức | Reasoning effort | Ngân sách ngữ cảnh bài ban đầu | Mục tiêu độ dài reply ban đầu |
|---|---|---|---|
| `fast` / Nhanh | `low` | 4000 ký tự | Dưới 180 ký tự |
| `balanced` / Cân bằng | `medium` | 8000 ký tự | Dưới 320 ký tự |
| `detailed` / Kỹ hơn | `high` | 12000 ký tự | Dưới 500 ký tự |

Đây là giá trị cấu hình ban đầu, không phải cam kết thời gian xử lý hoặc giới hạn độ dài cứng của model. `conversation.ts` chia ngân sách JSON theo section để tóm tắt dài không lấn hết từ vựng, ngữ pháp và hội thoại mẫu. Lịch sử người học giữ theo hợp đồng request để tổng kết.

Phần lựa chọn xử lý của job chỉ mang `generation: { kind: "conversation", reasoningEffort }` đã kiểm enum. Broker và runtime kiểm tra lại trước khi dùng file chỉ dẫn tác vụ cố định từ `desktop/codex-generation.cjs`; không cho job chọn đường dẫn hoặc nội dung chỉ dẫn. Codex native của desktop vẫn dùng cấu hình provider/model hiện có, JSON schema và tools rỗng. Nhánh CLI trực tiếp trên Windows truyền effort và đường dẫn chỉ dẫn qua argv dữ liệu, không nội suy thành lệnh PowerShell. Các job không phải hội thoại không nhận override này.

Broker chọn poll mặc định 200 ms khi `ENGLISH_SUMMARY_DESKTOP=1`, 1000 ms cho bridge hosted. `DESKTOP_CODEX_POLL_INTERVAL_MS` ghi đè khi có trong môi trường backend; whitelist của utility process trong bộ cài hiện không chuyển biến này từ môi trường Electron main, nên desktop dùng mặc định 200 ms. Thay đổi chỉ giảm khoảng chờ lấy job. CLI được kiểm tra trước đó đã dùng reasoning `low` khi chưa override, nên không quy kết độ chậm cũ cho mặc định suy luận cao. Số đo fixture và giới hạn suy luận nằm trong [nhật ký điều khiển hội thoại](journals/261205-conversation-voice-controls.md).

Kiểm chứng 0.2.2 đạt 87/87 test liên quan và 68 test desktop, bỏ qua 1 PostgreSQL fixture. Smoke development/packaged đều đạt 7 lượt gọi provider giả lập, bao gồm ba giọng local thực có trên máy, rate/voice đúng, replay một lần, callback cũ, micro giả và preferences qua restart đổi origin. Fixture làm chậm IPC đọc để xác nhận lượt AI đầu chờ đúng tùy chọn đã lưu trong khi điều khiển vẫn sửa được. Kiểm tra phát giọng dùng spy, không suy ra độ dễ nghe hoặc độ trễ model thật.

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
