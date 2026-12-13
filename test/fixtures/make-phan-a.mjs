// Tạo lại dữ liệu mẫu GIẢ cho phần đo (A): node test/fixtures/make-phan-a.mjs
import fs from 'node:fs';
const base = new URL('./phan-a/', import.meta.url);
const u = (input, output, w5, w1, read) => ({ input_tokens: input, output_tokens: output,
  cache_creation_input_tokens: w5 + w1, cache_read_input_tokens: read,
  cache_creation: { ephemeral_5m_input_tokens: w5, ephemeral_1h_input_tokens: w1 } });
const t = (h, m) => `2026-02-01T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00.000Z`;
const user = (at, promptId, extra = {}, content = 'NOI-DUNG-BI-MAT') => ({ type: 'user', sessionId: 'pa', timestamp: at, promptId,
  cwd: '/gia/phan-a', promptSource: 'typed', message: { content }, ...extra });
const bot = (at, id, usage, { model = 'claude-sonnet-5-5', content = [], ...extra } = {}) => ({ type: 'assistant', sessionId: 'pa',
  timestamp: at, requestId: 'r-' + id, message: { id, model, usage, content }, ...extra });
const text = (s) => ({ type: 'text', text: s });
const tool = (id) => ({ type: 'tool_use', id });
const write = (name, rows) => {
  const url = new URL(name, base);
  fs.mkdirSync(new URL('./', url), { recursive: true });
  fs.writeFileSync(url, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
};

write('du-an/pa.jsonl', [
  // Lệnh 1: có công cụ, có agent con, có nhãn.
  user(t(10, 0), 'c1'),
  bot(t(10, 1), 'a1', u(10, 100, 0, 5000, 20000), { content: [text('[tf] tam: type=bugfix topic=new\nNOI-DUNG-BI-MAT'), tool('t1')] }),
  bot(t(10, 3), 'a2', u(2, 200, 0, 1000, 25000), { content: [text('[tf] phinh: ly_do=loi-an')] }),
  bot(t(10, 4), 'a3', u(2, 300, 0, 500, 26000), { content: [text('xong\n[tf] chot: type=feature topic=doc-log ly_do=loi-an bao_gia_tiep=small-edit\nmau trong: [tf] chot: type=<loai>')] }),
  // Lệnh có sẵn trên máy: không phải lệnh giao việc.
  user(t(10, 5), 'x1', { promptSource: undefined }, '<command-name>/clear</command-name>\n<command-message>clear</command-message>'),
  user(t(10, 5), 'x2', {}, '<command-name>/usage</command-name>'),
  // Lệnh 2: mất bộ nhớ đệm sau khi nghỉ 3 phút và đổi mô hình, rồi bị ngắt.
  user(t(10, 7), 'c2'),
  bot(t(10, 7), 'b1', u(5, 50, 0, 27000, 0), { model: 'claude-opus-5-5' }),
  user(t(10, 8), 'c2', { promptSource: undefined }, [{ type: 'text', text: '[Request interrupted by user]' }]),
  // Nén ngữ cảnh rồi lệnh 3 không dùng công cụ.
  { type: 'system', subtype: 'compact_boundary', sessionId: 'pa', timestamp: t(11, 0), compactMetadata: { trigger: 'auto', preTokens: 27000, postTokens: 3000 } },
  user(t(11, 1), 'c3'),
  bot(t(11, 2), 'd1', u(4, 40, 0, 9000, 0), { content: [text('chi tra loi')] }),
  { type: 'cost-state', sessionId: 'pa', startTime: Date.parse(t(9, 0)), totalCostUSD: 0.4 },
]);
write('du-an/pa/subagents/agent-h.jsonl', [
  user(t(10, 1), 'c1', { isSidechain: true }),
  bot(t(10, 2), 's1', u(100, 500, 2000, 0, 8000), { model: 'claude-haiku-5-5', isSidechain: true, content: [text('[tf] chot: type=explore topic=new'), tool('t2')] }),
]);
fs.writeFileSync(new URL('du-an/pa/subagents/agent-h.meta.json', base), JSON.stringify({ agentType: 'Explore', toolUseId: 't1' }));
