# Phương pháp dự báo

Ghi cách tính và những điều đã thử. Kết quả đo theo từng mốc nằm ở [accuracy-log.md](accuracy-log.md).

## 1. Công thức chi phí của một lệnh

```
chi phí ≈ giá_đọc_đệm × (N × C₀ + Δ × N(N−1)/2)
        + giá_đầu_ra  × (N × o)
        + phần ghi đệm
```

| Ký hiệu | Ý nghĩa | Biết trước không |
|---|---|---|
| C₀ | ngữ cảnh lúc bắt đầu lệnh | Biết trước |
| N | số bước (lượt mô hình trả lời) | Phải đoán |
| Δ | ngữ cảnh tăng thêm mỗi bước | Phải đoán |
| o | đầu ra mỗi bước | Phải đoán |

## 2. Kết quả thử trên SWE-bench

Số do founder cung cấp (bộ mini-v2, 12 mô hình). Chưa được chạy lại trong dự án này.

- Công thức khớp R² 0,74–0,93 với 11/12 mô hình.
- Chênh lệch chi phí p90/p10 là 2,5–8,7 lần.
- Dùng tín hiệu độ khó thu hẹp khoảng dự báo khoảng một nửa.
- 28–54% chi phí đổ vào việc thất bại.
- Dừng sớm chỉ tiết kiệm khoảng 1%.

## 3. Yếu tố thực tế ngoài công thức

- Chi phí khởi động phiên (khoảng 1%).
- Cuộc trò chuyện dài làm C₀ lớn.
- claude.ai dùng chung hạn mức với Claude Code.

## 4. Cách chạy thử trên lịch sử cũ (backtest, Việc 4) – mốc cũ, giữ để so sánh

Mã nguồn: `src/backtest.ts`. Lệnh: `node src/cli.ts du-bao-thu`.

**Không nhìn trước tương lai.** Khi dự báo lệnh thứ k, chỉ dùng các lệnh đã **kết thúc** trước lúc lệnh k bắt đầu, cộng với tín hiệu của chính lời giao việc k. Có test chứng minh.

**Đo thực tế mỗi lệnh** (C₀, N, Δ, o chỉ tính phiên chính; tổng token và chi phí gồm cả subagent):

- C₀ = đầu vào + ghi đệm + đọc đệm của bước đầu.
- N = số bước. Δ = (ngữ cảnh bước cuối − bước đầu) / (N−1). o = đầu ra trung bình mỗi bước.
- Chi phí là USD quy đổi theo giá API công khai, **không phải** tiền gói Pro.

**Cách A (mốc đơn giản):** khoảng p10–p90 chi phí các lệnh trước trong cùng dự án. Cần ít nhất 10 lệnh trước.

**Cách B (công thức):**

1. C₀ ước lượng = ngữ cảnh cuối của bước trước đó trong cùng phiên. Nếu vừa nén ngữ cảnh: số sau nén + C₀ đầu phiên thường gặp. Phiên mới: C₀ đầu phiên thường gặp.
2. Đoán log N bằng hồi quy tuyến tính (ridge, hệ số 1) trên: độ dài lời giao việc, số file được nhắc, có dán lỗi/log, C₀. Học trên các lệnh trước của mọi dự án, cần ít nhất 30 lệnh.
3. Δ và o = trung vị các lệnh trước.
4. Tính chi phí giữa bằng công thức mục 1. Ghi đệm = giá ghi 1 giờ × N × Δ; nếu phiên mới hoặc nghỉ quá 1 giờ thì C₀ tính giá ghi thay vì giá đọc. Mô hình = mô hình của bước trước đó.
5. Khoảng 80% = chi phí giữa × (p10 đến p90 của tỷ số thực tế/dự báo ở các lệnh trước). Cần ít nhất 20 tỷ số.

Các hằng số trên được chọn **trước** khi chạy trên dữ liệu thật và không chỉnh theo kết quả. Nếu sau này chỉnh, con số đo trên cùng 747 lệnh sẽ đẹp hơn thực tế, phải kiểm tra trên lệnh mới.

**Tín hiệu từ lời giao việc** được tính trong bộ nhớ thành con số (số ký tự, số tên file khác nhau, có/không dấu hiệu lỗi/log). Không lưu, không in nội dung.

**Ba thước đo:** tỷ lệ trúng khoảng; độ rộng = cận trên / cận dưới; cảnh báo kịp (cần có ít nhất một lần hạn mức thật sự hết).

**Quy đổi sang % hạn mức 5 giờ:** với mỗi điểm trong `han-muc.jsonl`, cộng chi phí quy đổi từ đầu cửa sổ (giờ đặt lại − 5 giờ) tới lúc ghi; hệ số %/USD học từ **các cửa sổ khác**, rồi so với số thật.

## 5. Cách dự báo đang dùng (từ 2026-12-05)

Mã nguồn: `src/forecast.ts`. Không đọc gì từ lời giao việc, không có danh sách từ khóa.

