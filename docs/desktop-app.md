# Ứng dụng desktop Windows

Ứng dụng Windows x64 mở website English AI Summary và chạy bản Codex CLI đi kèm trên máy người dùng. API key và cấu hình AI được lưu riêng trong ứng dụng; không cần cài hoặc đăng nhập Codex CLI cá nhân.

Website, tài khoản, bài học và PostgreSQL vẫn ở server. Đây chưa phải bản chạy offline hoặc bản có backend/database local. Server phải được cập nhật để có endpoint `/api/desktop-worker` trước khi dùng tính năng AI từ desktop.

## Sử dụng

1. Cài `English AI Summary-Setup-0.1.0.exe` trên Windows x64.
2. Mở ứng dụng, nhập địa chỉ website đã triển khai, ví dụ `https://english-summary.example.com`. Dùng địa chỉ gốc, không có đường dẫn con, query hoặc thông tin đăng nhập trong URL.
3. Nhập địa chỉ API hỗ trợ Responses API, model và API key của nhà cung cấp.
4. Mở **Thiết lập nâng cao** nếu cần sửa header bổ sung hoặc thời gian chờ.
5. Bấm **Kiểm tra API** để chạy một yêu cầu JSON thử bằng Codex đi kèm. Thao tác này gửi yêu cầu tới nhà cung cấp và có thể tính phí; chưa lưu thiết lập.
6. Bấm **Lưu và kết nối**, sau đó đăng nhập website như bình thường. Trong menu **App**, trạng thái **Codex sẵn sàng** cho biết cầu nối đã đăng ký được với server.

Đổi cấu hình tại **App → Settings…** hoặc `Ctrl+,`. Để trống ô key để giữ key đã lưu khi địa chỉ API không đổi. Khi đổi địa chỉ API, cần nhập lại key để tránh gửi key cũ sang nhà cung cấp khác.

| Thiết lập | Giá trị ban đầu / cách dùng |
|---|---|
| Địa chỉ website | Cần nhập URL server đang dùng |
| Địa chỉ API | `https://api.xingchiapi.com/v1`; có thể sửa |
| Model | `gpt-6.1-sol`; có thể sửa theo nhà cung cấp |
| API key | Không có key mặc định; nhập tại máy người dùng |
| Header bổ sung | JSON object; mặc định `x-openai-actor-authorization` có giá trị `local-image-extension`; có thể sửa/xóa |
| Thời gian chờ | Ban đầu 120 giây; cho phép 10–600 giây |

Các giá trị ban đầu không bảo đảm nhà cung cấp tương thích. Kiểm tra bằng key hợp lệ của tài khoản thực tế. Không dùng public `/v1/models` làm `model_catalog_url`: cấu hình này của Codex yêu cầu định dạng catalog riêng. Ứng dụng nhận tên model trực tiếp trong Settings.

## Dữ liệu và quyền truy cập

Key và header bổ sung được mã hóa bằng `safeStorage` của Electron trước khi lưu vào `settings.json` trong thư mục dữ liệu ứng dụng. Ứng dụng từ chối lưu key nếu kho mã hóa của hệ điều hành không sẵn sàng. Key được truyền cho tiến trình Codex qua biến môi trường riêng, không gửi về website và không trả lại qua IPC đọc Settings.

Mỗi lượt chạy có `CODEX_HOME`, cấu hình và thư mục làm việc tạm riêng; dữ liệu tạm được dọn sau khi hoàn tất. Ứng dụng không tìm executable trong `PATH`, không sao chép cấu hình hoặc đăng nhập từ `.codex` cá nhân. Đóng ứng dụng hoặc mất cầu nối sẽ hủy tiến trình Codex đang chạy. Nếu hệ điều hành kết thúc cưỡng bức ứng dụng, việc dọn tệp tạm chưa được bảo đảm.

Đăng nhập và cookie website được giữ theo hồ sơ Electron trên máy tính này. Trang website không có Node.js/preload hay API chạy lệnh; chỉ cửa sổ Settings nội bộ được gọi IPC thiết lập.

## Cách kết nối với server

Server chuẩn bị prompt và JSON schema sau khi kiểm tra đăng nhập/quyền truy cập. Desktop nhận job qua HTTPS cùng origin, gọi Codex local rồi gửi JSON kết quả về server. Server tiếp tục kiểm tra schema nghiệp vụ và lưu bài học/kết quả như bản web.

Token cầu nối gắn với user đăng nhập và chỉ giữ trong bộ nhớ. Request AI từ desktop có token riêng; token hết hạn hoặc mất kết nối báo lỗi, không âm thầm chuyển sang CLI/API của server. Request từ browser thông thường vẫn dùng nhà cung cấp đã cấu hình trên server.

Queue hiện nằm trong **một server process**. Khởi động lại process làm mất job đang chờ. Chạy nhiều replica/process cần sticky routing cho toàn bộ request của một worker hoặc bổ sung broker chung; không dùng load balancing ngẫu nhiên cho cầu nối hiện tại. Reverse proxy cần cho phép request tạo bài học kéo dài tới thời gian chờ đã chọn. Xem [hợp đồng và cấu hình cầu nối](desktop-worker-api.md).

