import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { quotaReport } from '../src/backtest-format.ts';
import { buildItems, formulaUSD, quantile, runBacktest, score, type Item } from '../src/backtest.ts';
import { readHistory } from '../src/history.ts';
import { priceOf } from '../src/pricing.ts';
import { convert, exhaustedWindows } from '../src/quota.ts';
import { readSignals } from '../src/signals.ts';

const dir = fileURLToPath(new URL('./fixtures/backtest', import.meta.url));
const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));

async function load() {
  const report = await readHistory(dir);
  return { report, ...buildItems(report) };
}

test('tín hiệu: chỉ ra con số; câu văn nói về lỗi không bị coi là log', () => {
  const text = 'sửa lỗi giúp tôi trong a.ts và A.TS, b.json';
  assert.deepEqual(readSignals(text), { lang: 'vi', chars: text.length, files: 2, hasLog: false });
  assert.equal(readSignals('npm ERR! code 1').hasLog, true);
  assert.equal(readSignals([{ type: 'text', text: 'Traceback (most recent call last)' }]).hasLog, true);
  assert.deepEqual(readSignals('<system-reminder>x.ts</system-reminder>ok'), { lang: 'en', chars: 2, files: 0, hasLog: false });
  assert.deepEqual(readSignals(undefined), { chars: 0, files: 0, hasLog: false });
});

test('đo một lệnh: C0, N, Δ, o, tổng token', async () => {
  const { items, report } = await load();
  assert.equal(items.length, 90);
  assert.equal(report.compactions.length, 3);
  const first = items[0]!;
  assert.equal(first.c0, 20000);
  assert.equal(first.n, 3);
  assert.equal(first.delta, 1000);
  assert.equal(first.o, 200);
  assert.equal(first.tokens, 20000 + 21000 + 22000 + 600);
  assert.equal(first.signals.files, 3); // app.ts (không kể hoa thường), doc.md, a.js
  assert.equal(first.signals.hasLog, true);
});

/** Phá hết số đo của mọi lệnh mà lúc lệnh k bắt đầu chưa thể biết, kể cả của chính lệnh k. */
function scramble(items: Item[], k: Item): Item[] {
  return items.map((i) => {
    if (i !== k && i.start < k.start && i.end <= k.start) return i;
    const broken: Item = {
      ...i, c0: i.c0 * 9 + 1, n: i.n * 7, delta: 99999, o: i.o * 50, usd: i.usd * 1000, tokens: 1,
      endContext: 5e6, model: 'claude-fable-5', lastStep: '2030-01-01T00:00:00.000Z',
      end: i === k ? '2030-01-01T00:00:00.000Z' : i.end,
    };
    return i.start > k.start ? { ...broken, signals: { chars: 9e5, files: 99, hasLog: true } } : broken;
  });
}

test('KHÔNG NHÌN TRƯỚC TƯƠNG LAI: đổi số đo của lệnh k và các lệnh sau không đổi dự báo của lệnh k', async () => {
  const { items, report } = await load();
  // Thêm một lệnh bắt đầu trước nhưng kết thúc rất muộn: các lệnh sau nó cũng không được dùng.
  const long: Item = { ...items[40]!, session: 'khac', start: items[40]!.start.replace('.000Z', '.500Z'), end: '2029-01-01T00:00:00.000Z' };
  const all = [...items, long];
  const later = { sessionId: 's2', time: '2028-01-01T00:00:00.000Z', postTokens: 7e6 };
  const base = runBacktest(all, report.compactions);
  let checked = 0;
  for (const k of [items[55]!, items[60]!, items[71]!, items[80]!, items[89]!]) {
    const want = base.find((r) => r.item === k)!;
    assert.ok(want.a && want.b);
    for (const changed of [scramble(all, k), all.filter((i) => i.start <= k.start)]) {
      const got = runBacktest(changed, [...report.compactions, later])
        .find((r) => r.item.start === k.start && r.item.session === k.session)!;
      assert.deepEqual({ a: got.a, b: got.b, center: got.center }, { a: want.a, b: want.b, center: want.center });
      checked++;
    }
  }
  assert.equal(checked, 10);
});

