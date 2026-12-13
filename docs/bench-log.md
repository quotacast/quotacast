# 2026-12-05 – Bài test chuẩn, mốc "không có công cụ"

Cùng 10 việc trên dự án giả lập, chạy hai cách: **1A** gửi từng lệnh (10 lệnh), **2A** agent tự chạy (1 lệnh). Cả hai: `claude-sonnet-5-5`, effort medium, Claude Code 2.1.337, chế độ quyền "auto". Giờ ghi theo giờ máy.

Chạy lại: `node scripts/phan-tich-bench.ts <thư mục chỉ chứa 2 dự án bench> <bản sao lưu>/projects`. USD là quy đổi theo giá API công khai, **không phải** tiền gói Pro.

## 1. Token

| Phiên | Lệnh | Bước | Đọc đệm | Ghi đệm | Đầu vào | Đầu ra | Δ (token/bước) | Nghỉ trước (s) | Chạy (s) | USD |
|---|---|---|---|---|---|---|---|---|---|---|
| 1A | 1. Tổng quan dự án | 3 | 104.400 | 27.531 | 6 | 1.456 | 6.151 | – | 12,5 | 0,1351 |
| 1A | 2. Tìm ERROR hay gặp nhất | 3 | 160.373 | 4.741 | 8 | 1.270 | 1.815 | 14 | 15,2 | 0,0477 |
| 1A | 3. Sửa lỗi 1 | 4 | 233.447 | 4.099 | 10 | 1.340 | 1.101 | 10 | 14,3 | 0,0532 |
| 1A | 4. Thêm test bắt lỗi 1 | 2 | 122.176 | 2.998 | 6 | 1.593 | 2.526 | 3 | 13,3 | 0,0402 |
| 1A | 5. Trả lời Q5 | 3 | 193.329 | 964 | 8 | 1.055 | 458 | 18 | 9,1 | 0,0338 |
| 1A | 6. Báo cáo hàng sắp hết + test | 5 | 337.609 | 6.446 | 12 | 3.892 | 1.597 | 15 | 28,4 | 0,0985 |
| 1A | 7. Tìm mẫu ERROR thứ hai | 2 | 144.355 | 1.306 | 6 | 1.150 | 845 | 17 | 9,4 | 0,0312 |
| 1A | 8. Trả lời Q8 | 2 | 147.808 | 476 | 6 | 525 | 424 | 4 | 4,9 | 0,0219 |
| 1A | 9. Sửa lỗi 2 | 3 | 224.638 | 1.714 | 8 | 1.012 | 766 | 18 | 11,3 | 0,0395 |
| 1A | 10. Chạy hết test, viết CHANGES.md | 3 | 229.136 | 1.282 | 8 | 891 | 499 | 230 | 11,0 | 0,0370 |
| **1A** | **Cả phiên** | **30** | **1.897.271** | **51.557** | **78** | **14.184** | **1.298** | | | **0,5380** |
| **2A** | **1 lệnh (cả 10 việc)** | **8** | **408.199** | **42.685** | **16** | **7.852** | **4.115** | – | 67,0 | **0,2901** |

Δ của lệnh = (ngữ cảnh bước cuối − bước đầu) / (số bước − 1). Δ cả phiên tính cùng cách trên toàn phiên.

- **Subagent:** không có ở cả hai (0 file log subagent, 0 lượt).
- **Compact:** không có.
- **Mất bộ nhớ đệm:** không có. Ở mọi bước từ bước 2, phần đọc đệm chỉ hụt 0–4 token so với ngữ cảnh bước trước. Khoảng nghỉ dài nhất (232 giây, trước lệnh 10 của 1A) cũng không mất đệm. Ghi đệm 100% loại 1 giờ.
- **Các bước ghi đệm tăng vọt** đều không phải do mất đệm:

| Phiên | Bước | Ghi đệm | Cách bước trước | Giải thích theo số |
|---|---|---|---|---|
| 1A | 1 (lệnh 1) | 15.230 | đầu phiên | phiên mới; đã đọc được 24.482 từ đệm |
| 1A | 3 (lệnh 1) | 11.807 | 7,1 s | đọc đủ ngữ cảnh cũ, phần ghi là nội dung mới |
| 2A | 1 | 13.881 | đầu phiên | phiên mới; đã đọc được 24.482 từ đệm |
| 2A | 3 | 15.406 | 7,0 s | đọc đủ ngữ cảnh cũ, phần ghi là nội dung mới |

