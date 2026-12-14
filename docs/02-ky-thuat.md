# quotacast — Phụ lục kỹ thuật

Tài liệu kỹ thuật dành cho kỹ sư, CTO và AI agent làm việc trực tiếp trên repo `quotacast`. Đọc [docs/01-ke-hoach.md](01-ke-hoach.md) trước để nắm bối cảnh sản phẩm.

> **Quy tắc nguồn chuẩn:** Mọi khối nằm giữa `<!-- AUTO:START:... -->` và `<!-- AUTO:END:... -->` được sinh trực tiếp từ mã nguồn qua `npm run docs:sync` và được kiểm tra tự động trong `npm test`. Khi đối chiếu công thức nghiên cứu chi tiết, xem thêm [docs/phuong-phap.md](phuong-phap.md) và [docs/bien-so.md](bien-so.md).

## 1. Kiến trúc & danh sách module (`src/`)

Mã nguồn viết bằng TypeScript thuần chuẩn ESM (`erasableSyntaxOnly`, chạy thẳng trên Node.js `>= 22.18` không cần bước biên dịch, 0 runtime dependencies). Mọi file nguồn đặt phẳng trong `src/` (được kiểm soát bởi test kiểm tra không có mã gọi mạng trong `test/labels.test.ts`).

<!-- AUTO:START:src-files -->
| File (`src/`) | Vai trò |
| --- | --- |
| `actions.ts` | Đọc một lần dùng công cụ thành CON TRỎ: đường dẫn file, khoảng dòng, tên lệnh, thành công hay lỗi. |
| `alerts.ts` | Khi nào thì lên tiếng. Ngưỡng nằm trong file cấu hình; nhích vài % thì im lặng. |
| `antigravity-quota.ts` | Hạn mức Antigravity đọc từ JSON của `agy usage --json` do người dùng pipe vào stdin. |
| `antigravity-status.ts` | Quy đổi token → % hạn mức 5 giờ và thanh trạng thái 1 dòng cho Antigravity. |
| `antigravity.ts` | Đọc lịch sử cục bộ của Antigravity (chỉ đọc transcript.jsonl, không mạng, không giữ nội dung). |
| `auto-label.ts` | SỰ THẬT đo được của một lệnh, lấy từ log sau khi lệnh xong. Không gọi mô hình, không tốn token. |
| `backtest-format.ts` | In kết quả chạy thử. Chỉ in con số. |
| `backtest-new.ts` | Chạy thử cách dự báo mới trên lịch sử cũ, cạnh cách A và cách B của Việc 4 trên CÙNG các lệnh. |
| `backtest.ts` | Chạy thử dự báo trên lịch sử cũ. Chỉ làm việc với con số. Phương pháp: docs/phuong-phap.md. |
| `bench.ts` | Nhận diện và tách dữ liệu bài test (bench) khỏi lịch sử thật khi học dự báo. |
| `burn.ts` | Tốc độ tiêu thụ (burn rate) theo token và USD quy đổi. |
| `cli.ts` | Điểm vào dòng lệnh (CLI): phân tích cờ `--provider`, `--dir`, `--kho` và điều phối các lệnh. |
| `config.ts` | Cấu hình: một file duy nhất trong kho (mặc định ~/.token-forecast/cau-hinh.json). |
| `control.ts` | Lệnh điều khiển: dùng chung cho dòng lệnh và cho "/tf ..." gõ trong Claude Code. Chạy hoàn toàn trên máy. |
| `data-format.ts` | Bảng số liệu đo được: đối chiếu, sự kiện, % hạn mức, agent con. |
| `experiment.ts` | Phép thử "có biến / không biến" trên lệnh mới, và so dự báo thật với thực tế. Chỉ làm việc với con số và mã. |
| `forecast.ts` | Dự báo một lệnh. Chỉ làm việc với con số và mã nhãn; không đọc gì từ lời giao việc. |
| `format.ts` | Định dạng bảng dự án, bảng lệnh và bảng mô hình ra terminal (chỉ số, không nội dung). |
| `history.ts` | Đọc lịch sử Claude Code. CHỈ ĐỌC. |
| `hooks.ts` | Hook của Claude Code (cài trong .claude/settings.json của dự án). |
| `label-stats.ts` | Đo việc gắn nhãn: thiếu dòng tạm bao nhiêu, phân bố ý định và kiểu tương tác (chỉ theo lời agent ghi). |
| `labels.ts` | Nhãn [tf] do agent ghi trong câu trả lời. Giữ mã ngắn, thêm vài chữ mô tả nếu agent ghi. |
| `limits.ts` | Hạn mức lấy từ dữ liệu Claude Code đưa cho thanh trạng thái (trường rate_limits). |
| `messages.ts` | Mọi thông báo cho người dùng, hai ngôn ngữ. Với người dùng gói, mọi số % là % của TỔNG hạn mức 5 giờ. |
| `overhead-real.ts` | Chi phí THẬT của chính công cụ, đo trên các phiên đã chạy (không mô phỏng số lượt). |
| `overhead.ts` | Chi phí của chính công cụ, tính bằng token. Đây là ƯỚC TÍNH mô phỏng trên các lệnh cũ: độ dài chữ chèn vào quy ra token theo số ký tự, rồi tính tiền theo đúng cơ chế đệm. |
| `percent.ts` | % hạn mức 5 giờ: chia phần tăng cho các lệnh, phát hiện dùng ở ngoài, học trọng số cho từng loại token. |
| `pricing.ts` | Giá API công khai, USD cho 1 triệu token. Dùng để quy đổi, KHÔNG phải tiền gói Pro. |
| `privacy.ts` | Dữ liệu sẽ gửi đi SAU NÀY phải qua file này. Hiện chưa có chỗ nào gửi gì lên mạng. |
| `quota.ts` | Thử quy đổi chi phí sang % hạn mức 5 giờ, và kiểm tra cảnh báo kịp. Chỉ làm việc với con số. |
| `records.ts` | Bản ghi lệnh: chỉ gồm mã, mốc giờ và con số. 4 loại token giữ riêng cho từng bước và từng lệnh. |
| `setup-statusline.ts` | Cài hoặc gỡ cấu hình statusLine của quotacast trong ~/.claude/settings.json. |
| `signals.ts` | Tín hiệu từ lời giao việc. Quy tắc riêng tư: đọc trong bộ nhớ, chỉ trả về CON SỐ và có/không. |
| `statusline.ts` | Dòng trên thanh trạng thái, ba trạng thái: đang chờ người dùng gõ (dự báo lệnh tới), cảnh báo (⚠, đổi màu), đang chạy (khoảng dự báo của lệnh đang chạy). Thật ngắn. |
| `store.ts` | Kho của quotacast trên máy (mặc định ~/.token-forecast). Chỉ chứa mã và con số. |
| `telemetry.ts` | Số liệu không nội dung (lớp 3). Đợt này CHỈ dựng và cho xem trước: không có mã nào gửi lên mạng. |
| `types.ts` | Khai báo kiểu dữ liệu cốt lõi (`Usage`, `Totals`, `Step`, `Command`, `Project`, `Report`). |
| `variables.ts` | Biến số biết TRƯỚC khi chạy (docs/bien-so.md, nhóm A), quy thành mã bậc để dùng làm tín hiệu dự báo. |
<!-- AUTO:END:src-files -->