test('kiểm tra ngược: đổi các lệnh TRƯỚC đó thì dự báo phải đổi', async () => {
  const { items, report } = await load();
  const changed = items.map((i, n) => (n < 30 ? { ...i, usd: i.usd * 10, n: i.n * 3 } : i));
  const a = runBacktest(items, report.compactions)[60]!, b = runBacktest(changed, report.compactions)[60]!;
  assert.notDeepEqual(a.a, b.a);
  assert.notDeepEqual(a.b, b.b);
});

test('Cách A cần 10 lệnh trước, Cách B cần 30 lệnh và 20 tỷ số', async () => {
  const { items, report } = await load();
  const rows = runBacktest(items, report.compactions);
  assert.equal(rows.findIndex((r) => r.a), 10);
  assert.equal(rows.findIndex((r) => r.center), 30);
  assert.equal(rows.findIndex((r) => r.b), 50);
});

test('công thức, phân vị và chấm điểm tính đúng', () => {
  const price = priceOf('claude-sonnet-5-5')!;
  // đọc: 1000×3 + 100×3 = 3300; ra: 3×10; ghi: 3×100; phiên mới: C0 tính giá ghi.
  const warm = (0.1 * 3300 + 10 * 30 + 4 * 300) / 1e6;
  assert.ok(Math.abs(formulaUSD(price, { c0: 1000, n: 3, delta: 100, o: 10, cold: false }) - warm) < 1e-12);
  assert.ok(Math.abs(formulaUSD(price, { c0: 1000, n: 3, delta: 100, o: 10, cold: true }) - warm - 3900 / 1e6) < 1e-12);
  assert.equal(quantile([1, 2, 3, 4, 5], 0.1), 1.4);
  const row = (usd: number) => ({ item: { usd } as Item, a: { lo: 1, hi: 4 }, b: null, center: null });
  assert.deepEqual(score([row(0.5), row(2), row(4), row(9)], 'a'),
    { n: 4, hit: 0.5, below: 0.25, above: 0.25, widthMean: 4, widthMedian: 4 });
});

test('quy đổi % hạn mức: học từ cửa sổ khác; ít hơn 5 điểm thì nói chưa đủ', () => {
  const reset = Date.UTC(2026, 0, 1, 15) / 1000;
  const at = (hour: number, minute = 0) => new Date(Date.UTC(2026, 0, 1, hour, minute)).toISOString();
  const sample = (hour: number, used: number, resetsAt: number) => ({ time: at(hour), fiveHour: { used, resetsAt } });
  const timeline = [10, 11, 16, 17].map((h) => ({ time: at(h, 30), usd: 1 }));
  const samples = [sample(11, 2, reset), sample(12, 4, reset), sample(17, 2, reset + 18000), sample(18, 4, reset + 18000), sample(19, 4, reset + 18000)];
  const c = convert(samples, timeline);
  assert.equal(c.windows, 2);
  assert.deepEqual(c.points.map((p) => p.predicted), [2, 4, 2, 4, 4]);
  assert.match(quotaReport(c), /lớn nhất 0,0 điểm %/);
  assert.match(quotaReport(convert(samples.slice(0, 4), timeline)), /mới có 4 điểm/);
  assert.equal(exhaustedWindows(samples), 0);
  assert.equal(exhaustedWindows([sample(11, 100, reset), sample(12, 100, reset)]), 1);
});

test('lệnh du-bao-thu và quy-doi chỉ in con số, không in nội dung lời giao việc', () => {
  const store = mkdtempSync(path.join(tmpdir(), 'tf-'));
  const run = (cmd: string) => execFileSync(process.execPath, [cli, cmd, '--dir', dir, '--kho', store], { encoding: 'utf8' });
  const out = run('du-bao-thu') + run('quy-doi');
  assert.match(out, /Chưa đủ dữ liệu: 0 điểm/);
  assert.match(out, /mới có 0 điểm/);
  for (const secret of ['NOI-DUNG-BI-MAT', 'app.ts', 'doc.md', 'TypeError', 'du-an-thu']) assert.ok(!out.includes(secret), secret);
});