## Tính năng và giới hạn

- Codex đi kèm được pin `0.173.0`, dùng Responses API và trả JSON có schema. Các luồng được nối: tạo bài học từ transcript, chấm viết và hội thoại luyện nói.
- Tạo bài bằng Codex cần video có phụ đề. Không có phụ đề sẽ báo lỗi; không gửi video cho Codex để phiên âm.
- Runtime tắt công cụ shell, ứng dụng/MCP, tạo ảnh và web search cho các lượt JSON. Bản này không cung cấp terminal, agent lập trình, goals hoặc tạo ảnh trong giao diện.
- Việc nhận dạng giọng nói còn phụ thuộc hỗ trợ Web Speech API của Electron/hệ điều hành. Có HTTPS hoặc localhost chưa đủ để bảo đảm mọi thiết bị nhận dạng giọng nói được.
- Bộ cài chưa có chứng thư ký mã; Windows có thể hiện cảnh báo nhà phát hành chưa được xác minh.
- API provider thật chưa được kiểm chứng bằng key thực. Kiểm thử tự động dùng Responses API giả lập trên loopback, không dùng key đã xuất hiện trong hội thoại.

## Tạo bộ cài

Cần môi trường build Windows x64 với Node.js, pnpm và internet để tải các dependency/runtime đã pin. Người cài bản phát hành không cần cài Node.js, pnpm hoặc Codex CLI riêng.

```bash
pnpm install --frozen-lockfile
pnpm desktop:test
pnpm desktop:dist
```

Bộ cài NSIS được tạo trong `release/desktop/`. Build stage chỉ sao chép danh sách tệp runtime desktop vào thư mục tạm ngoài pnpm workspace để không thu gom dependency của web vào ASAR. Lệnh `pnpm desktop:dev` mở ứng dụng ở chế độ phát triển, không cần build Next.js vì website vẫn chạy từ server đã cấu hình. Bước stage lấy native Codex từ package chính thức đã khóa trong lockfile, kèm `LICENSE`, `NOTICE` và manifest phiên bản/hash.

Không sao chép `.env`, API key, database URL hoặc cấu hình Codex cá nhân vào bộ cài. Build server web riêng theo quy trình hiện có; desktop không tự deploy server hoặc chạy migration.

## Kiểm chứng bản ngày 2026-12-05

Bộ cài `English AI Summary-Setup-0.1.0.exe` đã build thành công, dung lượng 221624443 byte. SHA-256: `668F52B4174539583B91632BDDE0EDF8537F4122FEEE762EFB2C648486A34EE2`.

ASAR cuối chỉ chứa 9 tệp runtime trong allowlist; không chứa `node_modules`, `.env` hoặc cấu hình cá nhân. Native Codex và giấy phép được đặt ngoài ASAR trong resources.

Các lệnh kiểm tra có thể chạy lại trên Windows:

```bash
pnpm desktop:test
pnpm desktop:test:ui
node scripts/test-desktop-ui.cjs --packaged
pnpm desktop:test:bridge
pnpm desktop:test:bridge --native
node scripts/test-desktop-bridge.cjs --production --native
```

Lệnh bridge `--production` cần có Next.js production build thành công trước đó (`pnpm build`); script dùng cấu hình fixture riêng, không chạy migration.

`desktop:test` đạt 17/17 test; nhóm Vitest liên quan đạt 50 test trong 8 file. Kiểm thử UI cả chế độ phát triển và app đã đóng gói kiểm tra thao tác Settings, probe qua CLI thực tới provider giả lập, mã hóa/lưu/đọc lại key bằng DPAPI, header worker và website không có preload. Bridge HTTP đạt 7 nhóm kiểm tra trên Next.js development với JSON fixture/CLI native và 7/7 trên Next.js production với CLI native. Kiểm thử production xác nhận các bundle API/chấm viết dùng chung queue broker. TypeScript, lint phạm vi thay đổi và build Next.js production đạt; build còn cảnh báo middleware deprecated đã có trước thay đổi này.

Đây là kiểm chứng với fixture loopback và app unpacked cuối của bộ cài; chưa thử provider thật bằng key thực hoặc cài NSIS trên một máy Windows sạch.

## Xử lý trục trặc

| Hiện tượng | Kiểm tra |
|---|---|
| Chờ đăng nhập / kết nối server | Đăng nhập website; server có `/api/desktop-worker`; reverse proxy không chặn endpoint; các request đến cùng process |
| Kiểm tra API thất bại | API key, URL, tên model và hỗ trợ Responses API/JSON schema của nhà cung cấp |
| Đổi API URL rồi không lưu được | Nhập lại key dành cho URL mới |
| Hết thời gian chờ | Kiểm tra mạng/API; tăng thời gian trong Settings nếu phù hợp |
| Thiếu runtime Codex | Cài lại bộ cài đầy đủ; không trỏ sang CLI cá nhân để thay thế |
| Video không có phụ đề | Chọn video có phụ đề; đường Codex không phiên âm video |

Thông báo lỗi không chứa log CLI, prompt hoặc key. Ứng dụng chỉ xin quyền micro khi website đã cấu hình yêu cầu ghi âm.
