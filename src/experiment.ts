// Phép thử "có biến / không biến" trên lệnh mới, và so dự báo thật với thực tế. Chỉ làm việc với con số và mã.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { score, type Score } from './backtest.ts';
import { isBenchRecord } from './bench.ts';
import { forecast, MIN_GROUP, running, startOf, startStats, type Forecast, type Start } from './forecast.ts';
import { table } from './format.ts';
import type { Mark } from './hooks.ts';
import { typeOf, type CommandRecord } from './records.ts';
import { learnable, type Dataset } from './store.ts';
import type { Compaction } from './types.ts';
import { bucketsOfRecord, PROVEN, VARIABLES, type Signal, type Variable } from './variables.ts';

/** Lệnh "mới": bắt đầu sau ngày 2026-12-03 (sau bản sao lưu đã dùng để chọn cách làm). */
export const NEW_SINCE = '2026-12-04T00:00:00Z';
const AT_STEP = 3;
// Tiêu chuẩn chốt TRƯỚC khi chạy: không chỉnh theo kết quả.
/** Cần chừng này lệnh mới mà biến thật sự làm dự báo khác đi. */
export const MIN_CHANGED = 20;
/** Độ rộng trung vị phải còn không quá tỷ lệ này so với khi không có biến, và tỷ lệ trúng không giảm. */
export const NARROWER = 0.95;

type Item = Dataset['records'][number];

/** Mỗi lệnh mới cùng các lệnh đã kết thúc trước nó (không nhìn trước tương lai). Mặc định loại dữ liệu bài test (bench). */
function replay(records: Item[], compactions: Compaction[], since: string, until: string, includeBench = false) {
  const sorted = [...records].filter((r) => !r.unpriced && (includeBench || !isBenchRecord(r))).sort((a, b) => a.start.localeCompare(b.start));
  return sorted.filter((r) => r.start >= since && r.start < until).flatMap((record) => {
    const past = sorted.filter((p) => p.start < record.start && p.end <= record.start && (includeBench ? (!p.interrupted && !p.quota?.mixed && !p.unpriced) : learnable(p)));
    const start = startOf(past, record.session, compactions, record.start);
    return start ? [{ record, past, start }] : [];
  });
}

type Pair = { usd: number; lo: number; hi: number };
const pairOf = (usd: number, f: Forecast | null): Pair | null => (f?.status === 'ok' && f.lo && f.hi ? { usd, lo: f.lo.usd, hi: f.hi.usd } : null);
const scoreOf = (list: Pair[]): Score => score(list.map((p) => ({ item: { usd: p.usd }, b: p }) as never), 'b');

export interface VariableResult { variable: Variable; scored: number; changed: number; without?: Score; with?: Score; proven: boolean }

export function testVariables(records: Item[], compactions: Compaction[], since = NEW_SINCE, until = '9999', minGroup = MIN_GROUP, includeBench = false): VariableResult[] {
  const rows = replay(records, compactions, since, until, includeBench);
  return VARIABLES.map((variable) => {
    const pairs = rows.flatMap(({ record, past, start }) => {
      const query = bucketsOfRecord(record);
      const plain = () => forecast(past, start, undefined, minGroup, {}, []);
      let off: Forecast | null, on: Forecast | null;
      if (variable === 'c0') {
        // Không biết C0: cả lệnh đang đoán lẫn các lệnh cũ đều chỉ còn mức giữa đầu phiên.
        const stats = startStats(past);
        const blind: Start = { ...start, c0: stats.context, shared: Math.min(stats.read, stats.context) };
        off = forecast(past.map((p) => ({ ...p, c0: stats.context })), blind, undefined, minGroup, {}, []);
        on = plain();
      } else if (variable === 'intent') {
        off = plain();
        on = forecast(past, start, typeOf(record), minGroup, {}, []);
      } else {
        off = plain();
        on = forecast(past, start, undefined, minGroup, query, [variable]);
      }
      const a = pairOf(record.usd, off), b = pairOf(record.usd, on);
      return a && b ? [{ a, b }] : [];
    });
    const changed = pairs.filter(({ a, b }) => a.lo !== b.lo || a.hi !== b.hi);
    if (!changed.length) return { variable, scored: pairs.length, changed: 0, proven: false };
    const without = scoreOf(changed.map((p) => p.a)), withIt = scoreOf(changed.map((p) => p.b));
    const proven = changed.length >= MIN_CHANGED && withIt.widthMedian <= without.widthMedian * NARROWER && withIt.hit >= without.hit;
    return { variable, scored: pairs.length, changed: changed.length, without, with: withIt, proven };
  });
}

