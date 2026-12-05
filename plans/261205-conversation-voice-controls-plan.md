---
title: Tùy chỉnh giọng đọc và tốc độ phản hồi hội thoại
status: in_progress
created: 2026-12-05
---

# Giọng đọc và phản hồi hội thoại

## Mục tiêu và bằng chứng

Cho phép đổi giọng đọc, tốc độ phát và mức xử lý AI ngay trong hội thoại; lưu lựa chọn trên máy. Desktop tiếp tục độc lập với website, không thêm dịch vụ đọc giọng hoặc thay model đã cấu hình.

- `tab-voice-conversation.tsx` hiện chỉ có vài mức tốc độ, khóa chỉnh trong lúc đọc và khởi tạo lại khi mở trang. `use-voice-audio.ts` luôn chọn giọng đầu tiên khớp ngôn ngữ.
- Diagnostic metadata thực trên Electron 0.2.1: Windows có David, Mark và Zira cho `en-US`, đều là giọng local; chưa có giọng tiếng Trung. Không thu micro hoặc phát tiếng trong diagnostic.
- Runtime chọn cổng loopback ngẫu nhiên, nên localStorage của renderer không bảo đảm giữ tùy chọn desktop sau khi mở lại. Cần lưu qua main/preload, tách khỏi dữ liệu bài học và thông tin API.
- Broker hiện mặc định poll 1000 ms. Fixture đồng hồ thực đo các lượt chờ 985/752/251 ms; cấu hình 200 ms tương ứng 186/154/47 ms. Đây là thời gian hàng đợi, không phải thời gian model suy luận.
- Codex 0.173.0 thực đã gửi reasoning `low` khi chưa cấu hình; không kết luận chậm do suy luận mặc định cao. Native CLI với provider loopback tức thì mất khoảng 1,0–1,2 giây, còn độ trễ provider thật chưa được đo.
- `model_instructions_file` được xác minh bằng CLI thực với `--strict-config`. Fixture cô lập trong giai đoạn nghiên cứu giảm request từ 53699 xuống 32402/32408/32404 byte với chỉ dẫn gọn ở ba mức xử lý. Đây là số đo phần bao chỉ dẫn, không phải kích thước ngữ cảnh JSON cuối hoặc benchmark lặp lại của bản phát hành; thời gian fixture không giảm ổn định và không chứng minh độ trễ model thật giảm.

## Thiết kế đã chọn

### Điều khiển hội thoại

- Chọn giọng từ danh sách thật, cập nhật khi `voiceschanged`; đối chiếu ngôn ngữ và giữ lựa chọn bằng `voiceURI`. Desktop chỉ cung cấp giọng local.
- Tốc độ đọc cho phép chỉnh trong phiên, có nút nghe thử. Các mức, mặc định và câu nghe thử tập trung trong cấu hình sửa được; ban đầu ưu tiên mức chậm hơn 1×. Đổi khi đang đọc sẽ dừng lượt cũ và đọc lại câu hiện tại một lần.
- Tách trạng thái thiếu giọng đọc khỏi thiếu bộ nhận dạng micro. Không dùng giọng sai ngôn ngữ làm fallback; người dùng vẫn có thể trò chuyện bằng chữ.
- Thêm mức AI `fast`, `balanced`, `detailed`, nhãn Nhanh/Cân bằng/Kỹ hơn. Mặc định `fast`; ánh xạ effort `low`/`medium`/`high` và giới hạn ngữ cảnh từ cấu hình, không đổi provider/model. Mức nhanh ưu tiên câu trả lời ngắn.
- Lưu theo locale: tốc độ, giọng và mức AI. Desktop lưu file JSON nhỏ trong userData qua bridge giới hạn; website dùng localStorage với fallback trong bộ nhớ khi bị chặn. Không lưu nội dung hội thoại hoặc audio vào file tùy chọn.

### Hợp đồng trước khi triển khai

