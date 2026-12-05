# Luyện hội thoại giọng nói

## Sử dụng

Mở bài học đã xử lý xong, chọn **Luyện nói (Voice)**. Tính năng có cả trong bài cá nhân và lớp học; hội thoại của mỗi người là riêng, không phát lên phòng học.

1. Chọn độ khó, số lượt trả lời và tốc độ đọc rồi chọn **Bắt đầu hội thoại**.
2. AI mở đầu bằng một câu liên quan nội dung bài học.
3. Chọn **Bấm để nói**, nói câu trả lời rồi chọn **Dừng mic để kiểm tra câu**.
4. Sửa chữ nhận dạng nếu cần, chọn **Gửi câu trả lời**. Cũng có thể gõ trực tiếp.
5. AI tiếp lời; góp ý và cách nói sửa lại xuất hiện dưới câu trả lời.
6. Chọn **Kết thúc và xem góp ý** để nhận tổng kết. Có thể kết thúc sớm sau lượt trả lời đầu tiên.

**Nghe lại** đọc lại từng câu AI. **Gợi ý trả lời** hiện mẫu câu cho lượt hiện tại. Chuyển tab, ẩn trang hoặc rời trang sẽ dừng mic và giọng đọc. Chuyển bài hoặc tải lại trang sẽ mất phiên hiện tại.

## Vận hành và giới hạn

- API `/api/voice-conversation` dùng Codex CLI trực tiếp, cùng `CODEX_CLI_PATH`, `CODEX_MODEL`, `CODEX_TIMEOUT_MS` hiện tại. Cần CLI đã đăng nhập trên máy chạy server. Không dùng API key voice riêng và không chuyển sang Gemini/OpenCode khi lỗi.
- Trình duyệt thực hiện nhận dạng và đọc giọng nói; tùy trình duyệt/hệ điều hành mà có hoặc không hỗ trợ, và có thể cần dịch vụ mạng của trình duyệt. Mic cần HTTPS hoặc localhost cùng quyền truy cập microphone. Đây không phải chế độ offline.
- Ứng dụng không thu/lưu file âm thanh. Chỉ chữ nhận dạng đã được người học gửi mới đi qua server và Codex. Việc xử lý/lưu dữ liệu của dịch vụ trình duyệt và Codex tuân theo cấu hình, chính sách tương ứng.
- Chấm nội dung/ngữ pháp qua chữ, không đánh giá phát âm.
- Phiên chỉ lưu trong bộ nhớ trang, chưa có chức năng tiếp tục sau tải lại hay đồng bộ hội thoại giữa thiết bị.
- Mỗi lượt vẫn khởi động Codex CLI nên có độ chờ. Một request Codex tại một thời điểm cho mỗi người dùng, trong cùng tiến trình server; không phải bộ giới hạn phân tán cho nhiều instance.
- Các mặc định và giới hạn tài nguyên đặt trong `src/lib/voice/conversation-config.ts`; độ khó, độ dài và tốc độ cho phép chỉnh trên UI. Cấu hình file cần triển khai lại khi sửa.
- API xác thực người dùng và quyền sở hữu/thành viên lớp học, lấy ngữ cảnh từ DB, giới hạn payload và kiểm tra schema phản hồi. Lỗi trả về không chứa log CLI hoặc prompt.

## Kiểm tra

Test tự động bao gồm hợp đồng lượt hội thoại, giới hạn dữ liệu, quyền truy cập, dữ liệu bài từ server, nội dung lỗi được che, kết thúc phiên và chặn request đồng thời. Kiểm tra mic/loa thật phải thực hiện trên trình duyệt được hỗ trợ với quyền mic đã cấp; không suy ra chất lượng nhận dạng từ test dữ liệu.

Có thể thử trực tiếp Codex bằng bài mẫu tổng hợp, không đọc/ghi DB:

```sh
node --env-file=.env --conditions=react-server --import tsx scripts/probe-voice-conversation.ts
```

Lệnh gọi lần lượt mở đầu, tiếp lời và tổng kết, in thời gian cùng kết quả đã kiểm tra schema. Đây là lượt gọi model thật, cần đăng nhập Codex và tính vào giới hạn sử dụng tương ứng.