## 2. Nguồn dữ liệu, đếm token & khác biệt hai nền tảng

Cả hai nền tảng đều xuất ra cùng một kiểu báo cáo chuẩn `Report` (`src/types.ts`) để dùng chung lõi tính toán (`records.ts`, `forecast.ts`, `backtest.ts`, `burn.ts`, `format.ts`):

| Khía cạnh | Claude Code (`--provider claude`) | Antigravity (`--provider antigravity`) |
|---|---|---|
| Nguồn log cục bộ (chỉ đọc) | `~/.claude/projects/<project>/<session>.jsonl` (+ `subagents/*.jsonl`) | `%USERPROFILE%\.gemini\antigravity\brain\<conversation-id>\.system_generated\logs\transcript.jsonl` |
| File bị bỏ qua có chủ đích | File ngoài thư mục `projects`, symlink | `transcript_full.jsonl`, file `.jsonl` lạ, symlink, thư mục không có quyền đọc |
| Tách ranh giới lệnh | Dòng `user` (`promptSource`: `typed`/`queued`/`sdk` hoặc `origin.kind=human`), bỏ lệnh cục bộ `/usage`, `/clear`... | Dòng `type: "USER_INPUT"` |
| Lượt tính token | Dòng `assistant` có `message.usage` (khử trùng theo `message.id + requestId`) | Dòng `source: "MODEL"`, `type: "PLANNER_RESPONSE"` (khử trùng theo `conversationId + step_index`) |
| 4 loại token giữ riêng | `input`, `output`, `cache_read`, `cache_write` (tách 5 phút / 1 giờ) | `input_tokens`, `output_tokens`, `cache_read_tokens` (`write5m = write1h = 0`) |
| Nguồn `%` hạn mức | JSON `rate_limits` từ statusLine (số nguyên `used_percentage` 5h & 7 ngày) | Pipe `agy usage --json` vào `stdin` (`remaining_fraction` số thực 0..1 → `used = (1 - remaining_fraction) * 100`) |
| Kho lưu mốc hạn mức | `~/.token-forecast/han-muc.jsonl` | `~/.token-forecast/han-muc-antigravity.jsonl` (tách riêng, chia theo nhóm `Gemini Models` và `Claude and GPT models`) |
| Mô hình chưa có giá API | Trả `null`, hiển thị `?`/`+`, không đoán | Trả `null`, hiển thị `?`/`+`, quy đổi `%` chạy trực tiếp từ token không cần USD |