`POST /api/voice-conversation` giữ nguyên request hiện có và thêm `responseMode?: "fast" | "balanced" | "detailed"`. Thiếu trường dùng mặc định trong cấu hình; giá trị khác trả 400 trước khi gọi model. Response JSON gồm `reply`, `feedback`, `correction`, `hint`, `summary` như trước; auth, quyền bài học, giới hạn body và chặn lượt đồng thời giữ nguyên.

Server ánh xạ mức AI thành tùy chọn job có enum được kiểm tra. Job hội thoại được đánh dấu bằng giá trị nội bộ cố định; không nhận nội dung chỉ dẫn hệ thống, đường dẫn file hay cờ CLI tùy ý từ trình duyệt. Broker, client và native runtime đều giữ bounds và enum validation. Job không phải hội thoại giữ cấu hình cũ.

Bridge mới `desktopConversationPreferences` chỉ có `get(locale)` và `set(locale, { rate, voiceURI, responseMode })`. Main kiểm tra cùng cửa sổ/main frame/origin local như speech IPC; không cho Settings, subframe hoặc origin cũ đọc/ghi. Locale và các trường đều được giới hạn, không có API đường dẫn file. Ghi atomic, tuần tự hóa để không mất cập nhật khác locale; dữ liệu lỗi chỉ làm mất tùy chọn, không làm hỏng app.

### Giảm phần chờ kiểm soát được

- Giảm mặc định poll desktop xuống 200 ms; giữ heartbeat, busy flag và bảo vệ lease khi đổi Settings. Broker hỗ trợ `DESKTOP_CODEX_POLL_INTERVAL_MS` khi biến này có trong môi trường backend, nhưng launcher desktop hiện không chuyển biến đó qua whitelist; bản desktop đóng gói dùng mặc định 200 ms.
- Chỉ job hội thoại dùng chỉ dẫn tác vụ ngắn, cố định qua tính năng CLI đã kiểm chứng; không thêm tools hoặc đọc cấu hình Codex cá nhân. Giữ JSON schema và đánh dấu lời học viên/ngữ cảnh là dữ liệu không tin cậy.
- Ngữ cảnh bài học là JSON có sáu phần: `title`, `grammarTheme`, `summary`, `vocabItems`, `grammarPoints`, `dialogueLines`. Mỗi phần có ngân sách riêng từ cấu hình; tóm tắt dài không chiếm hết chỗ của từ vựng, ví dụ ngữ pháp và hội thoại mẫu. Giới hạn kích thước sau khi mã hóa JSON, giữ đầy đủ lịch sử `messages` hợp lệ phục vụ trả lời và tổng kết.
- Không cam kết thời gian model thật khi chỉ có fixture. Không đổi sang provider/model khác hoặc tái sử dụng phiên CLI có trạng thái.

## Kết quả triển khai và xử lý review

