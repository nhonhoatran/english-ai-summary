# Cầu nối Codex desktop

Trong desktop độc lập 0.2.0, endpoint `/api/desktop-worker` chạy trong backend đi kèm trên `127.0.0.1`; Electron và Codex trao đổi hoàn toàn trong máy. Người dùng không nhập URL website, không cần triển khai server hoặc reverse proxy. Xem [runtime nội bộ](desktop-local-runtime.md).

Hợp đồng bên dưới được giữ dùng chung với bản web và cầu nối desktop cũ. Endpoint dùng runtime Node.js, cùng origin với giao diện đang chạy. Không nhận API key, đường dẫn executable, tham số CLI hay cấu hình máy khách qua endpoint này.

## Xác thực

- Mọi thao tác cần cookie phiên hợp lệ. Bản web dùng phiên đăng nhập; desktop độc lập được tạo phiên cá nhân khi mở kho dữ liệu, không có bước đăng nhập website.
- Desktop độc lập còn kiểm tra khóa `x-desktop-access`, Host và Origin của runtime loopback trước khi vào endpoint. Khóa này khác token worker và đổi mỗi lần mở ứng dụng.
- Poll, hoàn tất và hủy worker cần thêm `Authorization: Bearer <token>` do thao tác đăng ký trả về. Token ngẫu nhiên 256 bit, gắn với user hiện tại, chỉ giữ trong bộ nhớ app và server.
- Nếu request có `Origin`, origin phải trùng origin của URL request; không bật CORS.
- Request tạo bài/chấm viết/hội thoại từ app có header `x-desktop-worker: <token>`. Server xác thực user sở hữu token trước khi giao job. Header thiếu giữ nguyên nhà cung cấp web; header sai hoặc hết hạn báo lỗi, không chuyển sang CLI của server.
- Response có `Cache-Control: no-store`.

## Thao tác

| Phương thức | Nội dung | Kết quả |
|---|---|---|
| POST | JSON `{ "action": "register", "timeoutMs": 120000 }`; `timeoutMs` tùy chọn | `201 { "token": "...", "pollIntervalMs": 1000, "jobTimeoutMs": 130000 }` |
| GET | Bearer token và cookie; thêm `?busy=1` khi CLI đang xử lý job | `200 { "job": null }` khi bận/hết việc, hoặc `{ "job": { "id": "...", "prompt": "...", "jsonSchema": {} } }` |
| POST | JSON `{ "action": "complete", "jobId": "...", "output": "{...}" }` | `200 { "ok": true }` |
| POST | JSON `{ "action": "complete", "jobId": "...", "error": true }` | `200 { "ok": true }`; request AI nhận lỗi chung, không có log CLI |
| DELETE | Bearer token và cookie | `200 { "ok": true }`; hủy toàn bộ job đang chờ của worker |

Poll trả ngay. Một job chỉ được giao một lần. App poll với `?busy=1` trong lúc CLI đang chạy: server gia hạn heartbeat, trả `job: null` và giữ nguyên job kế tiếp trong hàng chờ. Khi CLI rảnh, app poll không có `busy` để nhận việc tiếp theo. Kết quả chỉ được chấp nhận cho job đã giao và đúng worker; hoàn tất lần hai hoặc job đã hết hạn trả `409`. Server kiểm tra JSON hợp lệ, caller tiếp tục validate schema nghiệp vụ trước khi lưu dữ liệu.

Body POST tối đa 2 MiB; kết quả JSON và payload job cũng giới hạn theo cấu hình server. Không trả prompt, token hay thông tin CLI trong lỗi.

## Mã lỗi

- `400`: JSON hoặc tham số không hợp lệ.
- `401`: thiếu/hết phiên đăng nhập hoặc thiếu/sai định dạng Bearer token.
- `403`: origin khác hoặc token thuộc user khác.
- `409`: worker không còn hoạt động, job sai/đã hoàn tất/hết hạn/chưa được giao.
- `413`: body hoặc kết quả quá lớn.
- `415`: POST không có content type JSON.
- `429`: vượt giới hạn worker hoặc job đang chờ.
- `500`: lỗi nội bộ với thông báo chung.

## Cấu hình broker dùng chung

Giá trị dưới đây là mặc định kỹ thuật và có thể thay bằng biến môi trường. Giới hạn byte, số worker và số job nhằm chặn việc giữ bộ nhớ không giới hạn.

| Biến | Mặc định |
|---|---|
| `DESKTOP_CODEX_IDLE_TIMEOUT_MS` | 30000 |
| `DESKTOP_CODEX_JOB_TIMEOUT_MS` | 120000 |
| `DESKTOP_CODEX_POLL_INTERVAL_MS` | 1000 |
| `DESKTOP_CODEX_MAX_WORKERS` | 256 |
| `DESKTOP_CODEX_MAX_WORKERS_PER_USER` | 4 |
| `DESKTOP_CODEX_MAX_PENDING_JOBS` | 64 |
| `DESKTOP_CODEX_MAX_PENDING_PER_WORKER` | 2 |
| `DESKTOP_CODEX_MAX_PAYLOAD_BYTES` | 2097152 |

`timeoutMs` đăng ký cho phép 10000–600000 ms; server cộng 10000 ms cho giao/nhận kết quả. Timeout tối đa và khoảng bù là giới hạn giao thức để tránh giữ request vô thời hạn. Body POST luôn có trần 2 MiB dù cấu hình payload lớn hơn.

Bridge giữ queue trong bộ nhớ một server process. Khởi động lại process làm token cũ hết hiệu lực; app đăng ký lại. Desktop độc lập chạy một backend nội bộ. Với triển khai web nhiều process/replica, cần sticky routing hoặc broker chung trước khi sử dụng cầu nối cũ.

Hợp đồng worker không yêu cầu thay đổi schema database. Migration SQLite/PostgreSQL của desktop độc lập thuộc [runtime lưu trữ](desktop-local-runtime.md), không thuộc giao thức này.
