# Luyện hội thoại giọng nói theo bài học

Thiết kế đã được chấp thuận trong cuộc trao đổi ngày 2026-12-03.

## Phạm vi

- Tab luyện nói trong bài học cá nhân và lớp học; mỗi người có phiên riêng.
- Trình duyệt nhận dạng giọng nói và đọc câu; người học duyệt/sửa chữ trước khi gửi.
- API xác thực quyền truy cập bài học, lấy ngữ cảnh từ DB và dùng Codex CLI đang đăng nhập.
- Mỗi lượt trả một câu tiếp chuyện, góp ý và gợi ý; kết thúc trả tổng kết dựa trên hội thoại.
- Độ khó, tốc độ đọc và độ dài phiên chỉnh trên UI. Giới hạn kỹ thuật đặt trong config.
- Không lưu âm thanh; lịch sử phiên chỉ nằm trong bộ nhớ trang, tải lại sẽ mất. Chưa thay DB.

## Trình tự

1. Kiểm tra cấu trúc bài học, quyền truy cập và API trình duyệt.
2. Thêm hợp đồng dữ liệu, cấu hình và API hội thoại với Codex.
3. Thêm UI luyện nói, vòng đời mic/audio, tích hợp cả hai màn hình.
4. Kiểm thử quyền truy cập, schema, luồng lượt nói; typecheck/lint; rà soát độc lập.

## Điều kiện hoàn tất

- Không gửi request khi mic chưa dừng hoặc AI đang nói; dừng mic/audio khi rời tab.
- Có báo lỗi, gửi lại, nghe lại, gợi ý và sửa bản nhận dạng; không mất câu khi request lỗi.
- Không lộ log CLI chứa prompt qua API; không gọi provider dự phòng.
- Không tuyên bố chấm phát âm. Thông báo khả năng hỗ trợ và dịch vụ nhận dạng của trình duyệt.
- Báo trung thực kiểm tra nào chạy được và kiểm tra nào còn thiếu.

## Kết quả triển khai

- Đã thêm API, cấu hình, tab cho bài cá nhân/lớp học và vòng đời mic/giọng đọc.
- Đã rà soát độc lập; bổ sung chặn request Codex đồng thời theo người dùng và báo lỗi đọc giọng nói.
- Bộ 7 file kiểm thử liên quan đạt 41/41 sau QA bổ sung; TypeScript và ESLint lần rà soát cuối đều đạt. `git diff --check` đạt; không có xưng hô riêng tư trong các file mới.
- Công cụ trình duyệt ban đầu bị từ chối bởi policy, đã hoạt động trong lượt QA bổ sung. Codex thật đã được thử bằng dữ liệu mẫu; UI bài học cần phiên đăng nhập và mic/loa thật vẫn chưa kiểm tra.
- Rà giao diện: sửa chữ tổng kết trên nền xanh sang màu sáng phù hợp; không thêm suppression. Các cảnh báo màu ở tab cũ thuộc giao diện có sẵn, giữ nguyên phạm vi.
- Hướng dẫn sử dụng và giới hạn: `docs/voice-practice.md`.

## Kiểm tra thực tế bổ sung

- Đã gọi Codex CLI 0.173.0 thật bằng dữ liệu mẫu, không đọc/ghi DB: mở đầu 9800 ms, tiếp lời 11687 ms, tổng kết 7716 ms; cả ba kết quả qua schema và có sửa câu sai mẫu.
- Đã mở app local ở cổng 3000 bằng Playwright. Cần đăng nhập trước khi truy cập bài học; chưa có tài khoản/bài học được cung cấp cho lượt QA này.
- Phát hiện middleware chuyển request chưa đăng nhập sang trang HTML login; bổ sung xử lý phía client cùng test để hiển thị thông báo đăng nhập lại.
- Chưa kiểm tra mic/loa trên thiết bị thật; thời gian probe chỉ là một lần đo, không phải cam kết độ trễ.
