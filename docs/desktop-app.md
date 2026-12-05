# Ứng dụng desktop độc lập

Bản 0.2.0 đóng gói giao diện, backend, SQLite và Codex CLI trong ứng dụng Windows x64. Không cần nhập địa chỉ website hoặc đăng nhập tài khoản website. Mặc định dữ liệu nằm trên máy; PostgreSQL qua URL riêng là lựa chọn bổ sung.

Triển khai và bộ cài 0.2.0 đã được kiểm chứng ngày 2026-12-05 bằng Electron development và app đóng gói, với provider AI giả lập và PostgreSQL fixture riêng. Xem [kết quả và giới hạn kiểm chứng](#trạng-thái-kiểm-chứng).

## Sử dụng

1. Chạy bộ cài `English AI Summary-Setup-0.2.0.exe`.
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

Không dùng public `/v1/models` làm `model_catalog_url`: cấu hình này của Codex yêu cầu định dạng catalog riêng. Ứng dụng nhận tên model trực tiếp trong Settings.

## Dữ liệu và quyền truy cập

API key, header bổ sung và URL PostgreSQL được mã hóa bằng `safeStorage` của Electron trước khi lưu trong `settings.json`. Ứng dụng từ chối lưu bí mật nếu kho mã hóa của hệ điều hành không sẵn sàng. IPC đọc Settings không trả key hoặc URL database. Cơ chế này không mã hóa nội dung bài học trong tệp SQLite.

Giao diện và backend trao đổi nội bộ qua `127.0.0.1`, cổng được hệ điều hành chọn và khóa truy cập mới cho mỗi lần mở. Phiên cá nhân được ứng dụng tạo trong kho đã chọn. Không dùng phiên đăng nhập website. Trang học không có Node.js/preload hoặc API chạy lệnh; chỉ cửa sổ Settings nội bộ được gọi IPC thiết lập.

Cầu nối Codex tiếp tục dùng `/api/desktop-worker`, nhưng cả backend và worker đều ở trên máy. Người dùng không nhập địa chỉ server, không cần triển khai website hoặc cấu hình reverse proxy. Xem [runtime nội bộ](desktop-local-runtime.md) và [hợp đồng cầu nối](desktop-worker-api.md).

Mỗi lượt Codex có `CODEX_HOME`, cấu hình và thư mục làm việc tạm riêng. Ứng dụng dùng binary đi kèm, không lấy cấu hình/đăng nhập từ `.codex` cá nhân. Đóng ứng dụng dừng backend và Codex. Nếu hệ điều hành kết thúc cưỡng bức, việc dọn tệp tạm chưa được bảo đảm.

## Giới hạn

- Học và đọc dữ liệu local không phụ thuộc website. Gọi AI và tải phụ đề cần Internet; PostgreSQL từ xa cần kết nối tới database đó.
- PostgreSQL không tạo bản sao local tự động. Nhiều máy dùng cùng URL không cung cấp phòng học hoặc đồng bộ realtime.
- Nhận dạng giọng nói còn phụ thuộc Web Speech API của Electron/hệ điều hành; localhost không bảo đảm mọi thiết bị đều hỗ trợ.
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

`desktop:dev` chuẩn bị bản Next.js desktop, client Prisma và Codex rồi mở Electron. `desktop:dist` tạo NSIS tại `release/desktop/English AI Summary-Setup-0.2.0.exe`. Build desktop dùng `.next-desktop`, tách khỏi `.next` của web.

Staging đóng gói Next standalone/static/public, hai client Prisma, migration SQL, engine Windows và binary Codex kèm giấy phép. Dependency Next.js được chép thành tệp thường, không giữ junction trỏ về máy build. Hook `afterPack` chép và đối chiếu toàn bộ resource ứng dụng, gồm `node_modules`. Không đóng gói `.env*`, API key, URL database thực hoặc cấu hình Codex cá nhân. Schema desktop và migration được track riêng; không dùng `prisma db push`.

Kiểm tra UI: `pnpm desktop:test:ui`; kiểm tra app đã đóng gói: `node scripts/test-desktop-ui.cjs --packaged`. Các bài bridge fixture trong `desktop:test:bridge` kiểm tra hợp đồng worker và không thay thế kiểm thử khởi động độc lập của bản 0.2.0.

## Trạng thái kiểm chứng

Kết quả ghi nhận trên Windows x64 ngày 2026-12-05. Kiểm thử Electron dùng hồ sơ dữ liệu tạm riêng, binary Codex native đi kèm và provider giả lập trên loopback:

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

Bộ cài `release/desktop/English AI Summary-Setup-0.2.0.exe` có dung lượng **282189201 byte** (khoảng 269,12 MiB), SHA-256 `EAE273E7A22B5DA012C8241D9F0A5096BD453DD109E8BD1A6BD75CCA832ACDE3`.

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

Thông báo lỗi không chứa log CLI, prompt hoặc key. Ứng dụng chỉ xin quyền micro khi giao diện nội bộ yêu cầu ghi âm.
