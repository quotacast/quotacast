# Bộ biến số làm tốn token (đợt 2, 2026-12-06)

Trạng thái: **chung-minh** (giúp khoảng dự báo hẹp hơn trên lệnh mới) · **gia-thuyet** (chưa chứng minh) · **bo** (đã bỏ; hiện chưa biến nào).

Tiêu chuẩn chứng minh, ghi trong `src/experiment.ts` trước khi chạy: trên lệnh bắt đầu từ 2026-12-04, ít nhất 20 lệnh bị đổi dự báo; độ rộng trung vị còn không quá 95%; tỷ lệ trúng không giảm. Chạy lại: `node src/cli.ts hoc` rồi `node src/cli.ts bien-so`.

Chỉ tín hiệu "chung-minh" mới nằm trong `PROVEN` (`src/variables.ts`) và được dùng để thu hẹp nhóm dự báo. C0 nằm sẵn trong công thức; nhóm theo ý định giữ theo yêu cầu đợt 2.

## A. Biết trước khi chạy

| # | Biến | Nguồn lấy | Trạng thái | Ghi chú của lần thử 2026-12-06 |
|---|---|---|---|---|
| 1 | C0 | `message.usage` bước đầu / bước cuối lệnh trước | gia-thuyet | khoảng hẹp 13,9→8,6 lần nhưng trúng giảm 71,4→67,9% |
| 2 | mô hình | `message.model` | gia-thuyet | hẹp 8,6→4,6 nhưng trúng giảm 67,9→50% |
| 3 | mức suy nghĩ | `effort` trên dòng assistant; thanh trạng thái có `effort.level` | gia-thuyet | gần như mọi lượt là medium, không đổi gì |
| 4 | công cụ/MCP đang cài, token mô tả | `attachment.prompt_snapshot.tools`, `deferred_tools_delta.addedNames`; token ước lượng 3 ký tự | gia-thuyet | lệnh mới đều cùng một bậc; hẹp 8,6→8,3, chưa đủ 5% |
| 5 | ảnh trong ngữ cảnh | khối `image` trong dòng user và kết quả công cụ; về 0 sau compact | gia-thuyet | khoảng rộng ra |
| 6 | ngôn ngữ (vi/en) | đọc lời giao việc trong bộ nhớ, chỉ giữ mã | **chung-minh** | hẹp 8,6→6,7, trúng giữ 67,9% (28 lệnh) |
| 7 | ý định | dòng tam của agent | gia-thuyet | chưa nhóm nào đủ 20 lệnh |
| 8 | kiểu tương tác | `kieu=` ở dòng tam (tùy chọn) | gia-thuyet | chưa lệnh nào ghi |
| 9 | nghỉ trước lệnh | mốc giờ trong log | gia-thuyet | không đổi độ rộng |
| 10 | % hạn mức, loại gói | thanh trạng thái `rate_limits`; loại gói **không có trường riêng** (chỉ biết "có gói" khi có `rate_limits`) | gia-thuyet | chỉ 8 lệnh bị đổi, kết quả xấu |
| 11 | tóm tắt lệnh trước | số bước, chi phí giữa của 3 lệnh trước | gia-thuyet | hẹp 8,6→6,5 nhưng trúng giảm 80→70% |

## B. Chỉ biết sau khi chạy

Không đem thử "có/không" vì không biết lúc gửi lệnh; dùng để học và để cập nhật trong lúc chạy. Trạng thái: gia-thuyet.

| # | Biến | Nguồn lấy |
|---|---|---|
| 12 | 4 loại token theo bước | `message.usage` |
| 13 | số bước, Δ | đếm lượt đã khử trùng |
| 14 | công cụ gọi cùng lúc | số khối `tool_use` của một lượt |
| 15 | mất đệm, compact, agent con, web | số đệm, `compact_boundary`, file agent con, `server_tool_use` và công cụ WebFetch |
| 16 | file đọc/sửa, kích thước làm tròn, lệnh chạy, lỗi | `tool_use.input`, `tool_result.is_error`; file ghi bằng shell lấy từ `>`, `tee`, `Set-Content`, `Out-File`, `sed -i` |
| 17 | thời gian chạy | `system/turn_duration.durationMs`; không có thì giờ cuối trừ giờ đầu |

Giới hạn của biến 16: file do chương trình tự ghi (ví dụ script Node) không thấy được; đọc file bằng lệnh shell không tính vào số file đọc.

## C. Kiểm tra

| # | Biến | Nguồn lấy |
|---|---|---|
| 18 | dự báo so với thực tế | `moc.jsonl` (mốc đặt lúc gửi) ghép với lệnh thật |
| 19 | chi phí của công cụ | mô phỏng (`chi-phi-cong-cu`), chưa đo thật |

## Dữ liệu gửi đi (chưa gửi gì)

Danh sách trắng ở `src/privacy.ts`: chỉ các trường số (làm tròn 2 chữ số có nghĩa) và mã của bảng trên. Khu vực đổi thành mã ngẫu nhiên riêng từng dự án. Xem trước: `/tf telemetry show`. Đổi mã máy và mã khu vực: `/tf telemetry reset-id`.
