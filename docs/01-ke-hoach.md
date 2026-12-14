# quotacast — Bản kế hoạch & tổng quan bàn giao

Tài liệu dành cho người đọc lần đầu, đối tác kỹ thuật hoặc AI agent ở phiên mới. Chi tiết công thức, kiến trúc và danh sách lệnh nằm tại [docs/02-ky-thuat.md](02-ky-thuat.md).

> **Lưu ý tên gọi:** Tên sản phẩm chính thức là **`quotacast`** (mã nguồn mở Apache-2.0). Một vài định danh cũ từ bản mẫu đầu vẫn được giữ trong mã nguồn để tương thích ngược: lệnh `/tf`, biến môi trường `TOKEN_FORECAST_DIR` và thư mục lưu cục bộ `~/.token-forecast`.

## 1. Thông số nhanh từ mã nguồn

<!-- AUTO:START:project-meta -->
| Thông số | Giá trị hiện tại trong mã nguồn |
| --- | --- |
| Tên gói & giấy phép | `quotacast` · Apache-2.0 |
| Phiên bản trên `package.json` | `0.2.0` (đang phát triển nhánh `v0.2`) |
| Yêu cầu Node.js | `>=22.18` (chạy thẳng TypeScript, không cần build) |
| Thư viện chạy kèm (runtime deps) | `0` (zero runtime dependencies) |
| Nguồn dữ liệu (`--provider`) | `claude` (mặc định), `antigravity` |
| Quy mô mã nguồn | `38` file trong `src/` · `16` file test trong `test/` |
| Bảng giá API công khai (`src/pricing.ts`) | `21` mô hình (mô hình ngoài bảng trả `null`, hiển thị `?`) |
<!-- AUTO:END:project-meta -->

## 2. Vấn đề & giải pháp

Người dùng AI coding agent theo gói thuê bao (Claude Code Pro/Max, Google AI trên Antigravity) thường không biết lệnh sắp gửi sẽ tiêu bao nhiêu phần hạn mức 5 giờ / tuần. Khi hạn mức cạn giữa chừng, công việc bị gián đoạn đột ngột.

**`quotacast`** là công cụ CLI **100% local-first** (không gọi mạng, không đọc API key, 0 thư viện ngoài lúc chạy) tập trung vào **quyền kiểm soát của người dùng** với 2 nhịp cốt lõi:

1. **Nhịp 1 — Dự báo khoảng trước khi chạy:** dựa trên ngữ cảnh nền hiện tại (`C₀`) và lịch sử lệnh cũ của chính người dùng, đưa ra một **khoảng** (ví dụ `lệnh tới ~1,2–9,5% · còn lại sau đó ~56–65%`), tuyệt đối không đưa một con số giả chính xác.
2. **Nhịp 2 — Cập nhật trong lúc chạy:** sau 2–3 bước đầu, thay ước lượng bằng tốc độ phình ngữ cảnh (`Δ`), đầu ra (`o`) và phần đã tiêu **thật** của lệnh đó để thu hẹp khoảng và cảnh báo nếu việc đang phình lớn hơn dự tính.

**Nguyên tắc kiểm soát mặc định:** chỉ cảnh báo (pin yếu ở `20%` và `10%`, lệnh lớn khi cận trên vượt `25%` phần còn lại). Chỉ hỏi chặn một lần khi cận trên vượt hẳn phần hạn mức còn lại — và người dùng có thể tắt việc hỏi bằng `dont-ask on`.

## 3. Định vị cạnh tranh & Động lực kinh tế

AI thông minh hơn giúp giảm lỗi cú pháp lặp lại, nhưng không làm biến mất bài toán chi phí khó đoán: mô hình càng mạnh, người dùng càng giao tác vụ lớn hơn, kéo dài ngữ cảnh nền (`C₀`) và chạy nhiều subagent hơn. Khả năng các hãng AI tự giải quyết bài toán này phụ thuộc trực tiếp vào mô hình thu tiền của họ:

| Mô hình trả tiền | Kinh tế phía hãng AI | Động lực của hãng | Hệ quả chiến lược cho `quotacast` |
|---|---|---|---|
| **Gói thuê bao phẳng** (Pro, Max, Ultra) | Người dùng cày nặng làm hãng lỗ biên GPU khi chi phí chạy thật vượt giá gói. | **Có động lực** giảm lãng phí (tối ưu cache, nhắc nén ngữ cảnh, hiển thị mục ngốn hạn mức). | Rủi ro bị hãng tích hợp sẵn rất cao. Bản cá nhân chỉ đóng vai trò bàn đạp kiểm chứng độ trúng và hành vi (mục tiêu 5–10 dev thử nghiệm trên GitHub), không phải hào phòng thủ dài hạn. |
| **API / Trả theo lượng dùng** (API trực tiếp, Bedrock, Vertex, overage) | Mỗi token đốt thêm là doanh thu trực tiếp của hãng. | **Xung đột lợi ích.** Hãng làm trần chi tiêu theo tháng để khách không sốc hóa đơn, nhưng không có động lực dựng phanh trước từng lệnh làm giảm 20–30% sản lượng token bán ra. | **Cửa sống bền nhất (B2B):** dự báo và phanh chi phí độc lập ngay trước khi lệnh chạy. |
| **Môi trường đa hãng** (Claude, Gemini, OpenAI, Cursor...) | Các hãng cạnh tranh trực tiếp giữ chân người dùng trong hệ sinh thái riêng. | **Không làm.** Không hãng nào xây chuẩn đo trung lập hoặc chỉ ra đối thủ rẻ hơn cho cùng một loại tác vụ. | **Lợi thế trung lập:** dùng chung một lõi dự báo và chuẩn đo xuyên suốt nhiều công cụ AI. |

### 3 trụ cốt lõi và thứ tự ưu tiên

1. **Dự báo trước & hãm phanh (Ưu tiên tuyệt đối):** Kéo độ trúng dự báo lệnh mới đạt `75–80%+`, tách dữ liệu bài test khỏi lịch sử thật (đã xong), giữ nhịp cập nhật khi đang chạy đạt `85%+`. Đã nâng cấp `widening` bất đối xứng `{ lo, hi }` dùng chung cho cả hai nền tảng (loại `RECENT_WINDOW = 100` do làm nhiễu phân vị trên Claude Code); **mốc cắt chấm mù Nhịp 1 được khóa cố định tại commit `8e7a61b` (`2026-12-13T21:33:16Z` / `2026-12-14T04:33:16+07:00`)** — chỉ kết luận sau khi gom đủ `≥ 20` lệnh làm việc thật mới phát sinh sau mốc này (không lấy 18 lệnh đã thấy để kết luận đạt mục tiêu). Không làm thêm tiện ích hiển thị râu ria khi số dự báo chưa đủ tin cậy.
2. **Trung lập đa hãng (Giữ nguyên 2 hãng hiện có):** Vận hành chung một lõi dự báo chuẩn hóa trên **Claude Code** và **Antigravity**. Chưa mở rộng sang Cursor hay Codex ở giai đoạn này để tránh phân tán công sức bảo trì định dạng log.
3. **Khóa chi phí theo đầu việc & phanh chính sách B2B (Làm nền trước, triển khai sâu sau):** Bắt tác vụ phình vượt dự toán (`isBloated`) ở bản cá nhân; chỉ xây lớp kiểm soát đội nhóm khi Trụ 1 đạt độ trúng ổn định.

### Khác biệt ở mảng B2B (chưa code ở giai đoạn hiện tại)

Ở doanh nghiệp chạy API, **người bấm Enter không phải người trả hóa đơn** nên cảnh báo mềm dễ bị bỏ qua. `quotacast` không làm dashboard thống kê tổng chi tiêu từng nhân viên (trùng tính năng sẵn có trên Console của hãng AI và dễ khiến kỹ sư tìm cách tắt công cụ), mà tập trung vào 2 lớp hãng không làm:

* **Phanh chính sách ngay lúc bấm (Policy Guardrails):** Áp luật chung khi lệnh dự báo vượt ngưỡng tiền hoặc ngữ cảnh `C₀` quá dày (yêu cầu ghi lý do ngắn, gợi ý mở phiên mới, hoặc tự dừng khi đang chạy bị phình vượt dự toán) — chặn tiền thất thoát trước khi chạy thay vì đợi báo cáo cuối tháng.
* **Đo chi phí lãng phí tránh được (Avoidable Waste):** Tách chi phí làm việc thật khỏi chi phí phát sinh từ thao tác (bỏ qua cảnh báo, giữ phiên `C₀` kéo dài, vòng lặp bị phanh lại) để đo trực tiếp số tiền công cụ tiết kiệm cho doanh nghiệp.

*Điều kiện tiên quyết:* Chỉ bật cơ chế phanh chặn ở B2B khi độ trúng dự báo trước khi chạy vượt mốc `75–80%+` để tránh báo ảo gây gián đoạn công việc.

## 4. Trạng thái thực tế theo nền tảng

| Hạng mục | Claude Code (`--provider claude`) | Antigravity (`--provider antigravity`) |
|---|---|---|
| Đọc log cục bộ & tính burn rate | **Đã xong** (`src/history.ts`, `src/format.ts`) | **Đã xong** (`src/antigravity.ts`, `src/burn.ts`) |
| Đo `%` hạn mức thật | **Đã xong** (qua `rate_limits` của statusLine) | **Đã xong** (pipe `agy usage --json` vào `log-quota`, lưu riêng) |
| Quy đổi token → `%` hạn mức | **Đã xong** (`src/percent.ts`, `%` số nguyên) | **Đã xong** (`src/antigravity-status.ts`, `remaining_fraction` số thực) |
| Dự báo khoảng trước khi chạy (`C₀`, `lang`, `widening`) | **Đã xong** (`src/forecast.ts`, `src/hooks.ts`) | **Đã xong** (`src/antigravity-status.ts`, `statusline`) |
| Thanh trạng thái 1 dòng & cảnh báo `⚠` | **Đã xong** (tích hợp statusLine, cài/gỡ 1 lệnh qua `/tf setup-statusline` & `/tf remove-statusline`) | **Đang thử nghiệm** (CLI `statusline` xong; hook UI chờ vá `user_markdown`) |
| Cập nhật trong lúc chạy (`running`) & báo phình | **Đã xong** (`src/statusline.ts`, `PostToolBatch`) | **Đã xong phần lõi** (`running()` + `isBloated` dùng chung trong `src/antigravity-status.ts`, `transcript.jsonl` flush từng bước; UI thời gian thực chờ thanh trạng thái/vá `user_markdown`) |
| Chặn lệnh vượt phần còn lại & lệnh `/tf` cục bộ | **Đã xong** (`src/hooks.ts`, `src/control.ts`) | **Chưa làm** |
| Tách dữ liệu bài test (`bench`) khỏi lịch sử thật | **Đã xong** (`src/bench.ts`, `--bench`, `QUOTACAST_BENCH=1`) | **Đã xong** (`src/bench.ts`, `.quotacast-bench`, `--bench`) |
| Đóng gói plugin cài 1 lệnh | **Đã kiểm thử thực tế trên Windows** (cài trực tiếp từ GitHub: `marketplace add`, `install`, `setup-statusline`, `remove-statusline`; chưa test máy macOS/Linux thật) | **Chưa làm** |

## 5. Kết quả đo thực tế & giới hạn cần biết

Mọi con số dưới đây là số đo thật trên **1 người dùng, 1 máy Windows** (chi tiết đầy đủ ở [docs/accuracy-log.md](accuracy-log.md) và [docs/bench-log.md](bench-log.md)):