/** Cách dự báo đang dùng, chấm trên lệnh mới: lúc gửi, và sau vài bước (chưa biết và đã biết ý định). */
export function overallNew(records: Item[], compactions: Compaction[], since = NEW_SINCE, until = '9999', use: Signal[] = PROVEN, includeBench = false): [string, Score][] {
  const rows = replay(records, compactions, since, until, includeBench).map(({ record, past, start }) => {
    const query = bucketsOfRecord(record);
    const before = forecast(past, start, undefined, MIN_GROUP, query, use);
    const during = (known: boolean) => (record.steps.length >= AT_STEP
      ? pairOf(record.usd, running(past, before, record.steps.slice(0, AT_STEP), 0, known ? typeOf(record) : undefined)) : null);
    return { before: pairOf(record.usd, before), blind: during(false), told: during(true) };
  });
  const of = (key: 'before' | 'blind' | 'told') => scoreOf(rows.flatMap((r) => (r.before && r[key] ? [r[key]!] : [])));
  return [['Trước khi chạy', of('before')], [`Sau bước ${AT_STEP}, chưa dùng ý định`, of('blind')], [`Sau bước ${AT_STEP}, có ý định`, of('told')]];
}

export async function readMarks(store: string): Promise<Mark[]> {
  const text = await readFile(path.join(store, 'moc.jsonl'), 'utf8').catch(() => '');
  return text.split('\n').flatMap((line) => { try { return [JSON.parse(line) as Mark]; } catch { return []; } });
}

/** Ghép mốc dự báo đã đặt lúc gửi lệnh với lệnh thật (cùng phiên, lệch dưới 1 phút). Mặc định bỏ mốc bài test. */
export function matchMarks(marks: Mark[], records: Item[], includeBench = false): { mark: Mark; record: Item }[] {
  return marks.flatMap((mark) => {
    if (!includeBench && mark.bench) return [];
    const at = Date.parse(mark.time);
    const record = records.find((r) => (includeBench || !isBenchRecord(r)) && r.session === mark.session && Math.abs(Date.parse(r.start) - at) < 60_000);
    return record ? [{ mark, record }] : [];
  });
}

/** Dự báo thật đã đưa ra (không phải chạy lại) so với thực tế. */
export function liveScore(marks: Mark[], records: Item[], includeBench = false): Score {
  return scoreOf(matchMarks(marks, records, includeBench).flatMap(({ mark, record }) => pairOf(record.usd, mark.forecast) ?? []));
}

const pct = (v: number) => (Number.isFinite(v) ? `${(v * 100).toFixed(1).replace('.', ',')}%` : '–');
const times = (v: number) => (Number.isFinite(v) ? `${v.toFixed(1).replace('.', ',')}×` : '–');

export function experimentText(data: Dataset, marks: Mark[], since = NEW_SINCE, until = '9999', includeBench = false): string {
  const results = testVariables(data.records, data.compactions, since, until, MIN_GROUP, includeBench);
  const overall = overallNew(data.records, data.compactions, since, until, PROVEN, includeBench);
  const scopedMarks = marks.filter((m) => m.time >= since && m.time < until);
  const live = liveScore(scopedMarks, data.records, includeBench);
  return [
    `Lệnh mới: từ ${since}. Chứng minh khi: ít nhất ${MIN_CHANGED} lệnh bị đổi dự báo, độ rộng trung vị còn ≤ ${NARROWER * 100}%, trúng không giảm.`,
    table(['Biến', 'Chấm', 'Bị đổi', 'Trúng không→có', 'Rộng không→có', 'Kết luận'], results.map((r) => [
      r.variable, String(r.scored), String(r.changed),
      r.with ? `${pct(r.without!.hit)} → ${pct(r.with.hit)}` : '–',
      r.with ? `${times(r.without!.widthMedian)} → ${times(r.with.widthMedian)}` : '–',
      r.proven ? 'chung-minh' : 'gia-thuyet',
    ]), 1),
    '',
    `Đang đưa vào dự báo (PROVEN): ${PROVEN.join(', ') || 'chưa có tín hiệu nào'}.`,
    table(['Dự báo trên lệnh mới', 'Số lệnh', 'Trúng', 'Dưới', 'Vượt', 'Rộng trung vị'],
      overall.map(([name, s]) => [name, String(s.n), pct(s.hit), pct(s.below), pct(s.above), times(s.widthMedian)]), 1),
    '',
    `Dự báo thật đã đặt lúc gửi lệnh: ${live.n} lệnh, trúng ${pct(live.hit)} (dưới ${pct(live.below)}, vượt ${pct(live.above)}), rộng trung vị ${times(live.widthMedian)}.`,
  ].join('\n');
}
