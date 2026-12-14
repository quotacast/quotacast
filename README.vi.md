# quotacast

> **100% cục bộ. Không có mã gọi mạng.** Mọi thứ chạy hoàn toàn trên máy bạn — câu lệnh, mã nguồn và kết quả không bao giờ bị lưu hay gửi ra ngoài. **0 dòng mã gọi mạng trong `src/`**, được kiểm chứng tự động bởi [test/labels.test.ts](test/labels.test.ts#L213-L218) trong mỗi lần chạy `npm test`.

Biết trước khoảng chừng một lệnh Claude Code sẽ tiêu bao nhiêu phần hạn mức 5 giờ, và giữ quyền kiểm soát khi agent đang làm. Bản mẫu đầu tiên (**v0.2**) — dự báo là một khoảng rộng, không phải con số chính xác ([xem số đo thật](#độ-chính-xác-số-thật-kể-cả-chỗ-chưa-tốt)). · [English](README.md)

## Cài nhanh (< 1 phút)

Cần **Node.js 22.18+** (chạy thẳng từ mã nguồn TypeScript — không cần bước build, 0 thư viện chạy kèm).

1. Cài dạng plugin Claude Code (tự động cài hook và lệnh `/tf`):

```bash
claude plugin marketplace add quotacast/quotacast
claude plugin install quotacast@quotacast
```

2. Bật thanh trạng thái trực tiếp & đo `%` hạn mức 5 giờ ngay trong Claude Code:

```text
/tf setup-statusline
```

Lệnh này tự điền đúng đường dẫn plugin vào `~/.claude/settings.json` và **tuyệt đối không ghi đè** nếu máy bạn đã có sẵn `statusLine` của công cụ khác. Hãy mở lại phiên Claude Code nếu thanh trạng thái chưa xuất hiện ngay. *(Nếu bạn dùng statusLine tùy biến, có thể tự dán tay `"statusLine": { "type": "command", "command": "node \"<đường-dẫn-quotacast>/src/cli.ts\" log-quota" }`.)*

**Gỡ cài đặt** (chạy `/tf remove-statusline` trước khi gỡ plugin để tránh lỗi chạy ngầm):

```bash
# 1. Trong Claude Code:
/tf remove-statusline

# 2. Trong terminal:
claude plugin uninstall quotacast
claude plugin marketplace remove quotacast
```

> Luồng cài đặt trực tiếp từ GitHub công khai (`marketplace add`, `install`, `setup-statusline`, `remove-statusline`) đã được kiểm thử thực tế trên Windows. Cách xử lý đường dẫn macOS và Linux đã có unit test, nhưng **chưa kiểm chứng trên máy macOS hay Linux thật.**
>
> Dùng Antigravity CLI? Xem mục [Antigravity (`--provider antigravity`)](#antigravity---provider-antigravity).

## Công cụ làm gì

- **Dự báo từng lệnh.** Khi bạn gửi lệnh, hiện một khoảng chi phí (theo % hạn mức 5 giờ nếu quy đổi được). Luôn là khoảng, không bao giờ một con số. Không đoán theo từ khóa hay độ dài lời giao việc; nó học từ chính các lệnh cũ của bạn.
- **Chỉ hỏi khi cần.** Nếu *cận trên* của dự báo vượt phần hạn mức còn lại, lệnh bị chặn **một lần**. Gửi lại đúng lệnh đó là đồng ý. `/tf dont-ask on` tắt việc chặn.
- **Thanh trạng thái.** Hiện dự báo cho lệnh tới, và khi agent đang chạy thì hiện khoảng được cập nhật. Lệnh lớn (mặc định hơn 25% phần còn lại) chỉ bị cảnh báo ở đây.
- **Cảnh báo.** "Hạn mức còn lại có thể không đủ" luôn bật. Báo pin yếu ở 20% và 10%.
- **Bảng chi phí.** `node src/cli.ts du-an` và `lenh <dự án>` in chi phí theo dự án và theo lệnh từ lịch sử của Claude Code (chỉ đọc).
- **Chi phí của chính nó.** `/tf overhead` báo công cụ tự tốn bao nhiêu trong 7 ngày gần nhất. Mục tiêu: dưới 1% chi phí dự án.

## Lưu gì trên máy, gửi gì

Mọi thứ nằm trong `~/.token-forecast` trên máy bạn.

| Được lưu trên máy | Không bao giờ lưu, in hay gửi |
|---|---|
| Con số (token, chi phí, số bước, thời gian) | Câu lệnh của bạn |
| Con trỏ: đường dẫn file, khoảng dòng, tên lệnh, thành công hay lỗi | Câu trả lời của mô hình |
| Tên phiên, dòng recap, mô tả ngắn agent ghi ở nhãn | Code và kết quả công cụ |
| Mẫu hạn mức (% đã dùng và lúc nào) | Thông tin đăng nhập, API key (không bao giờ đọc) |

- **File lịch sử cục bộ là chỉ đọc.** Công cụ không sửa, không di chuyển, không xóa log của Claude Code hay file `transcript.jsonl` của Antigravity.
- **Không gửi gì ra mạng.** quotacast hoàn toàn không có mã mạng. Có cài đặt `telemetry` (mặc định bật) và `/tf telemetry show` cho xem trước *sẽ* gửi gì sau này: chỉ các số đã làm tròn và mã trong danh sách trắng ([src/privacy.ts](src/privacy.ts)). Tắt bằng `/tf config telemetry=off`. Trước khi bật gửi thật sẽ kiểm tra luật và cập nhật README này.
- Không muốn lưu chữ tự do? `/tf config save-text=off` ngừng lưu tên phiên, recap, mô tả nhãn và xóa phần đã lưu.

## Lệnh

Gõ trong Claude Code (dòng phải đứng một mình), hoặc chạy `node src/cli.ts <lệnh>` trong cửa sổ dòng lệnh.

| Lệnh | Tác dụng |
|---|---|
| `/tf dont-ask on` / `off` | Thôi hỏi / hỏi lại trước lệnh có thể vượt phần còn lại |
| `/tf setup-statusline` | Tự thêm hoặc cập nhật `statusLine` của quotacast trong `~/.claude/settings.json` (không ghi đè công cụ khác) |
| `/tf remove-statusline` | Gỡ `statusLine` của quotacast khỏi `~/.claude/settings.json` |
| `/tf config` | Xem cấu hình |
| `/tf config big-command=0.25` | Ngưỡng cảnh báo lệnh lớn |
| `/tf config language=vi` | Ngôn ngữ lời báo (mặc định `en`, hỗ trợ `vi`) |
| `/tf config battery=off` | Tắt báo pin yếu |
| `/tf overhead [số ngày]` | Công cụ tự tốn bao nhiêu trong N ngày (mặc định 7) |
| `/tf quota` | % hạn mức 5 giờ đã dùng |
| `/tf labels` | Đo việc gắn nhãn `[tf]` |
| `/tf telemetry show` | Xem trước dữ liệu có thể gửi (hiện chưa gửi gì) |

## Antigravity (`--provider antigravity`)

`quotacast` cũng hỗ trợ đọc lịch sử Antigravity cục bộ (`transcript.jsonl`, chỉ đọc) qua CLI — chạy 100% trên máy với **0 lời gọi mạng** (`quotacast` không tự gọi `agy`; bạn chủ động pipe đầu ra của `agy usage --json`).

1. **Ghi mốc hạn mức từ CLI** (pipe `agy usage --json` vào `stdin`):

```bash
agy usage --json | node src/cli.ts log-quota --provider antigravity
```

2. **Xem nhanh 1 dòng hạn mức & dự báo lệnh tới:**

```bash
node src/cli.ts statusline --provider antigravity
```

3. **Xem chi tiết hạn mức theo nhóm mô hình** (`Gemini Models`, `Claude and GPT models`):

```bash
node src/cli.ts quota --provider antigravity
```

- **Lưu cục bộ tách biệt:** Mốc hạn mức Antigravity được lưu riêng trong `~/.token-forecast/han-muc-antigravity.jsonl`, tách khỏi dữ liệu Claude Code (`han-muc.jsonl`) để hai nguồn không trộn lẫn.
- **Về nhãn `(thô)` / `(rough)` và `(ít dữ liệu)` / `(little data)`:** Khi chưa đủ 30 khoảng hạn mức sạch, thanh trạng thái gắn nhãn `(rough)` / `(thô)` (tạm quy đổi theo tỷ lệ `%` trên mỗi triệu token); sau khi đủ 30 khoảng sạch sẽ tự chuyển sang học trọng số riêng cho 4 loại token. Tương tự, nhãn `(little data)` / `(ít dữ liệu)` hiện cho tới khi có đủ 30 lệnh thật.

## Những dòng tiếng Anh do Claude Code tự in

Khi quotacast nói với bạn, Claude Code thêm một dòng mở đầu tiếng Anh mà công cụ không đổi được. **Đây là công cụ đang báo, không phải lỗi.** Lời của công cụ luôn bắt đầu bằng `[quotacast]` hoặc `[tf]`.

| Bạn thấy | Nghĩa là | Cần làm gì |
|---|---|---|
| `UserPromptSubmit operation blocked by hook:` + "có thể không đủ hạn mức" | Lệnh **chưa được gửi đi**. Công cụ đang hỏi. | Muốn chạy: gửi lại đúng lệnh đó. Muốn thôi hỏi: `/tf dont-ask on`. |
| `UserPromptSubmit operation blocked by hook:` + kết quả một lệnh `/tf` | Lệnh `/tf` đã chạy trên máy. "Blocked" nghĩa là nó **không bị gửi tới mô hình**, nên không tốn hạn mức. | Không cần làm gì. |
| `Original prompt:` ở cuối | Claude Code nhắc lại lệnh bị chặn để bạn gửi lại. | Mũi tên lên rồi Enter. |
| `Stop says:` hoặc `Stop hook says:` | Lời báo sau khi agent xong: giá việc tiếp theo, pin yếu, việc lớn hơn dự tính. | Chỉ để đọc. |
| Dòng hook `Stop` kèm `[tf] Missing closing label` | Agent quên dòng nhãn; công cụ yêu cầu bổ sung một lần mỗi lệnh (chỉ khi `label-retry` bật). | Không cần làm gì. Tắt: `/tf config label-retry=off`. |

## Độ chính xác: số thật, kể cả chỗ chưa tốt

Một người dùng (tác giả), một máy. Mẫu nhỏ. Nhật ký đầy đủ: [docs/accuracy-log.md](docs/accuracy-log.md) và [docs/bench-log.md](docs/bench-log.md).

"Trúng" nghĩa là chi phí thật nằm trong khoảng dự báo. Mục tiêu: khoảng 80%.

| Phép thử | Số lệnh | Trúng | Độ rộng thường gặp (cận trên / cận dưới) |
|---|---|---|---|
| Chạy lại trên lịch sử cũ, cách công thức | 686 | 84,7% | 10,1× |
| **Lệnh mới, dự báo lúc gửi, chưa nới khoảng** (từ 2026-12-04) | 30 | **63,3%** | 6,6× |
| **Lệnh mới, lúc gửi, sau khi nới theo sai số gần đây** | 30 | **66,7%** | 6,9× |
| Lệnh mới, sau bước thứ 3 của lượt chạy | 19 | 89,5% | 4,7× |
| Dự báo công cụ thật sự đã hiện lúc gửi | 11 | 54,5% | 8,6× |

**Antigravity (`Gemini Models`, chấm mù sau mốc `8e7a61b`, ngày 2026-12-15):** đã đủ **30/30** khoảng hạn mức sạch (tự chuyển từ chế độ ước lượng thô sang học trọng số riêng cho 4 loại token), giữ nguyên lõi công thức dự báo.

| Phép thử (Antigravity — `Gemini Models`) | Số lệnh | Trúng | Độ rộng thường gặp (cận trên / cận dưới) |
|---|---|---|---|
| Trước khi chạy (lệnh đủ dữ liệu `ok`; 0,0% dưới, 4,5% vượt) | 22 | **95,5%** | 11,0× |
| Trước khi chạy (tập lệnh có ≥ 3 bước) | 20 | **95,0%** | 9,1× |
| Sau bước thứ 3 của lượt chạy (5,0% dưới, 15,0% vượt) | 20 | **80,0%** | 5,0× |

Cảnh báo phình kích hoạt ở **0 / 22** lệnh trong đợt kiểm chứng này.

Chỗ chưa tốt:

- **Lúc gửi lệnh, tỷ lệ trúng thấp hơn mục tiêu 80%** (khoảng 67%). Mọi lần trật đều là chi phí *cao hơn* cận trên. Cách sửa đã thử (nới khoảng theo sai số gần đây) **không đạt tiêu chuẩn đã đặt trước** (75%). Hướng thử tiếp theo ghi trong nhật ký.
- **Khoảng rộng:** cận trên thường gấp 7 đến 10 lần cận dưới. Dùng được như "nhỏ / vừa / lớn", không dùng được như giá.
- Con số 84,7% trên lịch sử cũ đo trên dữ liệu dùng để thiết kế cách làm. Con số trung thực là 63–67% trên lệnh mới.
- Quy đổi chi phí sang "% hạn mức 5 giờ" dựa trên 32 khoảng của 3 cửa sổ, mà % là số nguyên, nên sai số (giữa 0,5 điểm) là lớn so với lệnh nhỏ.
- "Cảnh báo kịp" chưa chấm được: trong lúc đo, hạn mức 5 giờ chưa lần nào hết.
- Công cụ tự đoán loại việc làm kém (đúng 3/9), nên không còn tự đoán ý định; chỉ ghi điều agent viết ở nhãn `[tf]`.

Chi phí của chính công cụ, đo trên phiên thật: **0,13% đến 0,30%** chi phí dự án (mục tiêu dưới 1%), trên 19 đến 26 lệnh. Chi tiết và điều cần lưu ý ở trong nhật ký.

Bài test có công cụ (10 việc cố định, chạy tự động) đạt 10/10 cả khi chia 10 lệnh lẫn một lệnh. Mỗi cách chạy một lần; không chứng minh công cụ tiết kiệm tiền. Xem [docs/bench-log.md](docs/bench-log.md).

## Giới hạn đã biết

- Xây và đo trên cách dùng Claude Code của một người, gói Pro. Gói, mô hình, thói quen khác có thể khác nhiều.
- Hỗ trợ Claude Code (mặc định) và Antigravity CLI (`--provider antigravity`, hiện chạy ở tầng CLI, chưa có plugin UI riêng cho IDE). Việc của agent con không được dự báo riêng.
- Số đô la là giá API công khai, **không phải** tiền gói của bạn. Hạn mức thật của gói chỉ thấy qua % số nguyên.
- % hạn mức đọc từ dữ liệu thanh trạng thái, nên cần cài thanh trạng thái. Ở chế độ `claude -p` (không tương tác) không có thanh trạng thái nên không có mẫu % mới.
- Luồng cài đặt plugin trực tiếp từ GitHub công khai (`marketplace add`, `install`, `setup-statusline`, `remove-statusline`) đã được kiểm thử thực tế trên Windows; cách xử lý đường dẫn macOS và Linux đã có unit test nhưng chưa chạy trên máy macOS/Linux thật.

## Phát triển

```
npm install
npm run typecheck
npm test
```

Test chỉ dùng dữ liệu mẫu giả, không dùng lịch sử thật. Xem [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md), [CHANGELOG.md](CHANGELOG.md).

## Giấy phép

Phát hành theo giấy phép Apache-2.0. Xem chi tiết tại [LICENSE](LICENSE).