## 3. Công thức lõi, hằng số & ngưỡng cảnh báo

### Công thức chi phí một lệnh (`docs/phuong-phap.md`)

```text
chi phí ≈ giá_đọc_đệm × (N × C₀ + Δ × N(N − 1) / 2)
        + giá_đầu_ra  × (N × o)
        + phần ghi đệm / đầu vào mới (kể cả phần C₀ ghi lại khi đệm nguội)
```

- **`C₀` (biết trước):** ngữ cảnh bước đầu của lệnh. Trong phiên đang chạy lấy `endContext` của bước cuối lệnh trước (sau compact lấy `postTokens + compactExtra`); phiên mới tinh lấy trung vị đầu phiên `startStats` (tuyệt đối không kế thừa `endContext` của phiên dài khác).
- **`N, Δ, o` (phải dự báo):** số bước, tốc độ tăng ngữ cảnh mỗi bước, đầu ra mỗi bước — lấy trung vị (`typical`) của nhóm lịch sử đã lọc theo `PROVEN = ['lang']` (và nhóm ý định `[tf]` nếu có ở Claude Code).
- **Khoảng 80% & hiệu chỉnh:** tính tỷ số sai số thực tế / công thức theo thứ tự thời gian (không nhìn trước tương lai) trên toàn bộ lịch sử học được đã lọc sạch bench, lấy phân vị `p10–p90`, áp dụng `WIDE` khi ít dữ liệu (`< MIN_ALL` lệnh hoặc chưa đủ tỷ số), và áp dụng hệ số nới bất đối xứng `widening(ratios) -> { lo, hi }` theo đúng tổng mục tiêu `target = 0,8` (`budget = 0,2`, `half = 0,1`): (1) tổng trượt `loMiss + hiMiss <= 0,2` → `{ 1, 1 }`; (2) chỉ 1 đuôi vượt `0,1` → đuôi kia giữ `1`, đuôi vượt lấy `quantile(needs, min(1, target + otherMiss))`; (3) cả 2 đuôi vượt `0,1` → mỗi đuôi lấy `quantile(needs, 1 - half)`, áp `[lo / kLo, hi * kHi]` đồng nhất cho cả Claude Code và Antigravity. Cận dưới không thấp hơn mức gửi `C₀` một lần.
- **Cập nhật trong lúc chạy (`running`, từ bước 2 — dùng chung cho cả Claude Code và Antigravity):** cố định phần đã tiêu làm sàn, thay `Δ` và `o` bằng số đo thật của lệnh, ước lượng số bước còn lại từ các lệnh cũ đã đi quá bước hiện tại. Đường dẫn Antigravity gọi trực tiếp `running(..., { tokenOnly: true })` (tính trực tiếp trên 4 loại token, không cần giá USD) và `isBloated()` từ `src/alerts.ts`, nhận diện lệnh đang chạy từ `transcript.jsonl` (mỗi `PLANNER_RESPONSE` được ghi ra đĩa ngay giữa phiên).

