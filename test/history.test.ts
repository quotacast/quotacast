import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readHistory } from '../src/history.ts';
import { costUSD } from '../src/pricing.ts';

const dir = fileURLToPath(new URL('./fixtures/projects', import.meta.url));
const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const run = (...args: string[]) => execFileSync(process.execPath, [cli, ...args, '--dir', dir], { encoding: 'utf8' });

test('khử trùng lặp: lượt ghi nhiều dòng và lịch sử chép lại chỉ đếm một lần', async () => {
  const r = await readHistory(dir);
  // a, b, c, d, sub, f
  assert.equal(r.totals.turns, 6);
  assert.equal(r.duplicateLines, 3);
  assert.equal(r.totals.input, 10 + 1 + 2 + 3 + 5 + 7);
  assert.equal(r.totals.output, 100 + 200 + 300 + 400 + 50 + 70);
  assert.equal(r.totals.write5m, 1500);
  assert.equal(r.totals.write1h, 2000);
  assert.equal(r.totals.read, 105000);
});

test('gom theo lệnh: subagent và thông báo hệ thống thuộc lệnh đang chạy', async () => {
  const p = (await readHistory(dir)).projects.find((x) => x.name === 'du-an-mau')!;
  assert.equal(p.commands.length, 2);
  const [one, two] = p.commands;
  assert.equal(one!.totals.turns, 4);
  assert.equal(one!.totals.subagentTurns, 1);
  assert.equal(one!.totals.toolCalls, 2);
  assert.equal(one!.totals.output, 650);
  assert.equal(two!.totals.output, 400);
  assert.equal(p.outside.turns, 0);
});

test('tổng các lệnh cộng phần ngoài lệnh bằng tổng dự án và tổng chung', async () => {
  const r = await readHistory(dir);
  let all = 0;
  for (const p of r.projects) {
    const sum = p.commands.reduce((a, c) => a + c.totals.read + c.totals.output, p.outside.read + p.outside.output);
    assert.equal(sum, p.totals.read + p.totals.output);
    all += sum;
  }
  assert.equal(all, r.totals.read + r.totals.output);
});

test('dòng hỏng bị đếm, ký tự U+2028 không làm hỏng dòng', async () => {
  assert.equal((await readHistory(dir)).badLines, 1);
});

test('quy đổi USD; mô hình chưa biết giá thì không đoán', async () => {
  const usage = { input: 1e6, output: 1e6, write5m: 1e6, write1h: 1e6, read: 1e6, webSearches: 1 };
  assert.ok(Math.abs(costUSD('claude-sonnet-5-5', usage, false)! - (2 + 10 + 2.5 + 4 + 0.1 + 0.01)) < 1e-9);
  assert.equal(costUSD('mo-hinh-chua-co-gia', usage, false), null);
  assert.equal(costUSD('constructor', usage, false), null);
  const unknown = (await readHistory(dir)).projects.find((x) => x.name === 'du-an-la' || x.key === 'du-an-la')!;
  assert.equal(unknown.totals.unpricedTurns, 1);
  assert.equal(unknown.outside.turns, 1);
});

test('các bảng không in nội dung câu lệnh', () => {
  for (const out of [run(), run('lenh', 'du-an-mau'), run('mo-hinh')]) {
    assert.ok(!out.includes('NOI-DUNG-BI-MAT'));
    assert.match(out, /USD/);
  }
});

test('chế độ không tương tác (promptSource=sdk) vẫn được đếm là lệnh', async () => {
  const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const root = await mkdtemp(`${tmpdir()}/tf-sdk-`);
  try {
    await mkdir(`${root}/du-an-sdk`);
    const t = (s: number) => new Date(Date.UTC(2026, 11, 6, 10, 0, s)).toISOString();
    const rows = [
      { type: 'user', sessionId: 's1', timestamp: t(0), promptId: 'p1', promptSource: 'sdk', cwd: '/x', message: { content: 'x' } },
      { type: 'assistant', sessionId: 's1', timestamp: t(1), promptId: 'p1', requestId: 'r1', cwd: '/x',
        message: { id: 'm1', model: 'claude-sonnet-5-5', usage: { input_tokens: 1, output_tokens: 5, cache_read_input_tokens: 1000, cache_creation_input_tokens: 100 }, content: [{ type: 'text', text: 'y' }] } },
    ];
    await writeFile(`${root}/du-an-sdk/s1.jsonl`, rows.map((r) => JSON.stringify(r)).join('\n'));
    const r = await readHistory(root);
    assert.equal(r.projects.flatMap((p) => p.commands).length, 1);
  } finally { await rm(root, { recursive: true, force: true }); }
});
