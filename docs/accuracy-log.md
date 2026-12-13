# Thước đo độ chính xác (chuyển từ CLAUDE.md mục 13)

(1) Tỷ lệ trúng khoảng dự báo, mục tiêu ~80%; (2) độ rộng khoảng = cận trên / cận dưới, thu hẹp dần theo thời gian; (3) cảnh báo kịp: báo trước khi hạn mức thật sự hết. Mỗi lần đo ghi vào file này, kể cả khi kết quả xấu.


# 2026-12-04 – Mốc độ chính xác đầu tiên (backtest, Việc 4)

## Dữ liệu và cách chạy

- 747 lệnh thật trong bản sao lưu chụp ngày 2026-12-03 (9 phiên, 1 người dùng). Chỉ đọc.
- Chấm điểm trên **686 lệnh** mà cả hai cách đều đưa ra dự báo (61 lệnh đầu dùng để khởi động).
- Dự báo lệnh nào chỉ dùng các lệnh đã kết thúc trước đó. Hằng số chốt trước khi chạy, chưa chỉnh lần nào sau khi thấy kết quả.
- Chi phí là USD quy đổi theo giá API công khai, không phải tiền gói Pro.
- Cách tính: [phuong-phap.md](phuong-phap.md), mục 4.
- Chạy lại: `node src/cli.ts du-bao-thu --dir <bản sao lưu>/projects` và `node src/cli.ts quy-doi`.

## Ba thước đo

| Thước đo | Cách A (p10–p90 lệnh trước) | Cách B (công thức) | Mục tiêu |
|---|---|---|---|
| (1) Tỷ lệ trúng khoảng | 71,0% (dưới 16,0%, vượt 13,0%) | **84,7%** (dưới 8,0%, vượt 7,3%) | ~80% |
| (2) Độ rộng cận trên/cận dưới, trung bình | 13,7× | **10,6×** | hẹp dần |
| (2) Độ rộng, trung vị | 14,2× | **10,1×** | hẹp dần |
| (3) Cảnh báo kịp | chưa đủ dữ liệu | chưa đủ dữ liệu | báo trước khi hết |

(3): lúc đo có 10 điểm trong `han-muc.jsonl`, chưa lần nào hạn mức 5 giờ bị hết, nên không chấm được.

**Cách B tốt hơn Cách A** ở cả tỷ lệ trúng và độ rộng. Nhưng khoảng 10 lần vẫn quá rộng để người dùng ra quyết định. Khoảng trung vị của B là khoảng 0,06 đến 0,62 USD (trung vị của cận dưới và cận trên).

## Kết quả chưa tốt, ghi đúng sự thật

1. **Tín hiệu từ lời giao việc không giúp đoán số bước N.** Đoán N bằng tín hiệu sai trung vị 2,20 lần; chỉ lấy trung vị N của các lệnh trước sai 2,00 lần. Thí nghiệm này không tách riêng nguồn lợi thế của B. (Giả thuyết ban đầu "B hơn A chủ yếu nhờ biết C₀" không đứng vững, xem mục "Soi lại".)
2. **Tín hiệu "có dán lỗi/log" chưa được thử:** 0/747 lệnh được nhận là có. Chưa biết do người dùng không dán log hay do bộ nhận diện quá hẹp. "Có nhắc file" chỉ có 50/747 lệnh.
3. **Cách B không ổn định theo thời gian:**

| Nhóm | Số lệnh | Trúng A | Trúng B | Rộng TB A | Rộng TB B |
|---|---|---|---|---|---|
| Nửa đầu | 343 | 70,3% | 75,5% | 11,8× | 11,5× |
| Nửa sau | 343 | 71,7% | 93,9% | 15,6× | 9,8× |
| Dự án 1 | 277 | 70,0% | 75,5% | 14,6× | 10,7× |
| Dự án 2 | 409 | 71,6% | 91,0% | 13,0× | 10,6× |