<!-- AUTO:START:forecast-constants -->
#### Hằng số lõi dự báo, quy đổi & bộ nhãn

| Hằng số / tập mã | Giá trị | Nguồn |
| --- | --- | --- |
| `MIN_ANY` | 5 | `src/forecast.ts` — dưới mức này chỉ có mức tối thiểu |
| `MIN_GROUP` | 20 | `src/forecast.ts` — số lệnh tối thiểu để dùng nhóm riêng |
| `MIN_ALL` | 30 | `src/forecast.ts` — dưới mức này khoảng bị nới rộng |
| `WIDE` | lo = 0.25, hi = 6 | `src/forecast.ts` — hệ số nới tối thiểu khi ít dữ liệu |
| `CALIBRATION` | recent = 30, target = 0.8, cap = 4, minRatios = 10 | `src/forecast.ts` — hiệu chỉnh `widening(ratios)` bất đối xứng `{ lo, hi }` (3 nhánh theo tổng mục tiêu `target`) |
| `PROVEN` | `lang` | `src/variables.ts` — tín hiệu đã chứng minh được phép lọc nhóm |
| `MIN_ROUGH` / `MIN_WEIGHTS` | 5 / 30 | `src/percent.ts` — số khoảng sạch cho quy đổi thô / hồi quy 4 loại token |
| `TYPES` (ý định) | `question`, `explore`, `change`, `fix`, `build`, `ops`, `run-plan` | `src/labels.ts` |
| `TOPICS` (chủ đề) | `measure`, `forecast`, `hooks`, `display`, `docs`, `bench`, `new` | `src/labels.ts` |
| `INTERACTIONS` (kiểu tương tác) | `directive`, `feedback-loop`, `task-iteration`, `learning`, `validation` | `src/labels.ts` |

#### Ngưỡng cảnh báo & cấu hình mặc định (`src/config.ts`)

| Khóa CLI (`config`) | Khóa lưu JSON | Mặc định |
| --- | --- | --- |
| `language` | `ngon_ngu` | `"en"` |
| `big-command` | `nguong_lenh_lon` | `0.25` |
| `battery` | `muc_pin` | `[20,10]` |
| `bloat-points` | `phinh_diem` | `3` |
| `bloat-ratio` | `phinh_ty_le` | `0.25` |
| `dont-ask` | `dung_hoi_toi` | `false` |
| `resend-minutes` | `gui_lai_trong_phut` | `60` |
| `label-reminder` | `nhac_nhan` | `true` |
| `label-always` | `nhac_moi_lenh` | `false` |
| `label-retry` | `bo_sung_nhan` | `false` |
| `group-min` | `nhom_toi_thieu` | `20` |
| `telemetry` | `telemetry` | `true` |
| `save-text` | `luu_chu` | `true` |
<!-- AUTO:END:forecast-constants -->

## 4. Danh sách lệnh CLI & cờ tham số

<!-- AUTO:START:cli-commands -->
#### Lệnh dòng lệnh (`node src/cli.ts <lệnh>`)

