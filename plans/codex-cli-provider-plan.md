# Tích hợp Codex CLI làm nguồn tạo bài học

## Mục tiêu

Cho phép ứng dụng local dùng phiên đăng nhập Codex CLI để phân tích phụ đề và tạo bài học có cấu trúc. Giữ nguyên khả năng dùng Gemini ở các môi trường đang cấu hình Gemini.

## Phạm vi

1. Thêm cấu hình chọn `gemini` hoặc `codex-cli`; cấu hình đường dẫn CLI, model tùy chọn và thời hạn chạy.
2. Thêm adapter gọi `codex exec` bằng prompt qua stdin, JSON Schema qua file tạm, kết quả qua `--output-last-message`; chạy trong thư mục tạm với sandbox chỉ đọc.
3. Ở chế độ `codex-cli`, không gọi Gemini hoặc OpenCode làm dự phòng. Nếu video thiếu phụ đề, trả lỗi rõ ràng thay vì yêu cầu CLI tự đoán nội dung video.
4. Cập nhật ví dụ cấu hình và hướng dẫn cài/đăng nhập Codex CLI; kiểm thử chọn provider, lỗi tiến trình và các đường xử lý hiện có.

## Điều kiện hoàn tất

- Chọn `AI_PROVIDER=codex-cli` không đòi hỏi `GEMINI_API_KEY`.
- Codex CLI nhận JSON Schema và output vẫn qua kiểm tra Zod hiện có.
- Lỗi timeout, CLI chưa cài/đăng nhập hoặc thiếu phụ đề được chuyển thành lỗi an toàn, dễ hiểu.
- Chế độ Gemini hiện tại và các kiểm thử liên quan tiếp tục hoạt động.
- Cập nhật README, chạy typecheck, lint và bộ kiểm thử phù hợp.

## Rà soát kế hoạch

- Phân tích phụ đề là phần phù hợp để chuyển sang Codex CLI; video không phụ đề cần nguồn transcript riêng.
- Không thay đổi schema hoặc dữ liệu lưu trữ, nên không cần migration.
- Giá trị vận hành (provider, CLI path, model, timeout) được cấu hình qua environment; mặc định chỉ dùng để giữ tương thích.
