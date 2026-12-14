// Chạy thử dự báo trên lịch sử cũ. Chỉ làm việc với con số. Phương pháp: docs/phuong-phap.md.
import { isBenchName } from './bench.ts';
import { priceOf, type Price } from './pricing.ts';
import type { Signals } from './signals.ts';
import type { Compaction, Report } from './types.ts';

// Chốt trước khi chạy trên dữ liệu thật, không chỉnh theo kết quả.
export const MIN_PROJECT = 10;
export const MIN_TRAIN = 30;
export const MIN_RATIOS = 20;
const RIDGE = 1;
const COLD_MS = 60 * 60 * 1000;

/** Số đo của một lệnh đã chạy xong. */
export interface Item {
  project: string;
  session: string;
  start: string;
  end: string;
  signals: Signals;
  model: string;
  /** Ngữ cảnh bước đầu, số bước, ngữ cảnh tăng mỗi bước (null nếu chỉ 1 bước), đầu ra mỗi bước. */
  c0: number;
  n: number;
  delta: number | null;
  o: number;
  /** Ngữ cảnh còn lại sau bước cuối, và giờ của bước cuối. */
  endContext: number;
  lastStep: string;
  /** Tổng token và chi phí quy đổi, gồm cả subagent. */
  tokens: number;
  usd: number;
  hasSubagent: boolean;
}

/** Những gì được biết lúc người dùng vừa gửi lời giao việc. Không có số đo nào của chính lệnh đó. */
export type Query = Pick<Item, 'project' | 'session' | 'start' | 'signals'>;

export interface Range { lo: number; hi: number }

export interface Center { usd: number; c0: number; n: number; naiveN: number }

export interface Row { item: Item; a: Range | null; b: Range | null; center: Center | null }

export function buildItems(report: Report, options: { includeBench?: boolean } = {}): { items: Item[]; skipped: { unpriced: number; noMainStep: number; bench: number } } {
  const items: Item[] = [];
  const skipped = { unpriced: 0, noMainStep: 0, bench: 0 };
  for (const p of report.projects) {
    for (const c of p.commands) {
      if (!options.includeBench && (c.bench || isBenchName(p.key) || isBenchName(c.sessionId))) { skipped.bench++; continue; }
      if (c.totals.unpricedTurns > 0) { skipped.unpriced++; continue; }
      const first = c.steps[0], last = c.steps[c.steps.length - 1];
      if (!first || !last) { skipped.noMainStep++; continue; }
      const n = c.steps.length, t = c.totals;
      items.push({
        project: p.key, session: c.sessionId, start: c.start, end: c.end, signals: c.signals, model: last.model,
        c0: first.context,
        n,
        delta: n > 1 ? (last.context - first.context) / (n - 1) : null,
        o: c.steps.reduce((sum, s) => sum + s.output, 0) / n,
        endContext: last.context + last.output,
        lastStep: last.time,
        tokens: t.input + t.output + t.write5m + t.write1h + t.read,
        usd: t.usd,
        hasSubagent: t.subagentTurns > 0,
      });
    }
  }
  items.sort((a, b) => a.start.localeCompare(b.start));
  return { items, skipped };
}

/** Phân vị, nội suy tuyến tính. */
export function quantile(values: number[], q: number): number {
  if (!values.length) return NaN;
  const s = [...values].sort((a, b) => a - b);
  const at = (s.length - 1) * q, low = Math.floor(at);
  return s[low]! + (s[Math.min(low + 1, s.length - 1)]! - s[low]!) * (at - low);
}
export const median = (values: number[]) => quantile(values, 0.5);

export function formulaUSD(price: Price, x: { c0: number; n: number; delta: number; o: number; cold: boolean }): number {
  const read = x.c0 * x.n + (x.delta * x.n * (x.n - 1)) / 2;
  // Ghi đệm: phần mới mỗi bước; phiên mới hoặc đệm hết hạn thì C0 phải ghi lại thay vì đọc.
  const cold = x.cold ? x.c0 * (price.write1h - price.read) : 0;
  return (price.read * read + price.output * x.n * x.o + price.write1h * x.n * x.delta + cold) / 1_000_000;
}

/** Cách A: khoảng p10-p90 chi phí các lệnh trước trong cùng dự án. */
export function forecastA(past: Item[], q: Query): Range | null {
  const costs = past.filter((p) => p.project === q.project).map((p) => p.usd);
  return costs.length < MIN_PROJECT ? null : { lo: quantile(costs, 0.1), hi: quantile(costs, 0.9) };
}

const features = (s: Signals, c0: number) => [Math.log1p(s.chars), Math.log1p(s.files), s.hasLog ? 1 : 0, Math.log1p(c0)];

/** Hồi quy tuyến tính có phạt (ridge) trên đặc trưng đã chuẩn hóa. */
export function fitRidge(x: number[][], y: number[]): (row: number[]) => number {
  const k = x[0]!.length, mean: number[] = [], scale: number[] = [];
  for (let j = 0; j < k; j++) {
    const m = x.reduce((a, r) => a + r[j]!, 0) / x.length;
    mean[j] = m;
    scale[j] = Math.sqrt(x.reduce((a, r) => a + (r[j]! - m) ** 2, 0) / x.length) || 1;
  }
  const z = (r: number[]) => r.map((v, j) => (v - mean[j]!) / scale[j]!);
  const yMean = y.reduce((a, v) => a + v, 0) / y.length;
  const m = Array.from({ length: k }, (_, i) => Array.from({ length: k + 1 }, (_, j) => (i === j ? RIDGE : 0)));
  x.forEach((row, n) => {
    const r = z(row);
    for (let i = 0; i < k; i++) {
      for (let j = 0; j < k; j++) m[i]![j]! += r[i]! * r[j]!;
      m[i]![k]! += r[i]! * (y[n]! - yMean);
    }
  });
  // Khử Gauss. Ma trận xác định dương nhờ phần phạt nên không cần đổi hàng.
  for (let i = 0; i < k; i++) {
    for (let row = 0; row < k; row++) {
      if (row === i) continue;
      const f = m[row]![i]! / m[i]![i]!;
      for (let j = i; j <= k; j++) m[row]![j]! -= f * m[i]![j]!;
    }
  }
  const w = m.map((row, i) => row[k]! / row[i]!);
  return (row) => z(row).reduce((a, v, j) => a + v * w[j]!, yMean);
}