Con số 84,7% là trung bình của một nửa hơi thiếu (75,5%) và một nửa thừa (93,9%, tức khoảng rộng hơn cần thiết).

## Lệnh loại nào dự báo sai nhiều nhất

**Lệnh dài (nhiều bước) bị đoán thấp.** N chỉ biết sau khi lệnh chạy xong, nên đây là phân tích nhìn lại.

| N thật | Số lệnh | Trúng A | Vượt khoảng A | Trúng B | Vượt khoảng B |
|---|---|---|---|---|---|
| 1–3 bước | 508 | 73,6% | 4,7% | 88,4% | 0,8% |
| 4–10 | 140 | 77,1% | 22,9% | 92,1% | 7,9% |
| 11–30 | 31 | 16,1% | 83,9% | 9,7% | 90,3% |
| hơn 30 | 7 | 0,0% | 100% | 0,0% | 100% |

- 38 lệnh trên 10 bước chỉ là 5,5% số lệnh nhưng chiếm **32,4% chi phí**.
- Các lệnh vượt cận trên: A có 89 lệnh, chiếm 58,9% chi phí; B có 50 lệnh, chiếm 38,8% chi phí.
- Khi vượt, chi phí thật so với cận trên: B trung vị 1,49 lần, 10% tệ nhất từ 4,18 lần; A trung vị 1,65 lần, p90 3,51 lần.
- Lệnh có subagent: cả hai cách chỉ trúng 55,6% (mới 9 lệnh). Công thức B không tính subagent.
- Lệnh đầu phiên: 80,0% cả hai (mới 5 lệnh, quá ít để kết luận).

| Lời giao (số ký tự) | Số lệnh | Trúng A | Trúng B |
|---|---|---|---|
| dưới 100 | 443 | 69,3% | 83,5% |
| 100–999 | 191 | 72,8% | 85,3% |
| từ 1000 | 52 | 78,8% | 92,3% |

## Số đo mỗi lệnh (747 lệnh)

| Số đo | p10 | p50 | p90 |
|---|---|---|---|
| C₀ (token) | 99.597 | 231.611 | 509.698 |
| N (bước) | 1 | 2 | 7 |
| Δ (token/bước, lệnh từ 2 bước) | 527 | 1.468 | 3.628 |
| o (token ra/bước) | 413 | 857 | 1.817 |
| Tổng token | 149.839 | 459.834 | 2.805.108 |
| Chi phí quy đổi (USD) | 0,035 | 0,138 | 1,027 |

- Chi phí p90/p10: 29,0 lần (SWE-bench: 2,5–8,7 lần).
- Công thức khi dùng số đo **thật**: R² 0,94 trên thang log, tỷ số thực tế/công thức trung vị 1,00. Công thức mô tả đúng chi phí; cái khó là đoán N trước.
- C₀ ước lượng trước lệnh lệch trung vị dưới 0,05% so với thật.

## Quy đổi sang % hạn mức 5 giờ: chưa dùng được

10 điểm nhưng chỉ thuộc **2 cửa sổ**; chạy trên lịch sử gốc. Hệ số học từ cửa sổ này đem đoán cửa sổ kia: **sai số tuyệt đối trung vị 9,7 điểm %, lớn nhất 32,0 điểm %.**

| Giờ ghi (UTC) | Chi phí từ đầu cửa sổ (USD) | % thật | % đoán | Lệch |
|---|---|---|---|---|
| 12-03 16:22 | 0,219 | 12 | 2,3 | 9,7 |
| 12-03 16:24 | 0,315 | 13 | 3,3 | 9,7 |
| 12-04 09:01 | 0,000 | 5 | 0,0 | 5,0 |
| 12-04 09:02 | 0,110 | 6 | 4,5 | 1,5 |
| 12-04 09:11 | 0,195 | 7 | 8,0 | 1,0 |
| 12-04 09:12 | 0,397 | 8 | 16,4 | 8,4 |
| 12-04 09:12 | 0,469 | 9 | 19,3 | 10,3 |
| 12-04 09:16 | 0,932 | 10 | 38,4 | 28,4 |
| 12-04 09:16 | 1,016 | 11 | 41,8 | 30,8 |
| 12-04 09:16 | 1,044 | 11 | 43,0 | 32,0 |

