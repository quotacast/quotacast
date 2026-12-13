# Claude Code lưu lịch sử phiên như thế nào (máy Windows của founder)

Khảo sát ngày 2026-12-03. Số liệu lấy từ **bản sao lưu**, Claude Code phiên bản 2.1.319 đến 2.1.334.
Tài liệu này chỉ ghi tên trường, kiểu dữ liệu và con số. Không có nội dung câu lệnh hay code.

## 1. Vị trí

- Thư mục cấu hình: biến `CLAUDE_CONFIG_DIR` nếu có, nếu không là `<thư mục người dùng>\.claude`. Trên máy này biến không được đặt.
- Lịch sử phiên: `%USERPROFILE%\.claude\projects\` (Windows) hoặc `~/.claude/projects/`
- Danh sách câu lệnh đã gõ: `%USERPROFILE%\.claude\history.jsonl` (Windows) hoặc `~/.claude/history.jsonl`

```
projects\<tên-dự-án>\<mã-phiên>.jsonl                          phiên chính
projects\<tên-dự-án>\<mã-phiên>\subagents\agent-<id>.jsonl     subagent
projects\<tên-dự-án>\<mã-phiên>\subagents\agent-<id>.meta.json thông tin subagent
projects\<tên-dự-án>\<mã-phiên>\tool-results\                  kết quả công cụ cỡ lớn (nội dung, không cần đọc)
projects\<tên-dự-án>\memory\                                   ghi nhớ (nội dung, không cần đọc)
```

Mỗi file `.jsonl` là nhiều dòng, mỗi dòng là một bản ghi JSON.

**Không đọc, không sao chép:** `.claude\.credentials.json` (thông tin đăng nhập).

## 2. Sao lưu

- Nơi lưu: `<thư mục ngoài dự án>\token-forecast-backup\` (`projects\` và `history.jsonl`), nằm ngoài thư mục dự án.
- Kiểm tra mã băm SHA-256 ngay sau khi chép: 55/55 file giống hệt bản gốc, khoảng 330 MB.
- Đây là ảnh chụp tại một thời điểm. Phiên đang chạy sẽ tiếp tục dài thêm ở bản gốc.
- Chưa chép `.claude\file-history\` (bản lưu code để hoàn tác, không phải lịch sử phiên).
- Ngày 2026-12-03 đã đặt `"cleanupPeriodDays": 365` trong `settings.json` (trước đó không đặt; theo mặc định mà tôi biết, chưa kiểm chứng trên máy này, là khoảng 30 ngày). Bản `settings.json` cũ nằm ở `token-forecast-backup\settings.json.before`.

## 3. Thống kê

| Mục | Số |
|---|---|
| Phiên chính | 9 (một phiên là phiên khảo sát này, mới bắt đầu) |
| Dự án | 3 |
| Từ ngày | 2026-11-08 08:41 UTC |
| Đến ngày | 2026-12-03 11:16 UTC (lúc chụp) |
| File subagent | 9 (thuộc 2 phiên) |
| Dòng bản ghi | 28.868 |
| Lượt mô hình trả lời (đã khử trùng lặp) | 2.855 |
| Mã lượt yêu cầu `promptId` khác nhau | 760 |
| Lần gọi công cụ / lần lỗi | 4.915 / 49 |

Tổng token (đã khử trùng lặp, gồm cả subagent):

| Loại | Token |
|---|---|
| Đầu vào không qua bộ nhớ đệm | 7.256 |
| Đầu ra | 2.833.854 |
| Ghi vào bộ nhớ đệm | 17.530.065 |
| Đọc từ bộ nhớ đệm | 831.027.209 |

Lượt trả lời theo mô hình (đếm theo dòng, chưa khử trùng lặp): `claude-opus-5-5` 4.662, `claude-sonnet-5-5` 1.180, `claude-haiku-5-5` 26, `<synthetic>` 1.

## 4. Trường số liệu dùng được

### 4.1. Dòng `type: "assistant"` (nguồn chính)

| Trường | Kiểu | Ý nghĩa |
|---|---|---|
| `sessionId` | chuỗi | mã phiên |
| `timestamp` | chuỗi ISO, giờ UTC | thời điểm |
| `message.id`, `requestId` | chuỗi | dùng để khử trùng lặp |
| `message.model`, `requestedModel` | chuỗi | mô hình dùng / mô hình yêu cầu |
| `effort`, `perTurnEffort` | chuỗi | mức suy luận |
| `message.usage.input_tokens` | số | đầu vào không qua đệm |
| `message.usage.output_tokens` | số | đầu ra |
| `message.usage.output_tokens_details.thinking_tokens` | số | phần suy luận |
| `message.usage.cache_creation_input_tokens` | số | ghi đệm |
| `message.usage.cache_creation.ephemeral_5m_input_tokens` / `ephemeral_1h_input_tokens` | số | ghi đệm 5 phút / 1 giờ |
| `message.usage.cache_read_input_tokens` | số | đọc đệm |
| `message.usage.server_tool_use.web_search_requests` / `web_fetch_requests` | số | tìm và tải web |
| `message.usage.service_tier`, `speed` | chuỗi | hạng dịch vụ, tốc độ |
| `message.stop_reason` | chuỗi | `tool_use`, `end_turn`... |
| `isSidechain`, `agentId`, `attributionAgent`, `attributionSkill` | | thuộc subagent hoặc skill nào |
| `thinkingDurationMs`, `toolInputStreamMs` | số | thời gian (nằm trên một số loại dòng) |
| `isApiErrorMessage`, `apiError`, `error` | | lỗi gọi mô hình |

Ví dụ đã che (số là minh họa):

```json
{"type":"assistant","sessionId":"<chuỗi>","timestamp":"<ISO>","requestId":"<chuỗi>",
 "message":{"id":"<chuỗi>","model":"<mô hình>","content":"<đã che>",
  "usage":{"input_tokens":0,"output_tokens":0,"cache_creation_input_tokens":0,"cache_read_input_tokens":0}}}