- UI có giọng đọc, tốc độ, nghe thử và ba mức AI; danh sách giọng cập nhật khi nạp muộn hoặc biến mất. `use-voice-audio.ts` phân biệt khả năng thu micro với khả năng đọc, chọn đúng locale và chỉ dùng giọng local trên desktop. Đổi tốc độ/giọng khi đang đọc hủy lượt cũ rồi phát lại câu hiện tại một lần; thu micro, chuyển tab hoặc mở Settings hủy phát.
- `desktop/conversation-preferences.cjs` lưu riêng `conversation-preferences.json` trong userData, theo locale, ghi atomic và tuần tự; main chờ ghi xong trước khi thoát. Bridge chỉ nhận ba trường đã kiểm tra và áp dụng kiểm tra cửa sổ/main frame/origin của speech IPC. Website vẫn có localStorage và fallback trong phiên.
- Backend kiểm tra `responseMode`, ánh xạ effort từ cấu hình, truyền metadata đã kiểm tra qua client/broker/native runtime. Chỉ job hội thoại nhận file chỉ dẫn nội bộ; các job khác không nhận cấu hình hội thoại. Poll desktop đóng gói dùng mặc định 200 ms; tùy chọn môi trường của broker chỉ có tác dụng khi backend thực sự nhận biến đó. Cấu hình website giữ mặc định riêng.
- Review phát hiện wrapper PowerShell trên Windows có thể làm sai giá trị `-c` khi JSON-escape đối số native. Đã chuyển wrapper sang giá trị chuỗi trực tiếp `model_reasoning_effort=...` và `model_instructions_file=...`; regression chạy wrapper thật kiểm tra argv, cùng probe CLI `--strict-config` xác nhận cách truyền cấu hình. Không nhận đường dẫn hoặc nội dung chỉ dẫn tùy ý từ UI.
- Review ngữ cảnh đã được xử lý bằng sáu phần JSON với ngân sách riêng; regression kiểm tra cả ba mức, tóm tắt rất dài, giữ từ vựng/ngữ pháp/hội thoại mẫu và đầy đủ lịch sử tổng kết.
- Review tải preferences đã được xử lý bằng khóa sinh lượt AI cho tới khi đọc xong, kiểm tra cả trạng thái nút và handler gửi request. Người dùng vẫn chỉnh lựa chọn được trong lúc chờ; kết quả đọc trễ không ghi đè phần vừa chỉnh. Có regression tái hiện lần đọc chậm này.
- Review sau sửa đạt 9,6/10, không còn blocker theo kết quả reviewer. Phần mã và kiểm chứng bản build cuối đã hoàn tất; bàn giao Git đang chờ.

## Phân công và kiểm chứng

- [x] Scout/UI metadata, chẩn đoán hàng đợi và CLI bằng fixture riêng.
- [x] Review kế hoạch và hợp đồng; phê duyệt 9,6/10, không có blocker.
- [x] Triển khai UI/preferences, native lưu tùy chọn, backend phản hồi, cấu hình giọng/mức AI và poll desktop.
- [x] Xử lý và review lại wrapper Windows, ngữ cảnh sáu phần giữ lịch sử, guard chờ preferences; review cuối 9,6/10, không có blocker.
- [x] Chạy Vitest liên quan: 87 test trong 12 file đều pass; bao gồm validation API/client/broker, preferences/giọng/playback và regression sau review. Các lượt 17 test frontend và 49 test backend là tập con, không cộng thêm vào 87.
- [x] TypeScript hoàn tất với exit code 0 sau các sửa review.
- [x] ESLint trên 29 file source/test đã thay đổi: exit code 0, `release/desktop/conversation-eslint.log` không có lỗi.
- [x] Full native desktop suite trên mã cuối: 69 test, 68 pass, 0 fail, 1 skip cho integration PostgreSQL không bật trong lượt này; có persistence/restart/locale, IPC, timeout/cancel và nhận dạng Windows bằng audio tổng hợp. Bằng chứng: `release/desktop/conversation-desktop-tests.log`.
- [x] Fixture native xác nhận effort low/medium/high, chỉ dẫn gọn, model không đổi, tools rỗng và không rò cấu hình sang job thường. Log cuối đo 53699 → 32402/32408/32404 byte; test ngữ cảnh giữ sáu phần và full history, số đo hàng đợi là fixture riêng đã ghi ở trên. Không đo độ trễ model/provider thật.
- [x] Build Next và stage desktop mới từ mã đã review: exit code 0, `release/desktop/conversation-build.log` xác nhận compile, TypeScript, static pages và stage thành công.
- [x] Development smoke `--speech`: exit code 0, `release/desktop/conversation-ui-development.log`. Có ba giọng English local, lựa chọn giọng/tốc độ, nghe thử, đổi giữa lúc đọc phát lại đúng một lần và bỏ callback cũ; fake micro qua AudioWorklet/Windows dictation tạo bản nháp sửa được, gửi lượt AI và hủy khi đổi tab/Settings. E2E trì hoãn native `get` khóa lượt AI đầu, giữ các control chỉnh được; restart đổi origin vẫn dùng giọng/tốc độ/mức detailed đã lưu ngay lượt đầu. Tổng cộng bảy request provider fixture.
- [x] Build NSIS 0.2.2 thành công, exit code 0; `release/desktop/conversation-installer-build.log` xác nhận tạo installer và blockmap.
- [x] Packaged smoke `--speech` trên binary 0.2.2 mới: exit code 0, `release/desktop/conversation-ui-packaged.log`. Cùng bảy request fixture như development; native `get` trễ vẫn chặn lượt đầu, giữ control chỉnh được và khôi phục giọng/tốc độ/mức detailed/effort high ngay lượt đầu sau restart đổi origin. Giọng local, playback, fake micro, bản nháp sửa được và đường hủy đều pass. Kết nối PostgreSQL thành công được skip vì không bật fixture trong lượt này.
- [x] Kiểm tra hình ảnh UI bản packaged sau smoke: `release/desktop/conversation-preferences-verified.png` và `release/desktop/conversation-controls-crop.png`. Tên giọng, mức AI, tốc độ 0.75× và nút nghe thử hiển thị đủ, không tràn khung điều khiển. Khung YouTube trống do fixture chặn mạng ngoài, không dùng để kết luận lỗi player sản phẩm.
- [x] Audit resource bản 0.2.2: 17 file ASAR, 16 source hash khớp, 4176 resource là file thường, worklet khớp source; không có cấu hình riêng tư hoặc link về máy build. Bằng chứng: `release/desktop/conversation-package-audit.json`.
- [x] Đồng bộ ba hướng dẫn, nhật ký và toàn bộ kế hoạch với bằng chứng cuối; docs-manager xác nhận UTF-8, 18 liên kết, kiểm tra nội dung riêng tư và `git diff --check` đều pass, exit code 0.
- [ ] Commit/push theo ủy quyền hiện có sau khi các kiểm chứng cuối hoàn tất.

