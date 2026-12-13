import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readHistory } from '../src/history.ts';
import type { Sample } from '../src/limits.ts';
import { commandQuotas, intervals, learnConversion, nonNegativeFit, toPercent, emptyMix } from '../src/percent.ts';
import { costUSD } from '../src/pricing.ts';
import { digests, typeOf } from '../src/records.ts';
import { combine, learnable, loadDataset, refreshSession } from '../src/store.ts';
import type { TimelineTurn } from '../src/types.ts';

const dir = fileURLToPath(new URL('./fixtures/phan-a', import.meta.url));
const transcript = path.join(dir, 'du-an', 'pa.jsonl');

test('mỗi bước và mỗi lệnh giữ riêng 4 loại token; agent con là bản ghi riêng, tính giá theo mô hình của nó', async () => {
  const report = await readHistory(dir);
  const [c1, c2, c3] = report.projects[0]!.commands;
  assert.equal(report.projects[0]!.commands.length, 3, '/clear và /usage không tính là lệnh');
  assert.deepEqual(c1!.steps[0]!.usage, { input: 10, output: 100, write5m: 0, write1h: 5000, read: 20000, webSearches: 0 });
  assert.equal(c1!.agents.length, 1);
  const agent = c1!.agents[0]!;
  assert.equal(agent.agentType, 'Explore');
  assert.deepEqual(agent.models, ['claude-haiku-5-5']);
  assert.equal(agent.totals.usd, costUSD('claude-haiku-5-5', agent.steps[0]!.usage, false));
  const main = c1!.steps.reduce((a, s) => a + s.usd!, 0);
  assert.ok(Math.abs(c1!.totals.usd - main - agent.totals.usd) < 1e-12, 'tổng lệnh = agent chính + agent con');
  assert.equal(c1!.totals.read, 20000 + 25000 + 26000 + 8000);
  assert.equal(c2!.interrupted, true);
  assert.equal(c3!.interrupted, false);
});

test('nhãn đọc từ log, agent con có nhãn riêng; mẫu trống không được nhận', async () => {
  const [d] = digests(await readHistory(dir));
  const [c1, c2, c3] = d!.records;
  assert.deepEqual(c1!.labels.map((l) => l.kind), ['tam', 'phinh', 'chot']);
  assert.equal(typeOf(c1!), 'fix', 'ý định lấy từ dòng tam; mã cũ bugfix quy đổi khi đọc');
  assert.equal(c1!.labels[2]!.next, 'change');
  assert.equal(c1!.agents[0]!.labels[0]!.type, 'explore');
  assert.equal(c1!.agents[0]!.parent, c1!.id);
  assert.deepEqual([c2!.intent, c3!.intent, typeOf(c2!)], ['chua-ro-y-dinh', 'chua-ro-y-dinh', undefined], 'không có dòng tam thì không đoán');
});

test('sự kiện mất bộ nhớ đệm, compact, và đối chiếu với số Claude Code tự ghi', async () => {
  const report = await readHistory(dir);
  assert.equal(report.cacheMisses.length, 1);
  assert.deepEqual(
    { gap: report.cacheMisses[0]!.gapSeconds, model: report.cacheMisses[0]!.modelChanged, written: report.cacheMisses[0]!.written },
    { gap: 180, model: true, written: 27000 });
  assert.equal(report.compactions[0]!.preTokens, 27000);
  const r = report.reconciles[0]!;
  assert.equal(r.claudeUSD, 0.4);
  assert.equal(r.missing, true);
  assert.ok(Math.abs(r.logUSD - report.totals.usd) < 1e-12);
  assert.equal(digests(report)[0]!.records[0]!.missingData, true);
});