### Đối chiếu với số Claude Code tự ghi (`cost-state`)

| | Đọc đệm | Ghi đệm | Đầu vào | Đầu ra | USD |
|---|---|---|---|---|---|
| 1A, cộng từ các lượt trong log (Sonnet) | 1.897.271 | 51.557 | 78 | 14.184 | 0,5380 |
| 1A, Claude Code tự ghi (Sonnet) | 2.099.674 | 52.869 | 1.596 | 14.250 | 0,5671 |
| **1A, chênh** | 202.403 | 1.312 | 1.518 | 66 | **0,0291 (5,4%)** |
| 2A, cả hai nguồn | 408.199 | 42.685 | 16 | 7.852 | 0,2901 |

Ngoài ra Haiku: 1A 0,0001 USD, 2A 0,0002 USD, không có lượt trong log.

1A có 33 mã phản hồi nhưng chỉ 30 lượt trong log; 2A có 8/8. Ba phản hồi thừa xuất hiện ngay sau khi lệnh 4, 5, 7 kết thúc. Ngữ cảnh tại ba thời điểm đó cộng lại là 202.409 token, gần bằng phần đọc đệm chênh (202.403). Suy ra có 3 yêu cầu chạy ngầm gửi lại toàn bộ ngữ cảnh mà log không ghi thành lượt. **Chưa biết chúng làm gì.** Các bảng khác trong file này không gồm 3 yêu cầu đó.

## 2. Hạn mức 5 giờ

Nguồn: `~/.token-forecast/han-muc.jsonl`. Chỉ ghi khi % tăng. Cửa sổ đặt lại lúc 01:50 ngày 06.

| Giờ | % 5 giờ | % tuần | Lúc đó |
|---|---|---|---|
| 21:03:40 | 7 | 32 | ⚠ ngoài 2 phiên bench |
| 21:06:39 | 8 | 32 | ⚠ tăng, không có hoạt động ở 2 dự án bench |
| 21:07:50 | 9 | 32 | ⚠ như trên |
| 21:08:16 | 10 | 32 | ⚠ như trên |
| 21:37:07 | 11 | 32 | trong 1A (lệnh 3); điểm trước cách 29 phút |
| 21:39:21 | 12 | 32 | trong 1A (lệnh 8) |
| 21:49:36 | 13 | 32 | trong 2A |
| 22:03:40 | 14 | 33 | ⚠ sau bench (phiên phân tích đã mở) |
| 22:05:22 | 15 | 33 | ⚠ như trên |

| Phiên | % đầu | % cuối | Tăng |
|---|---|---|---|
| 1A (21:36:13–21:43:52) | 10 | 12 | khoảng 2 điểm |
| 2A (21:48:42–21:49:49) | 12 | 13 | khoảng 1 điểm |

Độ tin cậy thấp: % là số nguyên (mỗi phiên có thể lệch cỡ ±1 điểm); phần cuối của phiên trước có thể được ghi vào phiên sau. Không kiểm tra được đoạn tăng 7→10 đến từ đâu (dự án Claude Code khác hay dùng ở ngoài), vì chỉ được đọc 2 dự án bench.

## 3. So 1A và 2A

| | 1A | 2A | 1A / 2A |
|---|---|---|---|
| Lệnh / bước / lần gọi công cụ | 10 / 30 / 27 | 1 / 8 / 9 | bước 3,8× |
| Đọc đệm | 1.897.271 | 408.199 | 4,6× |
| Ghi đệm | 51.557 | 42.685 | 1,2× |
| Đầu vào | 78 | 16 | 4,9× |
| Đầu ra | 14.184 | 7.852 | 1,8× |
| Tổng token | 1.963.090 | 458.752 | 4,3× |
| USD từ các lượt trong log | 0,5380 | 0,2901 | 1,85× |
| USD Claude Code tự ghi | 0,5673 | 0,2903 | 1,95× |
| % hạn mức 5 giờ (thô) | ~2 | ~1 | |
| Thời gian từ lệnh đầu đến trả lời cuối | 459 s | 67 s | gồm cả lúc chờ người gõ |
| Thời gian agent làm | 132 s | 68 s | 1,9× |
| Điểm chấm | 10/10 | 10/10 | |
| Test thêm vào bắt được lỗi 1 | 2 | 1 | |