| Lệnh | Tác dụng |
| --- | --- |
| `du-an` | chi phí theo dự án / hội thoại (mặc định) |
| `lenh <tên dự án>` | chi phí theo từng lệnh của một dự án / hội thoại |
| `mo-hinh` | số đầy đủ theo mô hình, để đối chiếu |
| `quota` | % hạn mức đã dùng, theo số ghi được gần nhất (tên phụ: han-muc) |
| `log-quota` | ghi % hạn mức từ stdin (Claude Code statusLine hoặc pipe agy usage --json) (tên phụ: ghi-han-muc) |
| `statusline` | xem nhanh thanh trạng thái 1 dòng (hạn mức + dự báo lệnh tới) |
| `du-bao-thu` | chạy thử dự báo trên lịch sử cũ và chấm điểm |
| `du-bao-moi` | chạy thử cách dự báo hiện tại, so với Việc 4 |
| `quy-doi` | thử quy đổi chi phí sang % hạn mức 5 giờ |
| `hoc` | đọc toàn bộ lịch sử, ghi bản tóm tắt (chỉ số) vào kho |
| `so-do` | bảng đo từng lệnh: 4 loại token, agent con, sự kiện, % hạn mức |
| `bien-so` | thử từng biến số trên lệnh mới (--tu, --den đổi khoảng thời gian) |
| `telemetry show` | xem trước số liệu không nội dung (CHƯA gửi gì); reset-id: đổi mã máy |
| `labels [dự án]` | đo việc gắn nhãn [tf] (tên phụ: nhan) |
| `overhead [ngày\|ISO]` | chi phí THẬT của công cụ ở dự án hiện tại (mặc định 7 ngày) |
| `chi-phi-cong-cu` | ước tính công cụ tự tốn bao nhiêu (đọc CLAUDE.md ở thư mục hiện tại) --truoc <file CLAUDE.md cũ> để so với cách cũ |
| `dont-ask on\|off` | tắt hoặc bật việc hỏi trước khi chạy lệnh vượt phần còn lại |
| `config [k=v]` | xem hoặc đổi cấu hình, ví dụ big-command=0.25 (tên phụ: cau-hinh) |
| `setup-statusline` | tự thêm statusLine của quotacast vào ~/.claude/settings.json |
| `remove-statusline` | gỡ statusLine của quotacast khỏi ~/.claude/settings.json |
| `hook` | dùng làm hook của Claude Code (đọc JSON từ đầu vào) |

#### Cờ dòng lệnh

| Cờ | Tác dụng |
| --- | --- |
| `--provider <tên>` | nguồn dữ liệu: claude (mặc định) hoặc antigravity |
| `--dir <thư mục>` | thư mục lịch sử cần đọc (projects của Claude Code hoặc brain của Antigravity) |
| `--conversation <id>` | mã hội thoại hiện tại (dùng cho statusline/log-quota Antigravity) |
| `--prompt <chuỗi>` | lời giao việc hiện tại để trích ngôn ngữ (hoặc biến môi trường QUOTACAST_PROMPT) |
| `--bench` | gắn thẻ phiên bài test (hoặc QUOTACAST_BENCH=1) để tách khỏi lịch sử thật |
| `--gom-bench` | tính gộp cả dữ liệu bài test khi chạy bien-so / du-bao-thu / du-bao-moi |
| `--so <n>` | số lệnh gần nhất cần hiện (mặc định 20, 0 = tất cả) |
| `--kho <thư mục>` | nơi lưu số hạn mức (mặc định ~/.token-forecast) |

Tên phụ tiếng Việt (`ALIASES`): `cau-hinh` → `config` · `nhan` → `labels` · `han-muc` → `quota` · `ghi-han-muc` → `log-quota`.
<!-- AUTO:END:cli-commands -->

## 5. Riêng tư & bảo mật

Dữ liệu được phân tách rõ theo 4 lớp (chi tiết thực thi ở `src/privacy.ts` và `src/telemetry.ts`):

