# Ứng dụng desktop độc lập

Bản 0.2.2 đóng gói giao diện, backend, SQLite và Codex CLI trong ứng dụng Windows x64, dùng bộ nhận dạng Windows trên máy và thêm chọn giọng đọc, tốc độ, mức phản hồi AI. Không cần nhập địa chỉ website hoặc đăng nhập tài khoản website. Mặc định dữ liệu nằm trên máy; PostgreSQL qua URL riêng là lựa chọn bổ sung.

Điều khiển hội thoại 0.2.2 đã đạt kiểm thử liên quan, smoke Electron development/packaged và audit bộ cài ngày 2026-12-05. Kết quả nền tảng 0.2.0 và sửa nhận dạng 0.2.1 được giữ riêng trong [trạng thái kiểm chứng](#trạng-thái-kiểm-chứng).

## Sử dụng

1. Chạy bộ cài Windows `English AI Summary-Setup-0.2.2.exe`.
2. Mở ứng dụng, giữ **Trên máy này** nếu muốn dùng dữ liệu local.
3. Nhập địa chỉ API hỗ trợ Responses API, model và API key của nhà cung cấp.
4. Mở **Thiết lập nâng cao** nếu cần sửa header bổ sung hoặc thời gian chờ.
5. Có thể bấm **Kiểm tra API** để gửi một yêu cầu JSON thử bằng Codex đi kèm. Thao tác này có thể tính phí và chưa lưu cấu hình.
6. Bấm **Lưu và mở ứng dụng**. Ứng dụng khởi tạo kho dữ liệu rồi mở trang học cá nhân.

Trang chính có tạo bài từ video YouTube, danh sách bài học, điểm và ôn flashcard. Phòng học, liên kết chia sẻ và đăng nhập bằng số điện thoại không xuất hiện trong bản desktop cá nhân. AI và tải phụ đề YouTube vẫn cần Internet.

Đổi cấu hình tại **App → Settings…** hoặc `Ctrl+,`. Dùng **App → Mở thư mục dữ liệu** để mở thư mục dữ liệu của hồ sơ ứng dụng đang chạy.

## Chọn nơi lưu dữ liệu

| Chế độ | Nơi lưu | Cách hoạt động |
|---|---|---|
| Trên máy này, mặc định | `<userData>/data/lessons.db` | SQLite được tạo và mở bởi ứng dụng; không cần cài database ngoài |
| PostgreSQL, tùy chọn | Database và schema trong URL đã nhập | Backend vẫn chạy trên máy; kết nối trực tiếp tới PostgreSQL được chọn |

Dữ liệu local tồn tại qua các lần đóng/mở thông thường. Xóa thư mục dữ liệu ứng dụng sẽ làm mất bài học local và cấu hình; không có đồng bộ hoặc cam kết khôi phục. Việc gỡ/cài lại có giữ dữ liệu hay không phụ thuộc thư mục dữ liệu còn tồn tại. Bản này chưa cung cấp chức năng sao lưu.

Đổi chế độ hoặc URL/schema mở một kho dữ liệu khác. Ứng dụng không tự chép bài học giữa local và PostgreSQL, không nhập dữ liệu từ website. Việc chuyển kho không tự xóa dữ liệu ở kho cũ.

### PostgreSQL tùy chọn

Chọn **PostgreSQL** và nhập URL có tài khoản, mật khẩu, host, cổng, tên database. Ví dụ cấu trúc, không phải cấu hình có thể dùng ngay:

```text
postgresql://USER:PASSWORD@HOST:5432/DATABASE?sslmode=require&schema=english_summary_desktop
```

Host, cổng và yêu cầu SSL lấy từ nhà cung cấp thực tế. Database và tài khoản cần có sẵn; ứng dụng không tự tạo tài khoản/database. Tài khoản cần quyền tạo hoặc cập nhật schema và bảng desktop.

Schema mặc định là `english_summary_desktop`, có thể đổi bằng `?schema=...`. Không chấp nhận `public`, `information_schema` hoặc schema bắt đầu bằng `pg_`. Migration desktop chỉ được áp dụng vào schema đã chọn; không dùng bảng của website.

- **Kiểm tra PostgreSQL** chỉ kết nối và chạy `SELECT 1`; không lưu cấu hình, tạo bảng hoặc chuyển dữ liệu.
- **Lưu và mở ứng dụng** áp dụng migration đã đóng gói rồi mở hồ sơ cá nhân trong schema đó.
- Lỗi PostgreSQL được báo trực tiếp; ứng dụng không âm thầm chuyển sang local.
- Nhập lại cùng URL/schema có thể mở lại dữ liệu PostgreSQL sau khi cài lại ứng dụng. Mật khẩu và quyền truy cập vẫn do nhà cung cấp quản lý.

URL database được che khỏi giao diện đọc Settings; thông tin kiểm tra chỉ hiển thị host, cổng, database và schema. Để trống URL khi đang dùng PostgreSQL sẽ giữ URL đã lưu. Chuyển về local sẽ bỏ URL khỏi cấu hình đang lưu.

## Cấu hình AI

| Thiết lập | Giá trị ban đầu / cách dùng |
|---|---|
| Địa chỉ API | `https://api.xingchiapi.com/v1`; có thể sửa |
| Model | `gpt-6.1-sol`; có thể sửa theo nhà cung cấp |
| API key | Không có key mặc định; nhập tại máy người dùng |
| Header bổ sung | JSON object; mặc định `x-openai-actor-authorization` có giá trị `local-image-extension`; có thể sửa/xóa |
| Thời gian chờ | Ban đầu 120 giây; cho phép 10–600 giây |

Để trống ô key sẽ giữ key đã lưu khi địa chỉ API không đổi. Đổi địa chỉ API cần nhập lại key để tránh gửi key cũ sang nhà cung cấp khác. Giá trị ban đầu không bảo đảm nhà cung cấp tương thích; cần thử bằng key hợp lệ của tài khoản thực tế.

Codex đi kèm được pin `0.173.0`, dùng Responses API và trả JSON theo schema. Các luồng AI gồm tạo bài học từ transcript, chấm viết và hội thoại luyện nói. Tạo bài cần video có phụ đề; đường Codex không phiên âm video không có phụ đề.

Trong **Luyện nói (Voice)**, **Phản hồi AI** có ba mức **Nhanh**, **Cân bằng**, **Kỹ hơn**. Mặc định Nhanh ưu tiên câu ngắn; mức khác dành thêm xử lý và ngữ cảnh. Lựa chọn áp dụng cho lượt gửi kế tiếp, không thay model hoặc provider trong Settings. Thời gian trả lời thực tế còn phụ thuộc mạng và provider.

Không dùng public `/v1/models` làm `model_catalog_url`: cấu hình này của Codex yêu cầu định dạng catalog riêng. Ứng dụng nhận tên model trực tiếp trong Settings.

## Nhận dạng giọng nói trên Windows

Tại **Luyện nói (Voice)**, bấm **Bắt đầu hội thoại**, nghe câu hỏi rồi chọn **Bấm để nói**. Sau khi nói, bấm **Dừng mic để kiểm tra câu**, chờ Windows chuyển âm thanh thành chữ, sửa câu nếu cần rồi bấm **Gửi câu trả lời**. Trạng thái đang mở micro hoặc chuyển chữ có nút **Hủy nhận dạng**. Đổi tab hoặc ẩn trang sẽ hủy lượt nhận dạng hiện tại.

Desktop dùng bộ nhận dạng `System.Speech` được cài trong Windows từ bản 0.2.1. Micro vẫn cần được cấp quyền, nhưng chuyển âm thanh thành chữ không cần API key hoặc dịch vụ nhận dạng trên mạng. Âm thanh chỉ được xử lý trong bộ nhớ, không lưu thành tệp và không gửi tới AI; chỉ nội dung dạng chữ được gửi cho AI khi bấm **Gửi câu trả lời**. Tải lại trang sẽ mất phiên hội thoại hiện tại.

Ứng dụng kiểm tra ngôn ngữ đã cài trước khi bật nút micro. Bài tiếng Anh cần recognizer `en-US`, bài tiếng Trung cần `zh-CN`; có gói này không đồng nghĩa có gói còn lại. Nếu thiếu, vào **Windows Settings → Time & language → Language & region → Language options** của ngôn ngữ tương ứng, tải tính năng **Speech recognition** nếu Windows cung cấp, rồi mở lại ứng dụng. Xem [hướng dẫn ngôn ngữ của Microsoft](https://support.microsoft.com/en-us/windows/hardware/input-devices/manage-the-language-and-keyboard-input-layout-settings-in-windows). Có thể tiếp tục luyện bằng cách gõ câu trả lời khi ngôn ngữ chưa khả dụng.

Giới hạn ghi âm và xử lý được đặt tập trung trong `desktop/speech-runtime.cjs`; giới hạn ban đầu là 60 giây cho một lượt ghi và 30 giây xử lý native. Đây là giới hạn tài nguyên cho câu trả lời ngắn. Kết quả nhận dạng phụ thuộc micro, âm thanh đầu vào và engine ngôn ngữ của Windows; ứng dụng không chấm phát âm.

### Chọn giọng đọc và lưu lựa chọn

**Giọng đọc** chỉ liệt kê giọng local thực có trên máy, cùng ngôn ngữ bài học. Chọn **Tự động** hoặc một giọng cụ thể, rồi bấm **Nghe thử giọng**. Danh sách tự cập nhật khi giọng được tải; thiếu giọng đọc và thiếu bộ nhận dạng micro được báo riêng. Nếu giọng đã lưu không còn, app tạm dùng giọng cùng ngôn ngữ đang có.

**Tốc độ đọc** ban đầu có tám mức từ 0,5× tới 1,5×, mặc định 0,85×. Có thể đổi giọng và tốc độ trong phiên; đang đọc thì câu hiện tại được đọc lại một lần. Tốc độ phát giọng không thay đổi tốc độ phản hồi của AI.

Giọng, tốc độ và mức phản hồi AI được lưu riêng cho từng locale tại `<userData>/conversation-preferences.json`. Tùy chọn này giữ qua mở lại app, không nằm trong database bài học và không đổi theo SQLite/PostgreSQL hoặc cổng runtime. Tệp chỉ chứa lựa chọn phát giọng/mức AI; không chứa nội dung hội thoại, âm thanh hoặc key. Nếu lưu thất bại, có thể tiếp tục dùng lựa chọn trong phiên rồi bấm **Thử lưu lựa chọn**. Xem [hướng dẫn hội thoại](voice-practice.md).

## Dữ liệu và quyền truy cập

API key, header bổ sung và URL PostgreSQL được mã hóa bằng `safeStorage` của Electron trước khi lưu trong `settings.json`. Ứng dụng từ chối lưu bí mật nếu kho mã hóa của hệ điều hành không sẵn sàng. IPC đọc Settings không trả key hoặc URL database. Cơ chế này không mã hóa nội dung bài học trong tệp SQLite.

Giao diện và backend trao đổi nội bộ qua `127.0.0.1`, cổng được hệ điều hành chọn và khóa truy cập mới cho mỗi lần mở. Phiên cá nhân được ứng dụng tạo trong kho đã chọn. Không dùng phiên đăng nhập website. Trang học không có Node.js hoặc API chạy lệnh tùy ý; preload chỉ cung cấp thao tác nhận dạng và đọc/ghi ba tùy chọn hội thoại theo locale. IPC chỉ chấp nhận main frame của cửa sổ học tại origin local hiện tại; không cho chọn đường dẫn tệp. Chỉ cửa sổ Settings nội bộ được gọi IPC thiết lập API/database.

Cầu nối Codex tiếp tục dùng `/api/desktop-worker`, nhưng cả backend và worker đều ở trên máy. Người dùng không nhập địa chỉ server, không cần triển khai website hoặc cấu hình reverse proxy. Xem [runtime nội bộ](desktop-local-runtime.md) và [hợp đồng cầu nối](desktop-worker-api.md).

Mỗi lượt Codex có `CODEX_HOME`, cấu hình và thư mục làm việc tạm riêng. Ứng dụng dùng binary đi kèm, không lấy cấu hình/đăng nhập từ `.codex` cá nhân. Đóng ứng dụng dừng backend và Codex. Nếu hệ điều hành kết thúc cưỡng bức, việc dọn tệp tạm chưa được bảo đảm.

## Giới hạn

- Học và đọc dữ liệu local không phụ thuộc website. Gọi AI và tải phụ đề cần Internet; PostgreSQL từ xa cần kết nối tới database đó.
- PostgreSQL không tạo bản sao local tự động. Nhiều máy dùng cùng URL không cung cấp phòng học hoặc đồng bộ realtime.
- Nhận dạng giọng nói desktop cần engine Windows có đúng ngôn ngữ. Website tiếp tục dùng Web Speech của trình duyệt; desktop không tự chuyển sang dịch vụ đó khi thiếu engine.
- Runtime tắt shell, ứng dụng/MCP, tạo ảnh và web search trong các lượt JSON. Giao diện không cung cấp terminal hoặc agent lập trình.
- Bộ cài chưa có chứng thư ký mã. Chưa kiểm chứng cài NSIS trên máy Windows sạch hoặc nhà cung cấp AI thật bằng key thực.

## Tạo bộ cài

Cần Windows x64, Node.js, pnpm và Internet để tải dependency/runtime đã pin. Người dùng bản phát hành không cần cài riêng Node.js, PostgreSQL, Docker hoặc Codex CLI.

```bash
pnpm install --frozen-lockfile
pnpm desktop:dev
pnpm desktop:test
pnpm desktop:dist
```

`desktop:dev` chuẩn bị bản Next.js desktop, client Prisma và Codex rồi mở Electron. `desktop:dist` tạo NSIS theo phiên bản tại `release/desktop/English AI Summary-Setup-0.2.2.exe`. Build desktop dùng `.next-desktop`, tách khỏi `.next` của web.

Staging đóng gói Next standalone/static/public, hai client Prisma, migration SQL, engine Windows và binary Codex kèm giấy phép. Dependency Next.js được chép thành tệp thường, không giữ junction trỏ về máy build. Hook `afterPack` chép và đối chiếu toàn bộ resource ứng dụng, gồm `node_modules`. Không đóng gói `.env*`, API key, URL database thực hoặc cấu hình Codex cá nhân. Schema desktop và migration được track riêng; không dùng `prisma db push`.

Kiểm tra UI: `pnpm desktop:test:ui`; kiểm tra app đã đóng gói: `node scripts/test-desktop-ui.cjs --packaged`. Thêm `--speech` để kiểm thử đường micro giả lập → PCM → Windows → câu trả lời; ví dụ `node scripts/test-desktop-ui.cjs --packaged --speech`. Fixture giọng nói yêu cầu Windows đã có recognizer và giọng tổng hợp `en-US`; không thu micro thật. Các bài bridge fixture trong `desktop:test:bridge` chỉ kiểm tra hợp đồng worker.

## Trạng thái kiểm chứng

Điều khiển hội thoại **0.2.2** đã được kiểm chứng trên Windows x64 ngày 2026-12-05 theo [kế hoạch hiện tại](../plans/261205-conversation-voice-controls-plan.md):

| Phạm vi 0.2.2 | Kết quả |
|---|---|
| Test frontend, API, client và broker liên quan | 87/87 test trong 12 file đạt |
| Toàn bộ test desktop | 68 đạt, 1 PostgreSQL fixture bỏ qua trong 69 test; không có test thất bại |
| Kiểm tra kiểu, lint và review | TypeScript và ESLint 29 tệp source/test đạt; review cuối không còn blocker được ghi nhận |
| Next.js desktop và staging portable | Build đạt |
| NSIS và audit | Build đạt; 4176 tệp resource thường, ASAR đúng 17 tệp, 16 tệp nguồn có SHA-256 khớp, worklet khớp nguồn; không có `.env*` hoặc symlink/junction |
| Smoke development và packaged | Cả hai đạt; mỗi lần có 7 lượt gọi provider giả lập, kiểm tra giọng/rate/replay, mức AI, micro giả lập, SQLite và dừng backend |
| Preferences và IPC | Lưu theo locale, chặn sender sai; đọc native bị trì hoãn vẫn giữ thao tác UI và chờ lựa chọn đã lưu cho lượt AI đầu tiên sau restart trên origin mới |
| Kiểm tra hình ảnh | Ảnh chụp app đóng gói hiển thị đúng các điều khiển và lựa chọn, không tràn trong kích thước cửa sổ kiểm thử |

Bộ cài **0.2.2**: `release/desktop/English AI Summary-Setup-0.2.2.exe`, **282207306 byte**, SHA-256 `B2ECBC478E3659206AF8E5CFF6C6ADDE50F16CF67B6F57E51564FAAAEB7326A2`.

Đường phát giọng được kiểm bằng tham số/spy, không phát tiếng để chấm chất lượng nghe. Micro dùng audio fixture tổng hợp, không thu người thật; PostgreSQL thành công không được chạy lại trong lượt kiểm chứng 0.2.2. Chưa đo độ trễ provider AI thật hoặc cài NSIS trên máy Windows sạch. Kiểm thử packaged dùng app `win-unpacked` tương ứng bộ cài cuối.

Xem [nhật ký 0.2.2](journals/261205-conversation-voice-controls.md) cho số đo fixture và giới hạn diễn giải.

Các kết quả sau là lịch sử sửa nhận dạng **0.2.1** trên Windows x64 ngày 2026-12-05; không thay cho kiểm chứng tính năng 0.2.2:

| Phạm vi | Kết quả |
|---|---|
| Tái hiện lỗi 0.2.0 | Electron 45.6.1 có constructor, secure context và micro giả lập hoạt động nhưng Web Speech trả `network` |
| Nhận dạng Windows native | 10/10 test đạt, không bỏ qua; âm thanh tổng hợp nhiều câu trả `Hello my friend I learn English everyday`, im lặng trả `no-speech` |
| Phân quyền IPC giọng nói | 3/3 test đạt; chặn cửa sổ Settings, renderer khác, subframe, frame rời và origin cũ |
| Frontend giọng nói và API hội thoại | 40/40 test trong 6 file đạt; gồm chuyển PCM, dọn micro sau hủy, giới hạn worklet và kiểm tra ngôn ngữ |
| Toàn bộ test desktop | 57 đạt, 1 PostgreSQL fixture bỏ qua trong 58 test; không có test thất bại |
| Micro toàn luồng | Development và packaged đều đạt: micro giả → AudioWorklet → Windows → bản nháp → gửi thủ công → trả lời; mỗi lượt chạy có 6 lời gọi provider giả lập trên loopback |
| Dừng micro | Đổi tab và mở Settings giải phóng mọi track, giữ bản nháp; regression hủy đúng lúc cấp mic kiểm tra track được dừng một lần |
| Build và rà soát | TypeScript, lint, Next.js desktop và NSIS đạt; review không còn blocker được ghi nhận |
| Audit resource 0.2.1 | 4175 tệp resource; ASAR đúng 15 tệp allowlist, 14 tệp nguồn có SHA-256 khớp; worklet khớp nguồn, không có `.env*` hoặc symlink/junction |

Bộ cài lịch sử **0.2.1**: `release/desktop/English AI Summary-Setup-0.2.1.exe`, **282198320 byte**, SHA-256 `BBF36698AD672934295FB036251504E41849497DB7128F160269A2FD25ABF5EF`.

Kiểm thử native dùng âm thanh tổng hợp, chưa đo chất lượng giọng người thật hoặc micro trong phòng thực tế. Máy kiểm thử đã có recognizer `en-US`; chưa kiểm chứng nhận dạng tiếng Trung hoặc mọi phiên bản Windows. Tiến độ trong [kế hoạch sửa nhận dạng](../plans/261205-desktop-speech-recognition-fix.md) và [nhật ký](journals/261205-desktop-speech-recognition.md).

Các kết quả dưới đây là lịch sử kiểm chứng nền tảng desktop độc lập **0.2.0**, không thay thế kiểm thử đường micro của 0.2.1. Kiểm thử Electron dùng hồ sơ dữ liệu tạm riêng, binary Codex native đi kèm và provider giả lập trên loopback:

| Phạm vi | Kết quả |
|---|---|
| Toàn bộ test desktop | 45/45 đạt, không bỏ qua; chạy tuần tự với PostgreSQL fixture riêng |
| Settings | 10/10 test đạt |
| LocalApplication | 11/11 test đạt |
| Middleware desktop | 33/33 test đạt |
| Nhóm Vitest auth, worker và AI liên quan | 56/56 test trong 9 file đạt |
| Middleware và route worker sau sửa Origin loopback | 41/41 test trong 2 file đạt; số này có phần trùng nhóm Vitest bên trên |
| Đóng gói dependency | 6/6 regression test đạt cho staging portable và hook `afterPack` |
| Giao diện desktop | TypeScript và lint phạm vi thay đổi đạt |
| Build Next.js desktop và staging | Đạt; audit staging không có `.env*`; còn cảnh báo middleware deprecated đã có trước |
| Database native | 6/6 test, không bỏ qua; gồm SQLite và PostgreSQL fixture trong `tests/desktop/database.test.cjs` |
| PostgreSQL native | Probe chỉ đọc, schema riêng, hồ sơ sau cài lại và không sửa `public` đạt trên fixture loopback; chưa thử nhà cung cấp public/SSL thực tế |
| SQLite native Windows | Migration, JSON, quan hệ/flashcard, cascade và dữ liệu sau restart đạt; runtime di chuyển/đường dẫn có dấu, khoảng trắng đạt |
| Electron development và packaged | Cả hai đạt toàn luồng với hồ sơ mới: không website/đăng nhập, mã hóa Windows, SQLite qua restart, JSON, lưu từ vựng, ôn flashcard, chấm viết và hội thoại qua Codex native; mỗi lần chạy có 4 lượt gọi provider giả lập; xác thực HTTP/Origin và dừng backend đạt |
| PostgreSQL qua Settings trong Electron | Đạt kiểm tra chỉ đọc trước khi lưu, mã hóa URL, lưu và mở lại kho PostgreSQL, đổi về local giữ nguyên flashcard; không tự chép dữ liệu giữa hai kho |
| Review độc lập | Không còn blocker được ghi nhận trong phạm vi thay đổi desktop |
| NSIS 0.2.0 | Build thành công; kiểm thử packaged chạy app `win-unpacked` tương ứng bộ cài cuối |
| Audit resource cuối | 4175 tệp resource; ASAR đúng 12 tệp allowlist, 11 tệp runtime/giao diện có SHA-256 khớp nguồn; không có `.env*`, cấu hình riêng tư hoặc symlink/junction |

Bộ cài lịch sử **0.2.0**, `release/desktop/English AI Summary-Setup-0.2.0.exe`, có dung lượng **282189201 byte** (khoảng 269,12 MiB), SHA-256 `EAE273E7A22B5DA012C8241D9F0A5096BD453DD109E8BD1A6BD75CCA832ACDE3`. Đây không phải hash của bản 0.2.1 hoặc 0.2.2.

Chưa kiểm chứng nhà cung cấp AI thật bằng key thực, PostgreSQL public/SSL thực tế hoặc cài NSIS trên máy Windows sạch. Kiểm thử packaged không thay thế kiểm thử trình cài đặt trên máy sạch.

Chi tiết tiến độ trong [kế hoạch standalone](../plans/261205-desktop-standalone-plan.md) và [nhật ký triển khai](journals/261205-desktop-standalone.md).

## Xử lý trục trặc

| Hiện tượng | Kiểm tra |
|---|---|
| Không mở được dữ liệu local | Quyền ghi thư mục dữ liệu và lỗi khởi tạo được hiển thị; giữ tệp dữ liệu để kiểm tra |
| PostgreSQL không kết nối được | URL, mạng, SSL, tài khoản và quyền schema desktop; dùng nút kiểm tra kết nối |
| Không thấy bài sau khi đổi nơi lưu | Kiểm tra đúng chế độ, database và schema; ứng dụng không tự chuyển dữ liệu |
| Kiểm tra API thất bại | API key, URL, tên model và hỗ trợ Responses API/JSON schema |
| Đổi API URL rồi không lưu được | Nhập lại key dành cho URL mới |
| Hết thời gian chờ | Kiểm tra mạng/API; tăng thời gian trong Settings nếu phù hợp |
| Thiếu runtime đi kèm | Cài lại bộ cài đầy đủ; không thay bằng CLI cá nhân |
| Video không có phụ đề | Chọn video có phụ đề |
| Bản desktop 0.2.0 báo dịch vụ nhận dạng mất kết nối | Lỗi thuộc đường Web Speech của Electron; dùng bản từ 0.2.1 với nhận dạng Windows |
| Windows chưa có gói nhận dạng của ngôn ngữ đang học | Tải Speech recognition trong Language options của đúng ngôn ngữ rồi mở lại ứng dụng; có thể gõ trong lúc chưa có gói |
| Micro bị từ chối hoặc không tìm thấy | Cho phép ứng dụng truy cập micro trong Windows, kiểm tra thiết bị và ứng dụng khác đang dùng micro |
| Chưa nghe rõ hoặc xử lý quá thời gian | Ghi lại câu ngắn, kiểm tra âm lượng micro và tiếng ồn; vẫn có thể sửa hoặc gõ câu trả lời trước khi gửi |
| Không có giọng đọc cho bài học | Kiểm tra gói giọng đọc cùng ngôn ngữ trên Windows; giọng đọc và recognizer micro là hai khả năng riêng |
| Lựa chọn giọng/tốc độ chưa lưu được | Giữ lựa chọn trong phiên rồi bấm **Thử lưu lựa chọn**; kiểm tra quyền ghi thư mục dữ liệu ứng dụng |

Thông báo lỗi không chứa log CLI, prompt hoặc key. Ứng dụng chỉ xin quyền micro khi giao diện nội bộ yêu cầu ghi âm.