Điểm 09:01 đã là 5% trong khi lịch sử Claude Code chưa có chi phí nào trong cửa sổ đó. Nguyên nhân có thể (chưa kiểm chứng): claude.ai dùng chung hạn mức, lượt gọi nền không ghi vào lịch sử, hoặc mốc giờ giữa hai nguồn lệch nhau. Cần thêm nhiều cửa sổ.

## Giới hạn của mốc này

- Một người dùng, 9 phiên. Không suy ra cho người khác.
- Các lệnh trong cùng phiên liên quan nhau, nên 686 lệnh không phải 686 mẫu độc lập.
- Nếu sau này chỉnh cách B dựa trên bảng trên rồi đo lại cùng 747 lệnh, con số sẽ đẹp hơn thực tế. Cần kiểm tra trên lệnh mới.

## Soi lại cùng ngày (phân tích nhìn lại, không đổi phương pháp)

Chạy: `node scripts/kiem-tra-viec-4.ts <bản sao lưu>/projects`. Điểm phạt = độ rộng + phạt khi trượt (thang log), thấp là tốt. "Ép trúng 80%" = co giãn khoảng cho trúng đúng 80%, có nhìn lại, chỉ để so sánh.

| Cách | Trúng | Rộng trung vị | Rộng khi ép trúng 80% | Điểm phạt |
|---|---|---|---|---|
| A: p10–p90 lệnh trước | 71,0% | 14,2× | 20,4× | 3,91 |
| B đầy đủ | 84,7% | 10,1× | 8,9× | 2,92 |
| Chỉ nhân C₀ (không công thức) | 67,8% | 18,1× | 27,0× | 4,00 |
| Công thức, N = trung vị lệnh trước (bỏ tín hiệu và hồi quy) | 84,7% | 9,6× | 7,9× | 2,92 |
| Công thức, đoán N chỉ từ C₀ | 82,8% | 10,4× | 9,4× | 2,97 |

- B trúng mà A trượt: 118 lệnh; ngược lại: 24. B ít điểm phạt hơn A ở 7/7 phiên.
- **Phần hồi quy đoán N trong B không đem lại lợi ích:** bỏ đi thì bằng hoặc tốt hơn.
- Chỉ nhân C₀ còn kém hơn A. Lợi thế đến từ công thức đầy đủ (có giá theo mô hình và trạng thái đệm); chưa tách riêng từng phần.
- Tương quan thứ hạng với chi phí thật: A 0,47; B 0,78; chỉ C₀ 0,40. N đoán so với N thật: 0,11.
- R² thang log: dự báo hoàn toàn 0,55; biết N thật (Δ, o đoán từ quá khứ) 0,94.
- Thử nhìn trước tương lai trên dữ liệu thật: 686/686 lệnh ra y hệt dự báo khi xóa tương lai và phá số đo của chính lệnh đó.
- Nguyên nhân trượt thứ hai ngoài lệnh dài: ghi lại gần hết ngữ cảnh dù mới nghỉ dưới 60 phút (6/686 lệnh). Lệnh đắt thứ 4: 3 bước, 6,056 USD, 94% là ghi đệm sau khi nghỉ 2,9 phút. Hai lệnh đắt nhất có 23 và 13 lượt subagent.


# 2026-12-05 – Bài test chuẩn, mốc "không có công cụ"

