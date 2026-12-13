import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { measureReal, projectDirName, realText } from '../src/overhead-real.ts';
import { runControl } from '../src/control.ts';

const t = (s: number) => new Date(Date.UTC(2026, 11, 6, 10, 0, s)).toISOString();
const step = (id: string, s: number, text: string) => ({
  type: 'assistant', timestamp: t(s), message: { id, model: 'claude-sonnet-5-5', content: [{ type: 'text', text }],
    usage: { input_tokens: 1, output_tokens: 100, cache_read_input_tokens: 10_000, cache_creation: { ephemeral_1h_input_tokens: 500, ephemeral_5m_input_tokens: 0 } } },
});

test('đo chi phí thật: đếm lệnh, dòng nhắc, dòng nhãn, lần chặn; chỉ trả con số', async () => {
  const dir = await mkdtemp(`${tmpdir()}/tf-over-`);
  try {
    const rows = [
      { type: 'user', timestamp: t(0), promptSource: 'typed', message: { content: 'lam viec' } },
      { type: 'attachment', timestamp: t(1), attachment: { type: 'hook_additional_context', content: ['[tf] nhac nhan'] } },
      step('a', 2, '[tf] tam: type=fix topic=new\nxong'),
      { type: 'system', subtype: 'stop_hook_summary', timestamp: t(3), preventedContinuation: true },
      step('b', 4, 'bo sung'),
      step('a', 2, '[tf] tam: type=fix topic=new\nxong'), // dòng ghi trùng: chỉ đếm một lần
    ];
    await writeFile(`${dir}/s.jsonl`, rows.map((r) => JSON.stringify(r)).join('\n'));
    const o = await measureReal(dir, t(-10), 'quy tac');
    assert.equal(o.commands, 1);
    assert.equal(o.steps, 2);
    assert.equal(o.reminders, 1);
    assert.equal(o.labelLines, 1);
    assert.equal(o.retries, 1);
    assert.ok(o.share > 0 && o.share < 1);
    assert.ok(o.parts.retry > 0);
    assert.doesNotMatch(realText(o, 'vi'), /lam viec|nhac nhan|quy tac/);
    // Không có dữ liệu: nói rõ, không chia cho 0.
    assert.match(realText(await measureReal(`${dir}/khong-co`, t(0), ''), 'vi'), /Chưa có lệnh/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('tên thư mục lịch sử của dự án; /tf overhead có trong lệnh điều khiển', async () => {
  assert.equal(projectDirName('C:/Users/ten/du-an'), 'C--Users-ten-du-an');
  const fakeConfig = await mkdtemp(`${tmpdir()}/tf-cfg-`);
  const store = await mkdtemp(`${tmpdir()}/tf-st-`);
  const prev = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = fakeConfig;
  try {
    const r = await runControl(['overhead', '1'], store, new Date());
    assert.equal(r.ok, true);
    const bad = await runControl(['overhead', '2026-99-99'], store, new Date());
    assert.equal(bad.ok, false);
  } finally {
    if (prev === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = prev;
    await rm(fakeConfig, { recursive: true, force: true });
    await rm(store, { recursive: true, force: true });
  }
});