```

### 4.2. Dòng khác

| Loại dòng | Trường hữu ích |
|---|---|
| `user` | `promptId` (gom các bước của một yêu cầu), `promptSource` (`typed`, `queued`, `system`, `sdk` khi chạy bằng `claude -p`), `isMeta`, `permissionMode`; kết quả công cụ có cờ `is_error` |
| `system` / `turn_duration` | `durationMs`, `messageCount` |
| `system` / `compact_boundary` | `compactMetadata.trigger`, `preTokens`, `postTokens`, `durationMs`, `cumulativeDroppedTokens` |
| `cost-state` | `totalCostUSD`, `totalDuration`, `totalAPIDuration`, `totalToolDuration`, `totalLinesAdded`, `totalLinesRemoved`; `modelUsage.<mô hình>.{inputTokens, outputTokens, thinkingTokens, cacheReadInputTokens, cacheCreationInputTokens, webSearchRequests, costUSD}` |
| `assistant` (khối `tool_use`) | tên công cụ: đếm số bước, số lần sửa file |
| `toolUseResult` (trong dòng `user`) | `durationMs`, `totalTokens`, `totalToolUseCount`, `numFiles`, `numLines`, `totalLines` |
| `subagents\*.meta.json` | `agentType`, `model`, `spawnDepth`, `finished`, `toolUseId` |
| `history.jsonl` | chỉ dùng `sessionId`, `timestamp`, `project`. Trường `display`, `pastedContents` là nội dung, bỏ qua |

Các loại dòng còn lại (`api-request`, `api-request-blob`, `attachment`, `file-history-*`, `ai-title`, `last-prompt`...) chủ yếu là nội dung hoặc trạng thái giao diện. Chưa thấy cần cho dự báo.

## 5. Bẫy khi đọc

1. **Một lượt trả lời bị ghi thành nhiều dòng**, mỗi dòng lặp lại cùng bộ số `usage`. Cộng thẳng sẽ ra gấp khoảng 2 đến 2,4 lần (đầu ra: 6,85 triệu thay vì 2,83 triệu). Phải khử trùng lặp theo `message.id` + `requestId`. Trên dữ liệu này các bản trùng có số giống hệt nhau.
2. **Chỉ tách dòng theo ký tự xuống dòng `\n`.** Bộ đọc dòng `readline` của Node còn tách ở ký tự U+2028/U+2029 nằm trong nội dung, làm hỏng 5 dòng ở đây.
3. **Subagent nằm ở file riêng.** Phải cộng thêm (khoảng 102 nghìn token đầu ra). Không thấy lượt nào bị ghi ở cả hai nơi. `toolUseResult.totalTokens` là số tổng hợp lại, đừng cộng lần nữa.
4. **`cost-state` không khớp với tổng từ dòng `assistant`.** Đầu ra theo `cost-state` thường cao hơn (có phiên hơn 50%), có phiên thấp hơn khoảng 5%. 8/9 phiên có dòng này. Giả thuyết (chưa kiểm chứng): `cost-state` gồm cả lượt gọi nền không ghi thành dòng `assistant`, và được chụp ở thời điểm khác.
5. `totalCostUSD` là chi phí quy đổi do Claude Code tính (cộng 8 phiên: 337,27 USD), **không phải** tiền founder trả cho gói Pro.
6. Định dạng này không được cam kết ổn định, có thể đổi giữa các phiên bản. Bộ đọc phải chịu được trường thiếu hoặc lạ.

## 6. Những gì KHÔNG có trong lịch sử

- **Không thấy phần trăm hạn mức 5 giờ hay hạn mức tuần**, cũng không thấy giờ đặt lại. Chỉ có một trường `usageLimitNote` xuất hiện đúng 1 lần (chuỗi 7 ký tự, không có dấu %, chưa mở nội dung). Việc tìm dựa trên tên trường, không quét trong nội dung.
- Theo hiểu biết của tôi, dữ liệu Claude Code truyền cho thanh trạng thái (status line) có phần trăm hạn mức (`rate_limits`). **Chưa kiểm chứng trên máy này.**
- Không có ranh giới "tác vụ" sẵn. `promptId` gần nghĩa nhất, nhưng một tác vụ có thể gồm nhiều yêu cầu.
- Không có nhãn tác vụ thành công hay thất bại, lệch đề hay không.

## 7. Dùng cho dự báo

| Dùng được ngay | Cần kiểm chứng thêm |
|---|---|
| Token theo từng lượt, theo mô hình | Quy đổi token sang % hạn mức Pro |
| Gom theo `promptId` và phiên | Cách định nghĩa một "tác vụ" |
| Số bước, số lần gọi công cụ, số lỗi | Dữ liệu còn ít: 9 phiên, 3 dự án, 1 người |
| Thời gian, số lần nén ngữ cảnh | Vì sao `cost-state` lệch |

## 8. Đối chiếu của Việc 2 (2026-12-03, trên bản sao lưu)

| Mô hình | Đầu vào | Đầu ra | Ghi đệm | Đọc đệm | token-forecast so với ccusage 18.0.11 |
|---|---|---|---|---|---|
| claude-opus-5-5 | 5.386 | 2.228.538 | 9.773.237 | 712.656.358 | giống hệt |
| claude-sonnet-5-5 | 1.844 | 596.267 | 7.696.919 | 118.321.574 | giống hệt |
| claude-haiku-5-5 | 26 | 9.049 | 59.909 | 49.277 | giống hệt |

- ccusage chạy bằng: `ccusage daily --offline --json`, biến `CLAUDE_CONFIG_DIR` trỏ vào bản sao lưu.
- ccusage 20.1.2 bị Windows (kiểm soát ứng dụng) chặn vì file `.exe` không có chữ ký số, nên dùng bản 18.0.11 viết bằng JavaScript. Bản này không có giá của mô hình mới (USD = 0), nên chỉ đối chiếu được token.
- Kiểm tra giá bằng `cost-state` (token và `costUSD` do Claude Code ghi): Sonnet 5.5 khớp đúng 51,3794699 USD khi tính ghi đệm theo giá 1 giờ. Opus 5.5 ghi 284,33 USD, nằm trong khoảng 255,79 (toàn 5 phút) đến 286,82 (toàn 1 giờ).
- **Giới hạn:** tổng của công cụ là 312,46 USD, thấp hơn khoảng 7% so với tổng `cost-state` ở mục 5 (337,27 USD, chỉ 8/9 phiên). `cost-state` ghi Haiku 5.5 khoảng 1,56 USD trong khi các dòng `assistant` chỉ ra 0,01 USD. Điều này ủng hộ giả thuyết có lượt gọi nền không ghi thành dòng.

## 9. Nguồn % hạn mức (Việc 3, 2026-12-03)

- Tài liệu chính thức https://code.claude.com/docs/en/statusline: lệnh thanh trạng thái nhận qua đầu vào chuẩn các trường `rate_limits.five_hour.used_percentage`, `rate_limits.five_hour.resets_at` (giây Unix) và cặp tương tự cho `seven_day`.
- Theo tài liệu: chỉ có với gói Pro/Max/Ultra (hoặc gateway), chỉ sau lượt trả lời đầu tiên của phiên, mỗi cửa sổ có thể vắng riêng.
- Không cần đọc thông tin đăng nhập.
- Lệnh `ghi-han-muc` chỉ lưu giờ và con số vào `~/.token-forecast/han-muc.jsonl`.
- **Chưa kiểm chứng trên máy này:** mới thử bằng dữ liệu giả.

## 10. Điều phải nhớ khi dùng dữ liệu (chuyển từ CLAUDE.md mục 6)

- Lịch sử không ghi % hạn mức 5 giờ. Cần tìm nguồn chính thức (ví dụ dữ liệu Claude Code đưa cho thanh trạng thái) mà không dùng thông tin đăng nhập. Nếu không có: quy đổi token sang % bằng các số /usage founder ghi trong build-log.csv. (Đã tìm được nguồn, xem mục 9.)
- Một lượt trả lời có thể bị ghi thành nhiều dòng: phải khử trùng trước khi cộng, nếu không sẽ đếm gấp đôi.
- Tổng chi phí Claude Code tự ghi có thể lệch với tổng từng lượt: luôn đối chiếu với ccusage.
- Token đọc từ bộ nhớ đệm chiếm phần lớn chi phí.

## 11. Trường dùng cho nhãn tự động (khảo sát 2026-12-06, 34 file trong thư mục lịch sử, chỉ xem tên trường)

| Cần gì | Có không | Ở đâu |
|---|---|---|
| Tên phiên tự đặt | Có | dòng `ai-title`, trường `aiTitle` |
| Dòng recap | Có | `system` / `away_summary`, trường `content` |
| Danh sách việc (todo) | Không thấy | không có công cụ TodoWrite/TaskCreate, không có trường todo |
| Bản tóm tắt khi compact | Có | dòng `user` có `isCompactSummary` (9 dòng) |
| Mã thoát của lệnh chạy | Không có trường riêng | cờ `is_error` ở `tool_result`; mã chỉ nằm trong chữ "Exit code N" (45/50 lỗi Bash). Trường `exitCode` chỉ có cho hook |

Công cụ dùng `is_error` để biết lỗi hay thành công. Lệnh trả mã khác 0 nhưng được coi là bình thường (có `returnCodeInterpretation`) tính là thành công.

Con trỏ lấy từ: `tool_use.input` (`file_path`, `offset`, `limit`, `command` chỉ lấy tên chương trình và lệnh con), `toolUseResult.structuredPatch` (khoảng dòng đã sửa), `toolUseResult.type = create`.

## 12. Trường cho bộ biến số (đợt 2)

Xem docs/bien-so.md. Lưu ý: `prompt_snapshot` có công cụ thường được ghi **sau** lượt trả lời đầu của phiên. Thanh trạng thái (theo tài liệu chính thức, đọc 2026-12-06) còn có `effort.level`, `context_window.*`, `session_name`; không có loại gói, số công cụ, ảnh hay ngưỡng tự compact.