Cách B không chỉnh, trên 11 lệnh bài test chuẩn: trúng 11/11, khoảng rộng 7,8–8,0 lần; cảnh báo kịp chưa chấm được. Mẫu quá nhỏ để kết luận. Chi tiết: [bench-log.md](bench-log.md).


# 2026-12-05 – Cách dự báo mới (Việc 5)

Phương pháp: [phuong-phap.md](phuong-phap.md), mục 5. Chạy lại: `node src/cli.ts du-bao-moi --dir <bản sao lưu>/projects`. USD là quy đổi theo giá API công khai.

## Trên cùng lịch sử cũ như Việc 4 (686 lệnh)

| Cách | Trúng | Dưới | Vượt | Rộng TB | Rộng trung vị |
|---|---|---|---|---|---|
| A: p10–p90 lệnh trước | 71,0% | 16,0% | 13,0% | 13,7× | 14,2× |
| B: Việc 4 (mốc cũ) | 84,7% | 8,0% | 7,3% | 10,6× | 10,1× |
| **Mới, trước khi chạy** | **85,4%** | 6,3% | 8,3% | **9,4×** | **9,5×** |

Riêng 258 lệnh có từ 3 bước trở lên (chỉ biết sau khi chạy):

| Cách | Trúng | Vượt | Rộng TB | Rộng trung vị |
|---|---|---|---|---|
| B: Việc 4 | 81,8% | 18,2% | 10,6× | 10,0× |
| Mới, trước khi chạy | **79,1% (kém B)** | 20,9% | 9,2× | 9,1× |
| **Mới, cập nhật sau bước 3** | **86,0%** | 14,0% | **4,1×** | **4,6×** |

- Trước khi chạy, cách mới chỉ **nhỉnh hơn rất ít** so với B. Cái được chính là bỏ được phần đoán số bước từ lời giao việc mà không mất độ chính xác.
- Cải thiện đáng kể đến từ cập nhật trong lúc chạy: khoảng hẹp đi khoảng một nửa.
- Vẫn không ổn định theo thời gian: nửa đầu 77,0%, nửa sau 93,9%.
- Cách B ở bước "trước khi chạy" vẫn rộng khoảng 10 lần: chưa đủ hẹp để quyết định.

## Đã sửa một lần sau khi thấy kết quả

Bản đầu của cách mới trúng **77,4%** (dưới 16,5%, vượt 6,1%, rộng 10,3×). Nguyên nhân: độ phân tán được tính bằng cách so lệnh cũ với mức giữa gồm cả nó và các lệnh sau nó. Đã đổi sang so mỗi lệnh cũ với mức giữa của các lệnh đứng trước nó (cách Việc 4 đã dùng). Vì sửa sau khi thấy số, con số 85,4% **lạc quan hơn một phép đo mù**; cần kiểm trên lệnh mới.

## Trên lệnh mới (sau bản sao lưu 12-03 11:16 UTC)

| Cách | Số lệnh | Trúng | Vượt |
|---|---|---|---|
| A | 5 | 40% | 40% |
| B | 5 | 40% | 60% |
| Mới, trước khi chạy | 5 | **40%** | 60% |
| Mới, cập nhật sau bước 3 | 3 | 2/3 | 1/3 |

**Kết quả xấu**, ghi đúng sự thật: lệnh mới đều bị đoán thấp khi sai. Chỉ 5 lệnh nên không kết luận được, nhưng đây là số duy nhất chưa bị ảnh hưởng bởi việc chỉnh sửa ở trên. Nhiều lệnh mới là việc dài, agent tự chạy.

## Chưa đo được

- Dự báo theo nhóm nhãn: lịch sử cũ không có nhãn.
- Cảnh báo kịp: vẫn chưa lần nào hạn mức 5 giờ hết.
- Độ trúng của khoảng tính bằng % hạn mức.

## Quy đổi sang % hạn mức 5 giờ

