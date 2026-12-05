# Luyện hội thoại giọng nói

## Sử dụng

Mở bài học đã xử lý xong, chọn **Luyện nói (Voice)**. Website hỗ trợ bài cá nhân và lớp học; desktop dùng bài cá nhân trong kho dữ liệu đã chọn. Hội thoại của mỗi người là riêng, không phát lên phòng học.

1. Chọn độ khó, số lượt trả lời và **Phản hồi AI**.
2. Chọn **Giọng đọc**, **Tốc độ đọc**; bấm **Nghe thử giọng** để nghe trước khi bắt đầu.
3. Chọn **Bắt đầu hội thoại**. AI mở đầu bằng một câu liên quan nội dung bài học.
4. Chọn **Bấm để nói**, nói câu trả lời rồi chọn **Dừng mic để kiểm tra câu**.
5. Sửa chữ nhận dạng nếu cần, chọn **Gửi câu trả lời**. Cũng có thể gõ trực tiếp.
6. AI tiếp lời; góp ý và cách nói sửa lại xuất hiện dưới câu trả lời.
7. Chọn **Kết thúc và xem góp ý** để nhận tổng kết. Có thể kết thúc sớm sau lượt trả lời đầu tiên.

**Nghe lại** đọc lại từng câu AI. **Gợi ý trả lời** hiện mẫu câu cho lượt hiện tại. Chuyển tab, ẩn trang hoặc rời trang sẽ dừng mic và giọng đọc. Chuyển bài hoặc tải lại trang sẽ mất phiên hội thoại hiện tại.

## Giọng đọc, tốc độ và mức phản hồi

Danh sách **Giọng đọc** lấy từ các giọng thực sự có trên thiết bị và cập nhật khi hệ điều hành/trình duyệt tải thêm giọng. Desktop chỉ hiện giọng local. **Tự động** ưu tiên giọng khớp locale của bài học, sau đó là giọng cùng ngôn ngữ; không chuyển sang ngôn ngữ khác. Nếu giọng đã lưu không còn, ứng dụng tạm dùng giọng cùng ngôn ngữ đang có. Thiếu giọng đọc không có nghĩa là thiếu bộ nhận dạng micro; hai khả năng được kiểm tra và báo riêng.

Các mức tốc độ ban đầu là **0,5×; 0,65×; 0,75×; 0,85×; 1×; 1,15×; 1,3×; 1,5×**, mặc định **0,85×**. Có thể đổi giọng hoặc tốc độ trong phiên. Nếu đang đọc, ứng dụng dừng lượt cũ và đọc lại câu hiện tại một lần bằng lựa chọn mới. **Dừng đọc** kết thúc giọng đọc; nghe thử không tự mở micro hoặc gửi yêu cầu AI.

| Phản hồi AI | Cách dùng |
|---|---|
| Nhanh, mặc định | Ưu tiên câu ngắn và mức xử lý `low` |
| Cân bằng | Dùng mức xử lý `medium`, thêm ngữ cảnh bài học |
| Kỹ hơn | Dùng mức xử lý `high`, cho phép câu trả lời dài hơn |

Mức AI áp dụng cho lượt gửi kế tiếp, giữ nguyên model và nhà cung cấp đã cấu hình. Tốc độ đọc chỉ thay đổi cách phát giọng. Thời gian trả lời AI còn phụ thuộc CLI, mạng và provider; tên mức **Nhanh** không phải cam kết độ trễ.

Tốc độ, giọng và mức AI được lưu riêng theo locale, ví dụ `en-US` và `zh-CN`. Desktop lưu tại `<userData>/conversation-preferences.json`, độc lập với SQLite/PostgreSQL và cổng nội bộ thay đổi khi mở lại app. Website dùng localStorage theo origin. Nếu không lưu được, lựa chọn hiện tại vẫn dùng trong phiên trang và có nút **Thử lưu lựa chọn**; không bảo đảm giữ sau tải lại. Tệp tùy chọn không chứa hội thoại, audio, API key hoặc URL database.

## Nhận dạng và dữ liệu âm thanh

| Môi trường | Nhận dạng câu nói | Đọc câu AI |
|---|---|---|
| Desktop Windows | Engine `System.Speech` đã cài đúng locale; xử lý PCM trong bộ nhớ trên máy | Giọng local có trên thiết bị |
| Website | Web Speech của trình duyệt; có thể dùng dịch vụ mạng của trình duyệt | Giọng do trình duyệt cung cấp, có thể gồm giọng từ dịch vụ mạng |

Desktop cần recognizer `en-US` cho bài tiếng Anh hoặc `zh-CN` cho bài tiếng Trung. Thiếu recognizer không tự chuyển sang dịch vụ mạng hoặc ngôn ngữ khác; vẫn có thể gõ câu trả lời. Micro cần quyền truy cập và HTTPS hoặc localhost. Xem [hướng dẫn desktop](desktop-app.md) cho thiết lập Windows.