1. **Lớp 1 — Chỉ trên máy (mặc định):** lịch sử bản tóm tắt theo phiên (`~/.token-forecast/phien/*.json`), mốc hạn mức (`han-muc.jsonl`, `han-muc-antigravity.jsonl`) và cấu hình (`cau-hinh.json`). Không bao giờ lưu nội dung câu lệnh, câu trả lời hay mã nguồn; `save-text=off` xóa cả tên phiên, recap và mô tả ngắn.
2. **Lớp 2 — Dữ liệu test giả lập:** chỉ tạo trong `tmpdir` hoặc `test/fixtures`; tuyệt đối không đưa log thật vào repo.
3. **Lớp 3 — Telemetry không nội dung (chỉ xem trước, chưa gửi):** đi qua danh sách trắng duy nhất `outgoing()` trong `src/privacy.ts` (chỉ nhận số làm tròn 2 chữ số có nghĩa và mã cố định; tên khu vực đổi thành mã ngẫu nhiên theo dự án; mã máy đổi được qua `telemetry reset-id`).
4. **Lớp 4 — Chia sẻ nội dung có chọn lọc:** chưa triển khai; chỉ thực hiện sau này khi người dùng chủ động yêu cầu và xem trước.

**Kiểm chứng tự động 0 mã gọi mạng:** `test/labels.test.ts` quét toàn bộ file trong `src/` và khẳng định không tồn tại `fetch(`, `node:http(s)`, `node:net`, `node:dgram`, `node:tls`, `XMLHttpRequest` hay `WebSocket(`. Với Antigravity, `quotacast` không tự gọi `agy`; người dùng chủ động pipe đầu ra `agy usage --json` vào `stdin`.

## 6. Nhật ký quyết định kỹ thuật quan trọng

