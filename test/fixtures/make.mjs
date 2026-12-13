// Tạo lại dữ liệu mẫu GIẢ: node test/fixtures/make.mjs
import fs from 'node:fs';
const base = new URL('./projects/', import.meta.url);
const u = (input, output, w5, w1, read) => ({ input_tokens: input, output_tokens: output,
  cache_creation_input_tokens: w5 + w1, cache_read_input_tokens: read,
  cache_creation: { ephemeral_5m_input_tokens: w5, ephemeral_1h_input_tokens: w1 } });
const t = (m) => `2026-01-01T10:${String(m).padStart(2, '0')}:00.000Z`;
const user = (m, promptId, extra) => ({ type: 'user', sessionId: 's1', timestamp: t(m), promptId,
  cwd: '/gia/du-an-mau', message: { content: 'NOI-DUNG-BI-MAT' }, ...extra });
const bot = (m, id, usage, extra = {}, model = 'claude-sonnet-5-5') => ({ type: 'assistant', sessionId: 's1',
  timestamp: t(m), requestId: 'r-' + id, message: { id, model, usage, content: [] }, ...extra });
const tool = (r, id) => ({ ...r, message: { ...r.message, content: [{ type: 'tool_use', id }] } });
const write = (name, rows) => {
  const url = new URL(name, base);
  fs.mkdirSync(new URL('./', url), { recursive: true });
  fs.writeFileSync(url, rows.map((r) => (typeof r === 'string' ? r : JSON.stringify(r))).join('\n') + '\n');
};

const first = bot(1, 'a', u(10, 100, 1000, 0, 10000));
write('du-an-mau/s1.jsonl', [
  user(0, 'p1', { promptSource: 'typed', origin: { kind: 'human' } }),
  first, tool(first, 'tool-1'), tool(first, 'tool-2'),               // một lượt ghi 3 dòng
  user(2, 'p1', { toolUseResult: { x: 1 }, message: { content: [{ type: 'tool_result' }] } }),
  bot(3, 'b', u(1, 200, 0, 2000, 20000)),
  user(4, 'p-sys', { promptSource: 'system', origin: { kind: 'task-notification' } }),
  bot(5, 'c', u(2, 300, 0, 0, 30000)),                              // vẫn thuộc lệnh 1
  '{dong hong NOI-DUNG-BI-MAT',
  user(10, 'p2', { promptSource: 'queued', message: { content: 'co ky tu   trong noi dung' } }),
  bot(12, 'd', u(3, 400, 0, 0, 40000)),
  user(13, 'p3', { promptSource: 'typed' }),                        // bị hủy, không có trả lời
  user(14, 'p4', { isMeta: true }),
  bot(15, 'e', { input_tokens: 0, output_tokens: 0 }, {}, '<synthetic>'),
]);
write('du-an-mau/s1/subagents/agent-x.jsonl', [
  user(2, 'p1', { isSidechain: true }),
  bot(2, 'sub', u(5, 50, 500, 0, 5000), { isSidechain: true }),
]);
// Phiên nối tiếp chép lại lịch sử cũ: không được đếm lần hai.
write('du-an-mau/s2.jsonl', [
  user(0, 'p1', { promptSource: 'typed' }),
  first,
]);
write('du-an-la/s3.jsonl', [
  bot(20, 'f', u(7, 70, 0, 0, 0), { sessionId: 's3' }, 'mo-hinh-chua-co-gia'),
]);