- **Backtest lịch sử cũ (686 lệnh, không nhìn trước tương lai):** cách công thức trúng **84,7%**, độ rộng trung vị **10,1×**. Khi thay số bước thật vào công thức, `R² = 0,94` trên thang log (xác nhận công thức đúng, phần khó là đoán `N` trước khi chạy).
- **Lệnh mới Claude Code (từ 2026-12-04):**
  - *Trước khi tách bài test (32 lệnh gồm `bench-1A/2A`, `tf-bench`, `plugin-test`):* trúng **59,4%** (mốc 28 lệnh trước đó là **67,9%**, được nâng giả bởi 10/10 lệnh trúng của `bench-1A`).
  - *Sau khi tách sạch bài test (chỉ còn **18 lệnh làm việc thật**):* trúng **50,0% (9/18)** trước khi chạy (0% dưới, 50,0% vượt cận trên, rộng trung vị **9,3×**); sau bước 3 đạt **70,0%** (10 lệnh, rộng trung vị **5,1×**). **Chưa đạt mục tiêu `75–80%`** và mẫu thật còn dưới ngưỡng tối thiểu 20 lệnh.
- **Antigravity — Chấm mù hoàn tất sau mốc `8e7a61b` (chốt ngày `2026-12-15`, `Gemini Models`, loại sạch bench):**
  - *Quy đổi `%` hạn mức:* đã đạt **`30 / 30` khoảng sạch** (tự chuyển từ `rough` sang `weights` — học trọng số riêng cho 4 loại token).
  - *Nhịp 1 — Trước khi chạy (**`22 / 20` lệnh `ok`**):* trúng **95,5%** (0,0% dưới, 4,5% vượt), độ rộng trung vị **11,0×** (trên tập `≥ 3` bước — `n = 20`: trúng **95,0%**, độ rộng trung vị **9,1×**).
  - *Nhịp 2 — Sau bước 3 (**`20` lệnh**):* trúng **80,0%** (5,0% dưới, 15,0% vượt), độ rộng trung vị **5,0×**; cảnh báo phình kích hoạt **0/22** lệnh.
  - *Quyết định chốt cho `v0.2.0`:* **giữ nguyên hoàn toàn lõi dự báo** (`forecast()`, `widening()`, `running()`) vì cả Nhịp 1 lẫn Nhịp 2 đều vượt/đạt mục tiêu khi đủ 30/30 khoảng sạch `weights`.
- **Mốc cắt chấm mù Nhịp 1 — commit `8e7a61b` (`2026-12-13T21:33:16Z` / `2026-12-14T04:33:16+07:00`):**
  - *Tiến độ hiện tại (chỉ tính dữ liệu thật, không bench):* Antigravity **đã hoàn tất** (**`22 / 20`** lệnh `ok` · **`30 / 30`** khoảng sạch `weights`); Claude Code **`0 / 20`** lệnh mới.
  - *Lệnh chạy lại bảng chấm mù:* `node src/cli.ts bien-so --tu 2026-12-13T21:33:16Z` (Claude Code; thêm `--provider antigravity` cho Antigravity).
- **Chi phí tự tiêu thụ của công cụ:** đo thật **0,13% – 0,30%** chi phí dự án (đạt mục tiêu **< 1%**).
- **Bài test chuẩn (`bench-log.md`):** 10/10 điểm ở cả phiên có và không có công cụ; mỗi cấu hình mới chạy 1 lần nên **chưa đủ để chứng minh tiết kiệm chi phí**.

**Giới hạn bắt buộc phải ghi rõ khi bàn giao:**
1. Mẫu đo còn nhỏ (1 người dùng, 1 gói Pro cho Claude Code và 1 tài khoản cá nhân trên Antigravity), chưa kiểm chứng trên gói Team/Enterprise hoặc trên máy macOS/Linux thật.
2. Trên Claude Code, mục tiêu trúng **`75–80%`** lúc gửi lệnh **chưa được kiểm chứng mù** (cần đủ `≥ 20` lệnh mới sau mốc `8e7a61b`); trên Antigravity đã đạt **95,5%** (Nhịp 1, rộng 11,0×) và **80,0%** (Nhịp 2 sau bước 3, rộng 5,0×) sau khi đủ 30/30 khoảng sạch `weights`. Khoảng dự báo vẫn phù hợp để phân loại *nhỏ / vừa / lớn* hơn là báo giá chính xác.
3. Đối chiếu log Claude Code với tổng chi phí tự ghi (`cost-state`): 7/15 phiên lệch trên 5% (do yêu cầu ngầm không ghi lượt) và đã được gắn cờ `thiếu dữ liệu`.
4. Chưa có mã gửi telemetry lên mạng; cần rà soát pháp lý trước khi kích hoạt.