| Quyết định | Lý do & bằng chứng đo được |
|---|---|
| **Bỏ tự đoán ý định từ prompt bằng quy tắc** | Đo thực tế chỉ trùng nhãn agent **33% (3/9)** và hồi quy `N` từ độ dài/file/log kém hơn lấy trung vị lịch sử (sai 2,20× so với 2,00×). Hiện chỉ rút đúng 1 tín hiệu đã chứng minh từ prompt là mã ngôn ngữ `lang` (`PROVEN = ['lang']`), còn ý định chỉ đọc từ nhãn `[tf]` agent ghi. |
| **Tắt mặc định yêu cầu bổ sung nhãn (`label-retry=false`)** | Bắt agent trả lời thêm một lượt để bổ sung nhãn thiếu tốn thêm ~1,5% hạn mức (vượt mục tiêu `< 1%`). Tắt mặc định kéo chi phí thật của công cụ xuống **0,13% – 0,30%**. |
| **Chỉ chặn khi cận trên vượt phần còn lại (và cho tắt bằng `dont-ask`)** | Giảm phiền nhiễu; lệnh lớn (`> 25%` phần còn lại nhưng chưa vượt `100%`) chỉ đổi màu và gắn `⚠` trên thanh trạng thái. |
| **Không đoán giá API cho mô hình lạ** | Tránh sai số âm thầm; `costUSD()` trả `null`, hiển thị `?`/`+` và cảnh báo rõ tên mô hình chưa có giá. Quy đổi `%` cho Antigravity tính thẳng từ 4 loại token, không phụ thuộc USD. |
| **Dùng `remaining_fraction` số thực của `agy usage --json` qua `stdin`** | Log cục bộ Antigravity không lưu `%` hạn mức; `agy usage --json` trả số thực chính xác 16 chữ số theo từng nhóm (`Gemini Models`, `Claude and GPT models`). Nhận qua `stdin` giữ `quotacast` 100% không gọi mạng và cho phép hiệu chuẩn `rough` ngay từ 1 khoảng sạch (lên `nonNegativeFit` 4 loại token từ 30 khoảng sạch). |
| **Tách `C₀` theo `conversationId` trên Antigravity** | Nếu không truyền `conversationId`, một hội thoại mới tinh sẽ bị kế thừa `endContext` lớn của hội thoại dài khác. Đã bổ sung `--conversation` + `--prompt` (hoặc `QUOTACAST_PROMPT`) để hội thoại mới luôn dùng `startStats`. |
| **Tách dữ liệu bài test (`bench`) theo cờ/thư mục, không lọc theo `topic=bench`** | Các phiên bench tự động (`bench-1A/2A`, `tf-bench`, `plugin-test`) từng làm đẹp giả độ trúng lệnh mới (10/10 lệnh `bench-1A`) và làm nhiễu `startStats`/`typical`/`widening`. Đã tách mặc định trong `src/bench.ts` qua `QUOTACAST_BENCH=1`, `--bench`, file `.quotacast-bench` (Antigravity) và tên thư mục bench chuẩn — nhưng giữ lại lệnh gắn `topic=bench` trong dự án thật vì đó là công việc phát triển thật. |
| **Loại `RECENT_WINDOW = 100`, chốt `widening` bất đối xứng `{ lo, hi }` theo 3 nhánh (tổng mục tiêu `0,8`)** | Thử nghiệm `RECENT_WINDOW = 100` làm giảm độ trúng Claude Code (`50,0% → 38,9%`); còn tách `widening` theo ngưỡng cứng `10%`/đuôi đã siết phân vị đuôi trên từ `p80` lên `p90` khiến độ rộng Claude Code phình gấp đôi (`9,3× → 18,1×`). Đã loại `RECENT_WINDOW = 100` và chốt `widening(ratios) -> { lo, hi }` theo đúng tổng mục tiêu `target = 0,8` (3 nhánh khép kín: tổng trượt `≤ 20%` giữ `{ 1, 1 }`, lệch 1 đuôi lấy `target + otherMiss`, lệch cả 2 đuôi lấy `1 - half`), dùng chung cho cả Claude Code và Antigravity; **mốc chấm điểm thật sẽ đo mù trên `≥ 20` lệnh làm việc thật mới phát sinh sau commit này**. |
| **Giới hạn hiển thị hook UI trên Antigravity App `2.40.0`** | Theo spec nội bộ, `PreInvocation` hỗ trợ `metadata.user_markdown` hiển thị inline 0 token, nhưng backend Antigravity tới bản `2.40.0` đang bị lỗi `proto_utils.go` (`cannot convert string to message`) làm hủy toàn bộ `injectSteps` khi `metadata` khác rỗng. Tạm thời hook cục bộ dùng `systemMessage` thuần (~30–35 token/lượt) hoặc chạy trực tiếp `node src/cli.ts statusline --provider antigravity` (0 token) cho tới khi Antigravity vá lỗi. |
| **Nối lõi Nhịp 2 (`running()` + `isBloated`) cho Antigravity & giữ nguyên ở tầng CLI 0 token** | Đã xác minh `transcript.jsonl` flush từng bước `PLANNER_RESPONSE` ra đĩa ngay giữa phiên; đã nối trực tiếp `running(..., { tokenOnly: true })` và `isBloated()` cho Antigravity (`src/antigravity-status.ts`, hỗ trợ đủ `en`/`vi` và kiểm chứng qua `bien-so --provider antigravity`). Đo walk-forward sau bước 3 cho thấy độ rộng rút mạnh (`24,0× → 3,3×` trên 34 lệnh `≥ 3` bước) nhưng độ trúng giảm (`85,3% → 58,8%`, tập `ok` `n = 12` từ `83,3% → 41,7%`). Quyết định giữ Nhịp 2 ở tầng CLI 0 token (không gắn hook `PostToolUse`/`systemMessage`) và giữ nguyên lõi `running()` dùng chung chưa hiệu chỉnh thêm cho tới khi gom đủ mẫu đo mù. |
| **Chuẩn hóa CLI song ngữ (`en` mặc định / `vi`) & đổi tiền tố hiển thị sang `[quotacast]`** | `src/cli.ts` đọc sớm cấu hình `ngon_ngu` (mặc định `en`, hỗ trợ `vi`) cho `--help`, lỗi tham số, và khối `catch` (`Error:` / `Lỗi:`), trong khi `scripts/sync-docs.ts` ưu tiên đọc `HELP_VI` để giữ `docs/02-ky-thuat.md` đồng nhất tiếng Việt. Tiền tố thông báo người dùng đã chuyển sang `[quotacast]`, giữ tương thích ngược cho lệnh `/tf`, biến `TOKEN_FORECAST_DIR`, và thư mục `~/.token-forecast`. |
