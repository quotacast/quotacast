import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { compare, runNew } from '../src/backtest-new.ts';
import { compactOutlook, forecast, groupOf, minimumOf, running, startOf, workOf } from '../src/forecast.ts';
import { testVariables } from '../src/experiment.ts';
import { outlookFor } from '../src/hooks.ts';
import type { Dataset } from '../src/store.ts';
import { bucketsOf, queryNow } from '../src/variables.ts';
import { readHistory } from '../src/history.ts';
import type { WorkType } from '../src/labels.ts';
import { priceOf } from '../src/pricing.ts';
import type { CommandRecord } from '../src/records.ts';
import type { Step } from '../src/types.ts';

const MODEL = 'claude-sonnet-5-5';
const price = priceOf(MODEL)!;
const at = (i: number, s = 0) => new Date(Date.parse('2026-03-01T00:00:00Z') + i * 60_000 + s * 1000).toISOString();
const step = (time: string, context: number, output: number): Step => ({
  time, model: MODEL, context, output, usd: (context * price.read + output * price.output) / 1e6,
  usage: { input: 0, output, write5m: 0, write1h: 0, read: context, webSearches: 0 },
});
function cmd(i: number, n: number, type?: WorkType, delta = 1000): CommandRecord {
  const c0 = 50_000, steps = Array.from({ length: n }, (_, k) => step(at(i, k), c0 + delta * k, 500));
  return {
    id: `c${i}`, project: 'p', session: 's', start: at(i), end: at(i, 50), model: MODEL, c0, firstRead: 20_000, cold: false,
    n, delta: n > 1 ? delta : null, o: 500, endContext: c0 + delta * n, lastStep: at(i, n), ttlMs: 3_600_000,
    usage: steps[0]!.usage, usd: steps.reduce((a, s) => a + s.usd!, 0), toolCalls: n - 1, steps, agents: [], interrupted: false,
    unpriced: false, missingData: false,
    labels: type ? [{ kind: 'tam', time: at(i, 0), type }] : [],
  };
}
const history = (n: number, type?: WorkType) => Array.from({ length: n }, (_, i) => cmd(i, 1 + (i % 5), type));

test('mức tối thiểu là đúng một lần gửi C0; đệm nguội thì phần không dùng chung phải ghi lại', () => {
  const warm = startOf(history(5), 's', [], at(5))!;
  assert.equal(warm.cold, false);
  assert.equal(minimumOf(warm)!.usd, (warm.c0 * price.read) / 1e6);
  const cold = startOf(history(5), 's', [], at(500))!;
  assert.equal(cold.cold, true);
  assert.equal(minimumOf(cold)!.usd, (20_000 * price.read + (cold.c0 - 20_000) * price.write1h) / 1e6);
});

test('khoảng nhân với C0 hiện tại: ngữ cảnh gấp đôi thì dự báo tăng theo', () => {
  const past = history(40);
  const start = startOf(past, 's', [], at(40))!;
  const a = forecast(past, start)!;
  const b = forecast(past, { ...start, c0: start.c0 * 2 })!;
  assert.equal(a.status, 'ok');
  assert.ok(a.lo!.usd >= a.min.usd && a.hi!.usd > a.lo!.usd);
  assert.ok(b.hi!.usd > a.hi!.usd * 1.3);
});

test('ít dữ liệu thì nói rõ: dưới 5 lệnh không có khoảng, dưới 30 lệnh khoảng bị nới rộng', () => {
  const start = startOf(history(5), 's', [], at(5))!;
  assert.equal(forecast(history(4), start)!.status, 'none');
  assert.equal(forecast(history(4), start)!.lo, undefined);
  const thin = forecast(history(10), start)!;
  assert.equal(thin.status, 'thin');
  assert.ok(thin.hi!.usd / thin.lo!.usd > 5);
});

test('nhóm nhãn đủ dữ liệu thì dùng riêng, không đủ thì dùng chung và ghi số đang có', () => {
  const past = [...history(40), ...Array.from({ length: 20 }, (_, i) => cmd(100 + i, 12, 'build', 3000)),
    ...Array.from({ length: 3 }, (_, i) => cmd(200 + i, 9, 'fix'))];
  assert.equal(groupOf(past, 'build').used, 'type');
  const few = groupOf(past, 'fix');
  assert.equal(few.used === 'type', false);
  assert.equal(few.typeCount, 3);
  const start = startOf(past, 's', [], at(300))!;
  assert.equal(forecast(past, start, 'build')!.n, 12);
  assert.ok(forecast(past, start, 'build')!.hi!.usd > forecast(past, start)!.lo!.usd);
  const parent = groupOf(past, 'fix');
  assert.deepEqual([parent.used, parent.parent, parent.list.length], ['parent', 'co-sua-code', 23], 'fix chưa đủ: dùng nhóm cha cùng build');
  assert.equal(groupOf(past, 'change').used, 'parent');
  assert.equal(groupOf(past, 'question').used, 'all');
  assert.equal(groupOf(past, 'ops').used, 'all');
  assert.equal(groupOf([...past, ...Array.from({ length: 20 }, (_, i) => cmd(400 + i, 2, 'explore'))], 'question').parent, 'chi-doc');
});