32 khoảng sạch, 3 cửa sổ (tổng 33 điểm %). Đã vượt ngưỡng 30 nên học trọng số riêng từng loại token (% cho 1 triệu token cỡ Sonnet 5.5): đọc đệm 0,67; ghi đệm 20,5; đầu ra 14,0; đầu vào 0 (quá ít token để tách, không có nghĩa là miễn phí).

| Cách quy đổi | Sai số giữa (điểm %) | p90 | Lớn nhất |
|---|---|---|---|
| Trọng số 4 loại | 0,48 | 0,73 | 1,38 |
| Một hệ số %/USD | 0,52 | 1,06 | 1,72 |

(Bỏ từng điểm ra rồi đoán lại.) Mức tăng giữa của một khoảng chỉ là 1 điểm %, mà % là số nguyên, nên sai số 0,5 điểm vẫn là lớn. Trọng số còn đổi khi thêm một điểm (đọc đệm 0,78 → 0,67). Đã loại khỏi phép học các khoảng có nghỉ dài, nên không so được với con số 9,7 điểm của Việc 4.

## Chi phí của chính công cụ (chuẩn bị Việc 8)

Ước tính **mô phỏng** trên 773 lệnh (3 ký tự = 1 token), chưa đo thật. Chạy: `node src/cli.ts chi-phi-cong-cu`.

| Tỷ lệ lệnh phải bổ sung nhãn | Tổng chi phí công cụ | Mức giữa mỗi lệnh |
|---|---|---|
| 0% | 0,60% | 0,82% |
| 20% | **2,19% (vượt 1%)** | 2,35% |
| 100% | 8,57% | 7,12% |

- Ở mức 0%: dòng nhắc 0,44%, dòng nhãn 0,11%, mục trong CLAUDE.md 0,04%. Dòng nhắc đã rút ngắn sau khi bản đầu ra 0,98%.
- Mỗi lần bắt bổ sung nhãn là thêm một bước đọc lại cả ngữ cảnh. Giữ dưới 1% cần tỷ lệ thiếu nhãn dưới khoảng 5%, hoặc đặt `bo_sung_nhan=false`.
- Thanh trạng thái và hook không tốn token. Chúng tốn thời gian: mỗi lần chạy khoảng 0,5–0,8 giây trên máy founder (hook sau công cụ chạy sau mỗi đợt công cụ).


# 2026-12-06 – Nhãn tự động và chi phí công cụ (đợt 1)

Chạy: `node src/cli.ts hoc`, `node src/cli.ts labels`, `node src/cli.ts chi-phi-cong-cu --truoc <CLAUDE.md cũ>`.

- Công cụ đoán ý định (không nhìn nhãn) trùng nhãn agent: **3/9 (33%)**; riêng lần đoán chắc 2/6. **Kết quả xấu.** 9 mẫu, một dự án. Chỗ lệch: run-plan bị đoán thành fix (2) hoặc ops (2); question bị đoán thành explore (2). Chưa chỉnh luật theo 9 mẫu này.
- Thiếu nhãn tạm trên mọi lệnh từ khi có nhãn: 2/10. Lệnh không dùng công cụ trước đợt này không bị yêu cầu ghi.
- 782 lệnh: question 285, explore 221, change 224, fix 13, build 10, ops 24, run-plan 5. Nhãn "khong-chac": 37%.
- Kiểu tương tác: directive 376, learning 279, task-iteration 102, validation 13, feedback-loop 12. Hoàn toàn do công cụ đoán, chưa có đáp án để chấm.
- Chi phí công cụ, mô phỏng (3 ký tự = 1 token): ở mức thiếu nhãn đo được 20%: trước 2,06%, sau 0,26%. Ở 0%: trước 0,48%, sau 0,25%. Chưa đo thật.


# 2026-12-06 – Đợt 2: thử biến số trên lệnh mới

Chạy: `node src/cli.ts hoc`, `node src/cli.ts bien-so --den 2026-12-05T23:40:00Z`. Lệnh mới: từ 2026-12-04 đến mốc đó. Một người dùng, **chỉ 28 lệnh chấm được**.