/** Cách B, phần chi phí giữa. `past` chỉ gồm lệnh đã kết thúc trước q.start. */
export function centerB(past: Item[], q: Query, compactions: Compaction[]): Center | null {
  if (past.length < MIN_TRAIN) return null;
  const latest = (list: Item[]) => list.reduce<Item | undefined>((a, b) => (!a || b.lastStep > a.lastStep ? b : a), undefined);
  const before = latest(past.filter((p) => p.session === q.session));

  const firsts = new Map<string, Item>();
  for (const p of past) {
    const seen = firsts.get(p.session);
    if (!seen || p.start < seen.start) firsts.set(p.session, p);
  }
  const startContext = median([...firsts.values()].map((p) => p.c0));

  let c0 = startContext;
  if (before) {
    const compacted = compactions
      .filter((c) => c.sessionId === q.session && c.time > before.lastStep && c.time <= q.start)
      .sort((a, b) => a.time.localeCompare(b.time)).pop();
    c0 = compacted ? compacted.postTokens + startContext : before.endContext;
  }
  const cold = !before || Date.parse(q.start) - Date.parse(before.lastStep) > COLD_MS;
  const price = priceOf((before ?? latest(past)!).model);
  if (!price) return null;

  const predict = fitRidge(past.map((p) => features(p.signals, p.c0)), past.map((p) => Math.log(p.n)));
  const n = Math.max(1, Math.exp(predict(features(q.signals, c0))));
  const delta = Math.max(0, median(past.flatMap((p) => (p.delta === null ? [] : [p.delta]))) || 0);
  const o = median(past.map((p) => p.o));
  return { usd: formulaUSD(price, { c0, n, delta, o, cold }), c0, n, naiveN: median(past.map((p) => p.n)) };
}

/** Đi lần lượt theo thời gian. Mỗi lệnh chỉ thấy các lệnh đã kết thúc trước khi nó bắt đầu. */
export function runBacktest(items: Item[], compactions: Compaction[]): Row[] {
  const rows: Row[] = [];
  for (const item of [...items].sort((a, b) => a.start.localeCompare(b.start))) {
    const done = rows.filter((r) => r.item.start < item.start && r.item.end <= item.start);
    const past = done.map((r) => r.item);
    const q: Query = { project: item.project, session: item.session, start: item.start, signals: item.signals };
    const center = centerB(past, q, compactions);
    // Khoảng 80%: lấy từ tỷ số thực tế / dự báo của chính các lệnh trước.
    const ratios = done.flatMap((r) => (r.center && r.center.usd > 0 ? [r.item.usd / r.center.usd] : []));
    const b = center && ratios.length >= MIN_RATIOS
      ? { lo: center.usd * quantile(ratios, 0.1), hi: center.usd * quantile(ratios, 0.9) }
      : null;
    rows.push({ item, a: forecastA(past, q), b, center });
  }
  return rows;
}

export interface Score {
  n: number;
  hit: number;
  /** Tỷ lệ thực tế thấp hơn cận dưới / cao hơn cận trên. */
  below: number;
  above: number;
  widthMean: number;
  widthMedian: number;
}

export function score(rows: Row[], key: 'a' | 'b'): Score {
  const list = rows.filter((r) => r[key]);
  const share = (test: (usd: number, range: Range) => boolean) => list.filter((r) => test(r.item.usd, r[key]!)).length / list.length;
  const widths = list.flatMap((r) => (r[key]!.lo > 0 ? [r[key]!.hi / r[key]!.lo] : []));
  return {
    n: list.length,
    hit: share((u, g) => u >= g.lo && u <= g.hi),
    below: share((u, g) => u < g.lo),
    above: share((u, g) => u > g.hi),
    widthMean: widths.reduce((a, v) => a + v, 0) / widths.length,
    widthMedian: median(widths),
  };
}

/** R² giữa log chi phí theo công thức (dùng số đo THẬT) và log chi phí thật: công thức khớp đến đâu. */
export function formulaFit(items: Item[]): { n: number; r2: number; medianRatio: number } {
  const pairs: [number, number][] = [];
  const lastInSession = new Map<string, string>();
  for (const i of items) {
    const price = priceOf(i.model);
    const before = lastInSession.get(i.session);
    lastInSession.set(i.session, i.lastStep);
    if (!price || i.usd <= 0) continue;
    const cold = !before || Date.parse(i.start) - Date.parse(before) > COLD_MS;
    const usd = formulaUSD(price, { c0: i.c0, n: i.n, delta: Math.max(0, i.delta ?? 0), o: i.o, cold });
    if (usd > 0) pairs.push([Math.log(i.usd), Math.log(usd)]);
  }
  const mean = pairs.reduce((a, [y]) => a + y, 0) / pairs.length;
  const total = pairs.reduce((a, [y]) => a + (y - mean) ** 2, 0);
  const left = pairs.reduce((a, [y, f]) => a + (y - f) ** 2, 0);
  return { n: pairs.length, r2: 1 - left / total, medianRatio: median(pairs.map(([y, f]) => Math.exp(y - f))) };
}