- **C₀** = ngữ cảnh cuối của lệnh trước trong phiên (sau nén: số sau nén + C₀ đầu phiên thường gặp; phiên mới: C₀ đầu phiên thường gặp).
- **Đệm nguội**: phiên mới, hoặc nghỉ quá hạn đệm của bước trước (1 giờ, hoặc 5 phút nếu chỉ ghi loại 5 phút). Khi nguội, C₀ trừ phần dùng chung (mức giữa phần đọc được ở bước đầu các phiên) phải ghi lại.
- **Mức tối thiểu** = gửi C₀ một lần.
- **Nhóm** (đổi ở đợt 2): theo ý định ở dòng tam nếu đủ 20 lệnh; không thì nhóm cha (`co-sua-code`, `chi-doc`; `ops` riêng); không nữa thì mọi lệnh. Sau đó thu hẹp theo các tín hiệu đã chứng minh (docs/bien-so.md) khi phần còn lại vẫn đủ 20. N, Δ, o = mức giữa của nhóm.
- **Compact**: ngữ cảnh đạt 85% đến 110% ngữ cảnh trước các lần tự compact đã qua thì báo trước. C0 sau compact = số sau nén + phần nạp lại đo được ở các lần trước.
- **Khoảng 80%** = công thức mục 1 (C₀ hiện tại) × p10–p90 của tỷ số thực tế/công thức. Mỗi lệnh cũ chỉ so với mức giữa của các lệnh đứng trước nó. Cận dưới không thấp hơn mức tối thiểu.
- **Ít dữ liệu**: dưới 5 lệnh chỉ nêu mức tối thiểu; dưới 30 lệnh khoảng nới ra ít nhất 0,25–6 lần và ghi "chưa đủ dữ liệu".
- **Trong lúc chạy** (từ bước 2): phần đã tiêu là số thật; Δ, o lấy của chính lệnh; số bước còn lại lấy p10–p90 số bước của lệnh cũ đã đi quá bước hiện tại.
- **Không dùng để học**: lệnh bị ngắt, lệnh "lẫn", lệnh chưa biết giá.

Hạn chế: lúc vừa gửi lệnh chưa biết loại việc, nên nhóm nhãn chỉ có tác dụng sau khi agent ghi nhãn tạm, và khi báo giá việc tiếp theo.

## 6. Cách đo (Việc 5A)

- Bốn loại token (đọc đệm, ghi đệm 5 phút/1 giờ, đầu vào, đầu ra) giữ riêng cho từng bước và từng lệnh.
- Agent con: đọc file log riêng, mỗi agent là một bản ghi có mã lệnh cha, tính giá theo mô hình của nó. Tổng lệnh = agent chính + agent con.
- Đối chiếu: so tổng theo log với dòng `cost-state`; lệch quá 5% thì phiên bị gắn "thiếu dữ liệu".
- Mất bộ nhớ đệm: đọc đệm dưới nửa và ghi đệm trên nửa ngữ cảnh bước trước, không phải do nén.
- Bị ngắt: dấu máy ghi của Claude Code. **Chưa gặp trường hợp thật nào trong dữ liệu**, mới thử bằng dữ liệu giả.
- **% hạn mức**: mức tăng giữa hai lần ghi % được chia cho các lượt trong khoảng theo tỷ lệ tổng token. Tăng mà không có hoạt động Claude Code = "dùng ở ngoài"; lệnh đang chạy lúc đó bị đánh dấu "lẫn". Dùng ở ngoài xảy ra **cùng lúc** với Claude Code thì không phát hiện được.
- **Quy đổi**: khoảng "sạch" = có hoạt động, không phải khoảng đầu cửa sổ, không nghỉ quá 10 phút trước lượt đầu, không chứa lệnh bị ngắt. Dưới 5 khoảng: không đưa %. 5–29: một hệ số %/USD, ghi "thô". Từ 30: hồi quy không âm, trọng số riêng cho 4 loại token (đã quy về cỡ mô hình theo giá đầu vào).

## 7. Mốc, nhãn, cảnh báo (Việc 5C, 7)

- Mỗi lần gửi lệnh là một mốc; token sau mốc cộng cho dự báo đó tới mốc sau. Tin máy tự gửi và `/usage`, `/clear` không đặt mốc.
- Nhãn `[tf]` đọc từ câu trả lời của agent, chỉ giữ mã ngắn; mức tiêu thụ do công cụ tự đo.
- (Đổi 2026-12-06) Chỉ chặn một lần khi cận trên **vượt phần còn lại**; gửi lại đúng lệnh trong 60 phút là đồng ý (chỉ lưu mã băm). Cận trên > 25% phần còn lại chỉ đổi màu và thêm ⚠ trên thanh trạng thái.
- Thanh trạng thái lúc chờ: dự báo lệnh tới từ ngữ cảnh hiện tại, lịch sử và `bao_gia_tiep` của lệnh gần nhất; kèm phần còn lại sau đó.
- Hiện % hay USD: một hàm chung (`isPlanUser`): có số hạn mức trong 7 ngày gần đây thì là người dùng gói.
- Lệnh `/tf ...` do hook xử lý trên máy rồi chặn, không tới mô hình.
- Phình: tiêu vượt cận trên lúc đầu thêm ít nhất 3 điểm % (khi chưa có %: vượt 25%).
- Pin yếu: 20% và 10%, mỗi mức một lần mỗi cửa sổ.
- Mọi ngưỡng và ngôn ngữ (vi/en) nằm trong `~/.token-forecast/cau-hinh.json`.