| Dự báo trên lệnh mới | Số lệnh | Trúng | Vượt | Rộng trung vị |
|---|---|---|---|---|
| Trước đợt 2, trước khi chạy | 28 | 67,9% | 32,1% | 8,6× |
| Sau đợt 2, trước khi chạy | 28 | 67,9% | 32,1% | 6,7× |
| Trước đợt 2, sau bước 3 | 17 | 88,2% | 11,8% | 4,6× |
| Sau đợt 2, sau bước 3 | 17 | 88,2% | 11,8% | 4,7× |

- Tỷ lệ trúng lúc gửi vẫn **dưới mục tiêu 80%**; mọi lần trật đều là đoán thấp.
- Dự báo thật đã đặt lúc gửi lệnh (không chạy lại): 10 lệnh, trúng 60%, vượt 40%, rộng 8,6×.
- Chỉ biến "ngôn ngữ" đạt tiêu chuẩn. Nó được chọn và chấm trên cùng 28 lệnh, nên con số 6,7× **lạc quan**. Có thể ngôn ngữ chỉ đại diện cho dự án hay kiểu việc.
- `du-bao-moi --tu 2026-12-04` (15 lệnh không bị lọc như trên): trúng 53,3%.
- Hai lỗi của phép thử, sửa **sau khi thấy số**, tiêu chuẩn giữ nguyên: (a) bản không có C0 vẫn dùng C0 của lệnh cũ để tính độ phân tán; (b) bản chụp công cụ được ghi sau lượt trả lời đầu nên lệnh đầu phiên bị đếm thiếu, làm biến "công cụ" từng đạt giả (8,6→7,8×).
- Chi phí công cụ, mô phỏng: khoảng 0,25–0,27% (dưới 1%). Chưa đo thật.
- Dự báo compact: mới thử bằng dữ liệu giả, chưa chấm trên dữ liệu thật.


# 2026-12-06 – Hiệu chỉnh khoảng dự báo: TIÊU CHUẨN ĐẠT (ghi trước khi chạy)

Cách làm: khoảng dự báo được nới theo hệ số k. k lấy từ độ lệch của K=30 lệnh gần nhất trước lệnh đang dự báo (chỉ dùng dữ liệu trước lệnh đó): với mỗi lệnh gần đây, tìm hệ số nhỏ nhất làm lệnh đó rơi vào khoảng; k là mức 80% của các hệ số này, tối thiểu 1, tối đa 4. Khoảng thành [lo/k, hi×k]. Dữ liệu tốt lên thì lệnh gần đây đều trúng, k về 1 và khoảng tự hẹp. Hằng số K=30, mục tiêu 80%, trần 4 chốt tại đây, không chỉnh sau khi thấy kết quả trên lệnh mới.

Chấm chỉ trên lệnh mới (bắt đầu sau 2026-12-03), tỷ lệ trúng lúc gửi lệnh (trước khi chạy), dùng `node src/cli.ts bien-so`.

Đạt khi cả ba điều sau đúng:
1. Tỷ lệ trúng ≥ 75% (mục tiêu 80%; mẫu nhỏ nên chấp nhận sai số vài điểm).
2. Độ rộng trung vị ≤ 12× (không đạt bằng cách làm khoảng rộng vô nghĩa).
3. Có ít nhất 20 lệnh được chấm (ít hơn thì ghi "chưa đủ mẫu", không kết luận).

Kết quả sẽ ghi ngay bên dưới, kể cả khi xấu. Chỉ chạy chấm lệnh mới một lần cho bản này.

## Kết quả (2026-12-06): KHÔNG ĐẠT

Chạy: `node src/cli.ts hoc`, rồi `node src/cli.ts bien-so --khong-hieu-chinh` (trước) và `node src/cli.ts bien-so` (sau). Lệnh mới từ 2026-12-04, **30 lệnh chấm được**, một người dùng.

