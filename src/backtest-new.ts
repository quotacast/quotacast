// Chạy thử cách dự báo mới trên lịch sử cũ, cạnh cách A và cách B của Việc 4 trên CÙNG các lệnh.
import { buildItems, runBacktest, score, type Range, type Row, type Score } from './backtest.ts';
import { isBenchRecord } from './bench.ts';
import { forecast, running, startOf, type Forecast } from './forecast.ts';
import { table } from './format.ts';
import { digests, type CommandRecord } from './records.ts';
import { learnable } from './store.ts';
import { bucketsOfRecord } from './variables.ts';
import type { Compaction, Report } from './types.ts';

const AT_STEP = 3;

export interface NewRow { record: CommandRecord; before: Forecast | null; during: Forecast | null }

/** Đi lần lượt theo thời gian; mỗi lệnh chỉ thấy các lệnh đã kết thúc trước khi nó bắt đầu. */
export function runNew(records: CommandRecord[], compactions: Compaction[]): NewRow[] {
  const sorted = [...records].sort((a, b) => a.start.localeCompare(b.start));
  return sorted.map((record) => {
    const past = sorted.filter((p) => p.start < record.start && p.end <= record.start && learnable(p));
    const start = startOf(past, record.session, compactions, record.start);
    // Loại việc của chính lệnh này chưa biết lúc gửi: không dùng.
    const before = start ? forecast(past, start, undefined, undefined, bucketsOfRecord(record)) : null;
    const during = record.steps.length >= AT_STEP
      ? running(past, before, record.steps.slice(0, AT_STEP), 0) : null;
    return { record, before, during };
  });
}

const rangeOf = (f: Forecast | null): Range | null => (f?.status === 'ok' && f.lo && f.hi ? { lo: f.lo.usd, hi: f.hi.usd } : null);

export interface Comparison { rows: number; all: [string, Score][]; during: [string, Score][]; halves: [string, Score][] }

/** `since`: chỉ chấm các lệnh bắt đầu sau mốc này (vẫn học từ mọi lệnh trước đó). Mặc định loại dữ liệu bài test (bench). */
export function compare(report: Report, since = '', includeBench = false): Comparison {
  const { items } = buildItems(report, { includeBench });
  const old = new Map(runBacktest(items, report.compactions).map((r) => [`${r.item.session} ${r.item.start}`, r]));
  const records = digests(report).flatMap((d) => d.records).filter((r) => !r.unpriced && (includeBench || !isBenchRecord(r)));
  const joined: { row: Row; fresh: Range; during: Range | null }[] = [];
  for (const n of runNew(records, report.compactions)) {
    const row = old.get(`${n.record.session} ${n.record.start}`);
    const fresh = rangeOf(n.before);
    if (n.record.start >= since && row?.a && row.b && fresh) joined.push({ row, fresh, during: rangeOf(n.during) });
  }
  const as = (list: typeof joined, pick: (j: (typeof joined)[number]) => Range) =>
    score(list.map((j) => ({ ...j.row, b: pick(j) })), 'b');
  const three = (list: typeof joined): [string, Score][] => [
    ['A: p10–p90 lệnh trước', as(list, (j) => j.row.a!)],
    ['B: Việc 4 (đoán N từ lời giao)', as(list, (j) => j.row.b!)],
    ['Mới: trước khi chạy', as(list, (j) => j.fresh)],
  ];
  const late = joined.filter((j) => j.during);
  const half = Math.floor(joined.length / 2);
  return {
    rows: joined.length,
    all: three(joined),
    during: [
      ['B: Việc 4, cùng các lệnh này', as(late, (j) => j.row.b!)],
      ['Mới: trước khi chạy', as(late, (j) => j.fresh)],
      [`Mới: cập nhật sau bước ${AT_STEP}`, as(late, (j) => j.during!)],
    ],
    halves: [
      ['Mới, nửa đầu', as(joined.slice(0, half), (j) => j.fresh)],
      ['Mới, nửa sau', as(joined.slice(half), (j) => j.fresh)],
    ],
  };
}

const pct = (v: number) => `${(v * 100).toFixed(1).replace('.', ',')}%`;
const times = (v: number) => `${v.toFixed(1).replace('.', ',')}×`;

export function comparisonText(c: Comparison): string {
  const block = (list: [string, Score][]) => table(['Cách', 'Số lệnh', 'Trúng', 'Dưới', 'Vượt', 'Rộng TB', 'Rộng trung vị'],
    list.map(([name, s]) => [name, String(s.n), pct(s.hit), pct(s.below), pct(s.above), times(s.widthMean), times(s.widthMedian)]), 1);
  return [
    `Chấm trên ${c.rows} lệnh mà cả ba cách đều đưa ra dự báo. Dự báo lệnh nào chỉ dùng lệnh đã kết thúc trước đó.`,
    '', block(c.all),
    '', `Riêng các lệnh có từ ${AT_STEP} bước trở lên (biết điều này chỉ sau khi chạy):`, block(c.during),
    '', block(c.halves),
  ].join('\n');
}
