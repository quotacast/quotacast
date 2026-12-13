// Tạo dữ liệu mẫu GIẢ cho chạy thử dự báo: node test/fixtures/make-backtest.mjs
import fs from 'node:fs';
const base = new URL('./backtest/du-an-thu/', import.meta.url);
fs.mkdirSync(base, { recursive: true });
let seed = 7;
const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
const iso = (sec) => new Date(Date.UTC(2026, 0, 1) + sec * 1000).toISOString();

for (let s = 0; s < 3; s++) {
  const rows = [];
  let clock = s * 100000, context = 20000;
  for (let k = 0; k < 30; k++) {
    clock += 600;
    // Lệnh đầu của phiên đầu có số cố định để kiểm tra số đo.
    const fixed = s === 0 && k === 0;
    const steps = fixed ? 3 : 1 + rnd(12);
    const text = fixed
      ? 'NOI-DUNG-BI-MAT xem app.ts va App.ts, doc.md\nTypeError: x\n    at f (a.js:1:2)'
      : `NOI-DUNG-BI-MAT ${'x'.repeat(steps * 20 + rnd(80))}`;
    const id = `s${s}-k${k}`;
    rows.push({ type: 'user', sessionId: `s${s}`, timestamp: iso(clock), promptId: id, promptSource: 'typed',
      cwd: '/gia/du-an-thu', message: { content: text } });
    for (let i = 0; i < steps; i++) {
      clock += 30;
      const added = fixed ? 1000 : 500 + rnd(1500);
      if (fixed) context = 20000 + i * 1000;
      else context += added;
      const output = fixed ? 100 * (i + 1) : 100 + rnd(600);
      rows.push({ type: 'assistant', sessionId: `s${s}`, timestamp: iso(clock), requestId: `r-${id}-${i}`,
        message: { id: `${id}-${i}`, model: 'claude-sonnet-5-5', content: [], usage: { input_tokens: 0, output_tokens: output,
          cache_creation_input_tokens: added, cache_read_input_tokens: context - added,
          cache_creation: { ephemeral_1h_input_tokens: added } } } });
    }
    if (k === 20) {
      clock += 60;
      rows.push({ type: 'system', subtype: 'compact_boundary', sessionId: `s${s}`, timestamp: iso(clock),
        compactMetadata: { postTokens: 3000 } });
      context = 23000;
    }
  }
  fs.writeFileSync(new URL(`s${s}.jsonl`, base), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
}