| Dự báo lúc gửi lệnh | Số lệnh | Trúng | Vượt | Rộng trung vị |
|---|---|---|---|---|
| Không hiệu chỉnh | 30 | 63,3% | 36,7% | 6,6× |
| Có hiệu chỉnh | 30 | **66,7%** | 33,3% | 6,9× |

- Điều 1 (trúng ≥ 75%): **trượt** (66,7%). Điều 2 (rộng ≤ 12×): đạt. Điều 3 (≥ 20 lệnh): đạt. Kết luận chung: không đạt.
- Sau bước 3: 89,5% cả hai (19 lệnh), không đổi. Dự báo thật đã đặt lúc gửi: 11 lệnh, trúng 54,5%, không đổi.
- Mọi lần trật vẫn là đoán thấp (vượt cận trên). Hiệu chỉnh chỉ thêm 1 lệnh trúng trên 30.
- Nguyên nhân (đo, không phải đoán): hệ số nới k của các lệnh mới chỉ từ 1,0 đến 3,1, phần lớn dưới 1,6. Lý do: k học từ sai số của các lệnh cũ tính với C0 THẬT của chúng, còn lúc dự báo thật C0 phải ước lượng, và số bước của lệnh mới lệch nhiều hơn lệnh cũ. Những nguồn sai này không nằm trong dữ liệu để học k.
- Chưa chỉnh gì theo kết quả này (30 lệnh mới đã bị nhìn, không dùng lại để chỉnh). Hướng thử ở Sprint 2: học k từ sai số của **dự báo đầy đủ** đã đặt lúc gửi lệnh (không phải từ sai số với C0 thật), rồi chấm trên lệnh còn chưa thấy với tiêu chuẩn ghi trước.
- Giữ bản hiệu chỉnh trong mã (không hại, thêm 3,4 điểm); có thể tắt bằng `--khong-hieu-chinh` khi đo.


# 2026-12-06 – Chi phí THẬT của công cụ (Việc 8)

Chạy: `node src/cli.ts overhead <ngày hoặc mốc ISO>` (hoặc `/tf overhead 7` trong Claude Code). Đo trên phiên thật của dự án này, không mô phỏng số lượt. Chỉ phiên chính (không tính agent con). Chỗ còn ước tính: đổi độ dài chữ sang token (3 ký tự = 1 token). Chưa tính: chữ hook gửi về qua PostToolBatch (log không cho biết có vào ngữ cảnh mô hình hay không).

| Khoảng đo | Số lệnh | Số phiên | Số bước | Chi phí công cụ / chi phí dự án |
|---|---|---|---|---|
| 7 ngày gần nhất (từ 2026-11-29) | 26 | 12 | 268 | **0,15%** |
| Từ 2026-12-04 | 19 | 8 | 222 | **0,13%** |
| Từ sau Đợt 2 (2026-12-05 23:56 UTC) | **1** | 2 | 52 | **0,30%** |

- Dưới mục tiêu 1% ở cả ba khoảng. Phần lớn là quy tắc trong CLAUDE.md (0,11–0,29%); dòng nhắc, dòng nhãn mỗi thứ khoảng 0,01% hoặc thấp hơn. Chưa có lần nào hook chặn để xin bổ sung nhãn (0 lần).
- **Sau Đợt 2 mới có 1 lệnh** (chính phiên làm việc dài hôm nay), nên con số 0,30% rất mỏng: quy tắc được tính trên nhiều bước của một lệnh dài. Hai khoảng còn lại có nhiều lệnh hơn nên đáng tin hơn, nhưng gồm cả lệnh trước Đợt 2.
- So với mô phỏng trước đó (0,25–0,27%): cùng bậc, thật thấp hơn một chút.
- Chỉ đo một người dùng, một dự án.