test('tín hiệu chỉ thu hẹp nhóm khi phần còn lại vẫn đủ lệnh, và chỉ tín hiệu được chọn', () => {
  const past = [...history(30).map((r) => ({ ...r, effort: 'low' })), ...Array.from({ length: 25 }, (_, i) => ({ ...cmd(100 + i, 20), effort: 'high' }))];
  assert.deepEqual(groupOf(past, undefined, 20, { effort: 'high' }, ['effort']).list.length, 25);
  assert.deepEqual(groupOf(past, undefined, 20, { effort: 'max' }, ['effort']).signals, []);
  assert.deepEqual(groupOf(past, undefined, 20, { effort: 'high' }, []).list.length, 55);
  assert.deepEqual(bucketsOf({ idleMs: null, images: 3, quota: 85, prevN: 12 }), { images: '1-5', idle: 'dau-phien', quota: 'cao', prev: 'dai' });
  assert.equal(queryNow(past.slice(-3), at(500)).idle, 'nghi-dai');
});

test('compact: gần ngưỡng thì báo trước; C0 sau compact học từ các lần compact trước', () => {
  const past = history(30);
  const first = { sessionId: 's', time: at(9, 55), postTokens: 8000, preTokens: 60_000, trigger: 'auto' };
  // Bước đầu tiên sau lần compact đó là lệnh 10, ngữ cảnh 50.000.
  const soon = compactOutlook(past, [first], 's', 55_000, at(40))!;
  assert.deepEqual([soon.threshold, soon.after], [60_000, 50_000]);
  assert.equal(compactOutlook(past, [first], 's', 30_000, at(40)), null, 'còn xa ngưỡng');
  assert.equal(compactOutlook(past, [first], 's', 200_000, at(40)), null, 'vượt xa: cửa sổ khác cỡ');
  assert.equal(compactOutlook(past, [{ ...first, trigger: 'manual' }], 's', 55_000, at(40)), null);
  const again = { ...first, time: at(29, 59), postTokens: 5000 };
  assert.equal(startOf(past, 's', [first, again], at(40))!.c0, 5000 + 42_000, 'phần nạp lại đo từ lần trước: 50.000 − 8.000');
});

test('cảnh báo sắp compact lấy ngữ cảnh sau bước cuối; vừa compact xong thì thôi', () => {
  const past = history(30).map((r) => ({ ...r, endContext: 55_000 }));
  const first = { sessionId: 's', time: at(9, 55), postTokens: 8000, preTokens: 60_000, trigger: 'auto' };
  const data = { records: past, compactions: [first] } as unknown as Dataset;
  assert.equal(outlookFor(data, 's', at(40))!.mark, first.time);
  assert.equal(outlookFor({ ...data, compactions: [first, { ...first, time: at(39) }] }, 's', at(40)), null);
});

test('phép thử có/không biến: đủ lệnh bị đổi và khoảng hẹp hơn mới là chứng minh', () => {
  const past = Array.from({ length: 120 }, (_, i) => ({ ...cmd(i, i % 2 ? 20 + (i % 3) : 1 + (i % 2)), effort: i % 2 ? 'high' : 'low' }));
  const results = testVariables(past, [], at(60));
  const effort = results.find((r) => r.variable === 'effort')!;
  assert.ok(effort.changed >= 20 && effort.with!.widthMedian < effort.without!.widthMedian);
  assert.equal(results.find((r) => r.variable === 'lang')!.proven, false, 'không có số liệu thì vẫn là giả thuyết');
  assert.equal(testVariables(past.slice(0, 70), [], at(60)).find((r) => r.variable === 'effort')!.proven, false, 'quá ít lệnh mới');
});

test('cập nhật trong lúc chạy: dùng Δ thật, phần đã tiêu là sàn của khoảng', () => {
  const past = history(60);
  const start = startOf(past, 's', [], at(60))!;
  const before = forecast(past, start)!;
  assert.equal(running(past, before, [step(at(61), 50_000, 500)], 0), null, 'cần ít nhất 2 bước');
  const slow = running(past, before, [step(at(61), 50_000, 500), step(at(61, 1), 51_000, 500)], 0)!;
  const fast = running(past, before, [step(at(61), 50_000, 500), step(at(61, 1), 90_000, 500)], 0)!;
  assert.ok(slow.lo!.usd >= slow.min.usd);
  assert.ok(fast.hi!.usd > slow.hi!.usd);
  const long = running(past, before, Array.from({ length: 20 }, (_, k) => step(at(61, k), 50_000 + 1000 * k, 500)), 0)!;
  assert.equal(long.status, 'thin', 'chưa lệnh nào đi xa thế: nói rõ');
});

test('chạy thử trên lịch sử không nhìn trước tương lai', async () => {
  const records = history(45);
  const rows = runNew(records, []);
  const changed = records.map((r, i) => (i >= 40 ? { ...r, usd: r.usd * 100, n: 99, c0: r.c0 * 3 } : r));
  assert.deepEqual(runNew(changed, []).slice(0, 40).map((r) => r.before), rows.slice(0, 40).map((r) => r.before));
  assert.deepEqual(runNew(changed.slice(0, 41), [])[40]!.before, rows[40]!.before, 'số đo của chính lệnh đang đoán không được dùng');
  const dir = fileURLToPath(new URL('./fixtures/backtest', import.meta.url));
  assert.ok(compare(await readHistory(dir)).rows > 0);
});

test('công thức giữ đúng 4 loại token', () => {
  const start = startOf(history(5), 's', [], at(5))!;
  const e = workOf(start, 3, 1000, 500)!;
  assert.deepEqual(e.mix, { read: start.c0 * 3 + 3000, write: 3000, input: 0, output: 1500 });
});