Root sở hữu cấu hình chung, native preferences/main/preload và đóng gói. Agent frontend sở hữu helper/hook/component; agent backend sở hữu request/prompt/client/broker/native Codex. Tester và reviewer kiểm chứng độc lập; tài liệu/tiến độ/Git được giao riêng khi mã ổn định.

Lượt build đầu gặp lỗi cache `WasmHash` đã có sẵn. Root đã kiểm tra đường dẫn cache thuộc thư mục build rồi chuyển cache sang vị trí riêng; lượt build lại đã pass. Log còn cảnh báo convention `middleware` bị deprecated, không làm build thất bại. `release/desktop/conversation-vitest.log` xác nhận 87/87 test trong 12/12 file.

Root đã bổ sung E2E cố tình trì hoãn native preference `get`, kiểm tra lượt đầu dùng lựa chọn đã lưu và bảy request fixture. Development smoke đã pass sau hai sửa riêng trong harness: phép so sánh float32 dùng sai số cho phép (`0.65` với `0.649999976`), và probe dùng `getBuiltinModule`/`createRequire` của Node 24.23 thay cho `require` không có trong ngữ cảnh đó. Không đổi mã sản phẩm để xử lý hai lỗi harness. Development và packaged smoke, kiểm tra hình ảnh, build, audit và tài liệu đều hoàn tất. Git còn chờ bằng chứng push; kế hoạch giữ trạng thái đang thực hiện.

Artifact đã tạo: `release/desktop/English AI Summary-Setup-0.2.2.exe`, 282207306 byte, SHA-256 `B2ECBC478E3659206AF8E5CFF6C6ADDE50F16CF67B6F57E51564FAAAEB7326A2`; đã đối chiếu bằng `Get-FileHash` với báo cáo audit. Packaged smoke được chạy riêng sau build, không dùng audit thay cho kiểm thử chạy binary.

## Giới hạn

Chất lượng giọng đọc phụ thuộc giọng Windows cài trên máy. Kết quả tổng hợp, metadata và provider fixture không chứng minh dễ nghe với mọi người, micro thật hoặc thời gian provider thật. CLI Postman trên máy không hỗ trợ `status --json`; chưa truy vấn Context Graph bên ngoài. Phạm vi consumer tìm trong repo gồm UI, script probe, smoke và test; request mới là trường tùy chọn để giữ tương thích.