## 6. Lộ trình phát triển

- **Sprint 1 (`v0.1.0`, nhánh `main` — đã xong):** đo hạn mức thật Claude Code, dự báo khoảng trước và trong khi chạy, cảnh báo lệnh lớn/pin yếu, chi phí công cụ `< 1%`, đóng gói plugin, 79 unit test.
- **Sprint 2 (`v0.2.0`, nhánh `v0.2` — sẵn sàng chốt release):**
  - *Đã xong:* hỗ trợ đầy đủ `--provider antigravity` (đọc `transcript.jsonl`, burn rate, nhận hạn mức số thực từ `agy usage --json` qua `stdin`, quy đổi token → `%`, đồng bộ `C₀ / lang / widening`, thanh trạng thái 1 dòng + xử lý hết hạn cửa sổ, và phần lõi Nhịp 2 `running()` + `isBloated` dùng chung với Claude Code), bổ sung `/tf setup-statusline` & `/tf remove-statusline` (tự cấu hình `settings.json` không ghi đè công cụ khác, hỗ trợ cả `src/cli.ts` lẫn `dist/cli.js`), chuẩn hóa CLI `--help`/thông báo lỗi song ngữ `en` (mặc định) / `vi`, dọn tiền tố hiển thị `[token-forecast]` → `[quotacast]`, cập nhật hướng dẫn Antigravity CLI vào `README.md`/`README.vi.md`, cơ chế tài liệu tự đồng bộ, tách dữ liệu bài test (`bench`) khỏi lịch sử học dự báo cho cả hai nền tảng, nâng cấp `widening` bất đối xứng `{ lo, hi }` dùng chung, **hoàn tất chấm mù Antigravity (`22/20` lệnh `ok` đạt 95,5% Nhịp 1 / 80,0% Nhịp 2, `30/30` khoảng sạch `weights`) — quyết định giữ nguyên lõi dự báo cho `v0.2.0`**, và nâng lên **116 unit test**.
  - *Ưu tiên tiếp theo:* thu gom và **đo mù trên `≥ 20` lệnh Claude Code làm việc thật mới phát sinh sau mốc `8e7a61b`**; kiểm chứng biến kiểu tương tác & nhóm cha; đưa lên GitHub cho 5–10 dev thử nghiệm thực tế (kể cả trên máy macOS/Linux thật).
- **Dài hạn:** gắn hiển thị Nhịp 2 thời gian thực cho Antigravity khi IDE hỗ trợ thanh trạng thái hoặc vá lỗi `user_markdown`, triển khai Policy Guardrails & Dashboard Avoidable Waste cho B2B (chỉ sau khi Trụ 1 đạt ổn định `75–80%+`), và kích hoạt telemetry opt-in sau rà soát pháp lý.

## 7. Cách bên thứ 3 tự kiểm chứng nhanh

Không cần tài khoản AI hay dữ liệu cá nhân; toàn bộ test chạy bằng dữ liệu mẫu giả lập:

```bash
node --version          # yêu cầu >= 22.18
npm test                # chạy toàn bộ unit test + kiểm tra đồng bộ docs + kiểm tra 0 mã gọi mạng
node scripts/sync-docs.ts --check
```

Để đọc thẳng công thức chi tiết và nhật ký số liệu gốc (không qua tóm tắt):
- Công thức & kỹ thuật: [docs/phuong-phap.md](phuong-phap.md), [docs/bien-so.md](bien-so.md), [docs/02-ky-thuat.md](02-ky-thuat.md).
- Số đo thật (kể cả phần chưa tốt): [docs/accuracy-log.md](accuracy-log.md), [docs/bench-log.md](bench-log.md).