Ứng dụng không thu/lưu file âm thanh. Chỉ chữ nhận dạng đã được người học gửi mới đi qua API và Codex. Desktop không gửi audio cho AI; việc xử lý của dịch vụ nhận dạng trên website phụ thuộc trình duyệt. Chấm nội dung/ngữ pháp qua chữ, không đánh giá phát âm. AI vẫn cần Internet khi dùng provider từ xa.

## Vận hành và giới hạn

- API `/api/voice-conversation` dùng Codex và không chuyển sang Gemini/OpenCode khi lỗi. Desktop gọi binary đi kèm qua worker nội bộ với cấu hình AI trong Settings. Website gọi CLI trên server theo `CODEX_CLI_PATH`, `CODEX_MODEL`, `CODEX_TIMEOUT_MS` và phiên đăng nhập CLI của môi trường đó.
- Mỗi lượt vẫn khởi động Codex CLI riêng. Một request Codex tại một thời điểm cho mỗi người dùng, trong cùng tiến trình server; không phải bộ giới hạn phân tán cho nhiều instance.
- Request thêm `responseMode?: "fast" | "balanced" | "detailed"`; thiếu trường dùng mặc định trong cấu hình. Giá trị khác bị từ chối trước khi gọi model. Response giữ `reply`, `feedback`, `correction`, `hint`, `summary`.
- Server lấy ngữ cảnh bài từ DB và chia giới hạn cho từng phần: chủ đề, tóm tắt, từ vựng, ngữ pháp, hội thoại mẫu. Không để một phần dài lấn hết các ví dụ khác; giữ chuỗi lượt hội thoại hợp lệ trong giới hạn request để tổng kết.
- Job hội thoại dùng chỉ dẫn tác vụ gọn, cố định và enum mức xử lý được kiểm tra. Trình duyệt không được gửi đường dẫn chỉ dẫn hoặc cờ CLI tùy ý. Provider/model và các job không phải hội thoại giữ cấu hình hiện có.
- Worker desktop kiểm tra hàng đợi mỗi 200 ms; bridge chạy trên server website mặc định 1000 ms. Broker nhận `DESKTOP_CODEX_POLL_INTERVAL_MS` khi biến có trong môi trường backend; bộ cài desktop hiện không chuyển biến này từ môi trường máy vào utility process nên dùng mặc định 200 ms. Đây là khoảng kiểm tra hàng đợi, không phải tốc độ model.
- Các mặc định và giới hạn hội thoại đặt trong `src/lib/voice/conversation-config.ts`; thay cấu hình cần build/triển khai lại. Phiên chưa có chức năng tiếp tục sau tải lại hoặc đồng bộ nội dung hội thoại giữa thiết bị.
- API xác thực người dùng và quyền bài học, giới hạn payload, kiểm tra schema phản hồi và che log CLI/prompt khỏi lỗi trả về.

## Kiểm tra

Kiểm chứng 0.2.2 ngày 2026-12-05: **87/87 test liên quan trong 12 file đạt**; toàn bộ test desktop có **68 đạt, 1 PostgreSQL fixture bỏ qua, không thất bại**. Electron development và packaged đều đạt smoke với 7 lượt gọi provider giả lập mỗi lần: chọn giọng/tốc độ, đổi giữa lúc đọc chỉ replay một lần, bỏ callback cũ, mức AI đúng, micro giả lập và lưu lựa chọn qua restart trên origin mới. Lượt đọc preferences được cố tình làm chậm để kiểm tra AI chờ lựa chọn đã lưu trước khi gửi; các điều khiển vẫn sửa được trong lúc chờ. Xem [nhật ký triển khai](journals/261205-conversation-voice-controls.md).

Smoke kiểm tra tham số phát giọng bằng spy, không phát tiếng tổng hợp để đánh giá chất lượng nghe. Micro dùng audio fixture qua AudioWorklet và Windows recognizer; không thu micro người thật. Giao diện đã được kiểm tra bằng ảnh chụp app đóng gói.

Kiểm tra mic/loa thật phải thực hiện trên thiết bị có đúng gói ngôn ngữ và quyền mic. Không suy ra chất lượng nhận dạng, độ dễ nghe hoặc độ trễ provider thật từ metadata và provider giả lập.

Có thể thử trực tiếp Codex bằng bài mẫu tổng hợp, không đọc/ghi DB:

```sh
node --env-file=.env --conditions=react-server --import tsx scripts/probe-voice-conversation.ts
```

Lệnh gọi lần lượt mở đầu, tiếp lời và tổng kết, in thời gian cùng kết quả đã kiểm tra schema. Đây là lượt gọi model thật theo cấu hình CLI server hiện có, cần đăng nhập Codex và tính vào giới hạn sử dụng tương ứng; không dùng cấu hình Settings của desktop.