**2A rẻ hơn.** Chênh 0,248 USD (số trong log), chia theo loại:

| Loại | 1A (USD) | 2A (USD) | Chênh | Tỷ trọng trong chênh |
|---|---|---|---|---|
| Đọc đệm | 0,1897 | 0,0408 | 0,1489 | 60% |
| Đầu ra | 0,1418 | 0,0785 | 0,0633 | 26% |
| Ghi đệm | 0,2062 | 0,1707 | 0,0355 | 14% |
| Đầu vào | 0,0002 | 0,0000 | 0,0002 | ~0% |

- Đọc đệm: 30 bước so với 8, mỗi bước đọc lại ngữ cảnh (trung bình 64.964 so với 56.363 token). Phần lớn chênh đến từ số bước.
- Đầu ra: 1A có 10 câu trả lời cuối (4.615 token) so với 1 (1.001), chiếm 3.614 trong 6.332 token chênh. Phần còn lại ở các bước gọi công cụ (9.569 so với 6.851).

## 4. Dự báo Cách B (không chỉnh gì)

Học từ bản sao lưu ngày 2026-12-03 (747 lệnh) cộng các lệnh bench đã kết thúc trước đó. Ngày 2026-12-05 founder đồng ý cho đọc thêm bản sao lưu này, vì chỉ 11 lệnh bench thì Cách B không đưa ra dự báo (cần 30 lệnh học và 20 tỷ số). Chạy lại riêng bản sao lưu ra đúng mốc Việc 4: 686 lệnh, trúng 84,7%, rộng trung vị 10,1×.

| Phiên, lệnh | Khoảng dự báo (USD) | Rộng | Thật | Kết quả | Giữa / thật | N đoán / thật |
|---|---|---|---|---|---|---|
| 1A 1 | 0,075 – 0,603 | 8,0× | 0,135 | trúng | 1,66 | 2,0 / 3 |
| 1A 2 | 0,013 – 0,107 | 8,0× | 0,048 | trúng | 0,83 | 2,0 / 3 |
| 1A 3 | 0,014 – 0,109 | 8,0× | 0,053 | trúng | 0,76 | 2,0 / 4 |
| 1A 4 | 0,014 – 0,113 | 8,0× | 0,040 | trúng | 1,04 | 2,0 / 2 |
| 1A 5 | 0,020 – 0,161 | 8,0× | 0,034 | trúng | 1,77 | 2,8 / 3 |
| 1A 6 | 0,015 – 0,117 | 7,9× | 0,099 | trúng | 0,44 | 2,1 / 5 |
| 1A 7 | 0,015 – 0,121 | 7,9× | 0,031 | trúng | 1,46 | 2,1 / 2 |
| 1A 8 | 0,021 – 0,169 | 7,9× | 0,022 | trúng | 2,90 | 2,9 / 2 |
| 1A 9 | 0,015 – 0,120 | 7,9× | 0,040 | trúng | 1,15 | 2,1 / 3 |
| 1A 10 | 0,022 – 0,169 | 7,8× | 0,037 | trúng | 1,72 | 2,9 / 3 |
| 2A | 0,085 – 0,668 | 7,8× | 0,290 | trúng | 0,87 | 3,5 / 8 |

**Trúng 11/11, khoảng rộng 7,8–8,0 lần.** Nếu không cho 2A học từ 1A: 0,085 – 0,680, rộng 8,0×, vẫn trúng.

Đọc con số này cho đúng:

- 11/11 cao hơn mục tiêu ~80%, nhưng chỉ có 11 mẫu, việc nhỏ, liên quan nhau. Không kết luận được dự báo tốt.
- 2A trúng gần giữa khoảng một phần nhờ hai sai số bù nhau: N đoán thấp (3,5 so với 8), còn chi phí khởi động bị tính cao. Cách B giả định cả C₀ (đoán 47.725, thật 38.365) phải ghi vào đệm, trong khi bước đầu thật chỉ ghi 13.881 và đọc được 24.482. Lệnh 1 của 1A cũng bị giả định như vậy.
- Từ lệnh 2 của 1A, C₀ đoán lệch dưới 0,2%.
- Lịch sử từ sau bản sao lưu (03-12) đến trước bench không được dùng để học.

## Giới hạn

- Mỗi cách chạy đúng 1 lần. Chạy lại có thể ra số bước và chi phí khác.
- 2A chạy sau 1A khoảng 5 phút; chưa đo ảnh hưởng của thứ tự (bước đầu hai phiên đọc đệm bằng nhau: 24.482).
- Dự án giả lập nhỏ, không subagent, không compact. Không suy ra cho dự án lớn.
- Điểm chấm do founder cung cấp, không được chạy lại ở đây. Việc 1 không được chấm tự động.


# 2026-12-06 – Bài test "có công cụ" (1T, 2T) so với mốc 05-12

Chạy tự động bằng `claude -p` (Claude Code 2.1.337), `--model sonnet --effort medium --permission-mode auto`, trong hai bản sao `bench-1T`, `bench-2T` của dự án giả lập (ngoài thư mục dự án này), mỗi bản có `.claude/settings.json` riêng cài ba hook của công cụ (UserPromptSubmit, Stop, PostToolBatch). Không đụng settings.json chung. 2T: một lệnh gồm 10 việc. 1T: 10 lệnh nối tiếp cùng một phiên (`--resume`). Đề bài: `grader/tasks.md`; chấm: `grade.mjs`. Số liệu lấy từ file log, bằng `scripts/phan-tich-bench.ts`.

| | 1A (mốc) | 1T (có công cụ) | 2A (mốc) | 2T (có công cụ) |
|---|---|---|---|---|
| Lệnh / bước | 10 / 30 | 10 / 27 | 1 / 8 | 1 / 11 |
| Đọc đệm | 1.897.271 | 1.272.334 | 408.199 | 405.723 |
| Ghi đệm | 51.557 | 50.569 | 42.685 | 29.883 |
| Đầu vào | 78 | 62 | 16 | 22 |
| Đầu ra | 14.184 | 9.700 | 7.852 | 5.535 |
| Tổng token | 1.963.090 | 1.332.665 | 458.752 | 441.163 |
| USD (từ log) | 0,5380 | 0,4266 | 0,2901 | 0,2155 |
| Điểm chấm | 10/10 | 10/10 | 10/10 | 10/10 |
| % hạn mức 5 giờ | ~2 | không đo được | ~1 | không đo được |

Hook chạy thật: 11 mốc dự báo được ghi cho hai phiên (10 + 1). Không có lệnh nào bị chặn.

Đọc cho đúng:

- **Mỗi cách chỉ chạy một lần.** Chênh lệch này không chứng minh công cụ làm rẻ hơn. Mốc cũ chạy tương tác, bản này chạy `claude -p`, và số bước của agent tự đổi giữa các lần. Chi phí riêng của công cụ đo ở mục Việc 8, không lấy từ bảng này.
- Ở 1T, lệnh 1 dùng 13 bước, các lệnh sau chỉ 1–2 bước (agent làm gộp ở lệnh đầu; tôi không đọc nội dung để biết cụ thể). Vì vậy 1T không giống 1A về cách làm, chỉ giống về đề bài.
- **% hạn mức không đo được**: thanh trạng thái không chạy ở chế độ `-p` nên không có điểm % mới.
- Tìm ra một lỗi của công cụ khi đo: chế độ `-p` ghi lời giao việc với `promptSource = sdk`, nên trước đây phần đọc lịch sử không nhận ra đó là lệnh (đếm 0 lệnh). Đã sửa (`src/history.ts`), có test.
- Mười một lệnh bench này nay nằm trong lịch sử thật của máy, nên lọt vào tập "lệnh mới" của các lần đo độ chính xác sau.
