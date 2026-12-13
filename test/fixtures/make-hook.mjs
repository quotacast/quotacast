// Tạo lại dữ liệu mẫu GIẢ cho hook và hiển thị: node test/fixtures/make-hook.mjs
import fs from 'node:fs';
const base = new URL('./hook/du-an/', import.meta.url);
const t = (m, s = 0) => new Date(Date.parse('2026-04-01T08:00:00Z') + m * 60000 + s * 1000).toISOString();
const usage = (read, w1 = 1000, output = 500) => ({ input_tokens: 5, output_tokens: output, cache_creation_input_tokens: w1,
  cache_read_input_tokens: read, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: w1 } });
// Mỗi lệnh: [số bước, câu cuối của agent, có dùng công cụ không]
const session = (id, commands) => {
  let context = 40000, minute = 0;
  return commands.flatMap(([steps, last, tools = true], i) => {
    const rows = [{ type: 'user', sessionId: id, timestamp: t(minute), promptId: `${id}-${i}`, cwd: '/gia/du-an', promptSource: 'typed', message: { content: 'NOI-DUNG-BI-MAT' } }];
    for (let k = 0; k < steps; k++) {
      const content = [];
      if (tools && k < Math.max(1, steps - 1)) content.push({ type: 'tool_use', id: `${id}-${i}-${k}` });
      if (k === steps - 1 && last) content.push({ type: 'text', text: last });
      rows.push({ type: 'assistant', sessionId: id, timestamp: t(minute, 10 + k), requestId: `r${id}${i}${k}`,
        message: { id: `m${id}${i}${k}`, model: 'claude-sonnet-5-5', usage: usage(context), content } });
      context += 1000;
    }
    minute += 3;
    return rows;
  });
};
const write = (name, rows) => {
  fs.mkdirSync(base, { recursive: true });
  fs.writeFileSync(new URL(name, base), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
};
// Lịch sử đủ dài để có khoảng dự báo.
write('cu.jsonl', session('cu', Array.from({ length: 40 }, (_, i) => [1 + (i % 5), '[tf] chot: type=small-edit topic=giao-dien'])));
write('thieu.jsonl', session('thieu', [[3, 'xong, khong co nhan']]));
write('khong-cong-cu.jsonl', session('khong', [[1, 'chi tra loi', false]]));
write('bao-gia.jsonl', session('gia', [[3, '[tf] chot: type=explore topic=new bao_gia_tiep=small-edit']]));