test('bản tóm tắt lưu vào kho chỉ có số và mã, không có nội dung', async () => {
  const store = await mkdtemp(path.join(tmpdir(), 'tf-a-'));
  try {
    await refreshSession(transcript, store);
    const [file] = await readdir(path.join(store, 'phien'));
    const saved = await readFile(path.join(store, 'phien', file!), 'utf8');
    assert.ok(!saved.includes('NOI-DUNG-BI-MAT'));
    const data = await loadDataset(store);
    assert.equal(data.records.length, 3);
    assert.equal(data.conversion.method, 'none');
  } finally { await rm(store, { recursive: true, force: true }); }
});

const usage = (read: number) => ({ input: 0, output: 0, write5m: 0, write1h: 0, read, webSearches: 0 });
const turn = (time: string, commandId: string, read: number): TimelineTurn =>
  ({ time, commandId, key: time + commandId, sessionId: 's', model: 'claude-sonnet-5-5', usage: usage(read), usd: read / 1e7 });
const reset = Date.parse('2026-02-01T15:00:00Z') / 1000;
const sample = (time: string, used: number): Sample => ({ time, fiveHour: { used, resetsAt: reset } });
const at = (m: number) => `2026-02-01T10:${String(m).padStart(2, '0')}:00.000Z`;

test('% tăng của một nhóm lệnh chia theo tỷ lệ token; % tăng khi không hoạt động là dùng ở ngoài, lệnh bị chen vào đánh dấu lẫn', () => {
  const samples = [sample(at(0), 10), sample(at(10), 13), sample(at(20), 15), sample(at(30), 16)];
  const turns = [turn(at(5), 'a', 1_000_000), turn(at(8), 'b', 2_000_000), turn(at(25), 'c', 500_000)];
  const spans = [
    { id: 'a', start: at(4), end: at(5), interrupted: false },
    { id: 'b', start: at(6), end: at(8), interrupted: false },
    { id: 'c', start: at(11), end: at(25), interrupted: false },
  ];
  const q = commandQuotas(samples, turns, spans);
  assert.equal(q.get('a')!.percent, 1);
  assert.equal(q.get('b')!.percent, 2);
  assert.deepEqual([q.get('a')!.before, q.get('a')!.after], [10, 13]);
  const list = intervals(samples, turns);
  assert.deepEqual(list.map((i) => i.external), [true, false, true, false]);
  assert.equal(q.get('a')!.mixed, false);
  assert.equal(q.get('c')!.mixed, true);
  const data = combine([{ session: 's', project: 'p', records: [], turns, compactions: [], cacheMisses: [] }], samples);
  assert.equal(data.conversion.method, 'none');
});

test('học trọng số cho từng loại token; ít điểm thì chỉ ước lượng thô hoặc nói chưa đủ', () => {
  const truth = [0.5, 4, 2, 15];
  const rows = Array.from({ length: 40 }, (_, i) => [1 + (i % 7), (i % 5) / 3, (i % 3) / 10, (i % 11) / 20]);
  const found = nonNegativeFit(rows, rows.map((r) => r.reduce((a, v, j) => a + v * truth[j]!, 0)));
  found.forEach((w, j) => assert.ok(Math.abs(w - truth[j]!) < 0.05, `trọng số ${j}: ${w}`));
  const interval = (n: number) => Array.from({ length: n }, (_, i) => ({
    resetsAt: reset, from: i, to: i + 1, rise: 2, usd: 0.5, external: false, clean: true,
    mix: { read: (1 + (i % 7)) * 1e6, write: ((i % 5) / 3) * 1e6, input: ((i % 3) / 10) * 1e6, output: ((i % 11) / 20) * 1e6 },
  }));
  assert.deepEqual(learnConversion(interval(4)), { method: 'none', points: 4 });
  const rough = learnConversion(interval(6));
  assert.equal(rough.method, 'rough');
  assert.equal(toPercent(rough, 1, emptyMix()), 4);
  assert.equal(learnConversion(interval(30)).method, 'weights');
});

test('lệnh bị ngắt hoặc lẫn không dùng để học', async () => {
  const [d] = digests(await readHistory(dir));
  assert.deepEqual(d!.records.map(learnable), [true, false, true]);
});
