// Dự báo một lệnh. Chỉ làm việc với con số và mã nhãn; không đọc gì từ lời giao việc.
// Phương pháp: docs/phuong-phap.md, mục 5.
import { median, quantile } from './backtest.ts';
import type { WorkType } from './labels.ts';
import { emptyMix, mixOf, type Mix } from './percent.ts';
import { priceOf, type Price } from './pricing.ts';
import { typeOf, type CommandRecord } from './records.ts';
import type { Compaction, Step, Usage } from './types.ts';
import { bucketsOfRecord, PROVEN, type Query, type Signal } from './variables.ts';

/** Nhóm nhãn cần chừng này lệnh mới được dùng riêng. */
export const MIN_GROUP = 20;
/** Dưới chừng này lệnh thì khoảng bị nới rộng và ghi "chưa đủ dữ liệu". */
export const MIN_ALL = 30;
/** Dưới chừng này lệnh thì không đưa ra khoảng, chỉ có mức tối thiểu. */
export const MIN_ANY = 5;
export const WIDE = { lo: 0.25, hi: 6 };
/** Hiệu chỉnh khoảng theo độ lệch các lệnh gần đây (docs/accuracy-log.md, 2026-12-06). Chốt trước khi chạy. */
export const CALIBRATION = { recent: 30, target: 0.8, cap: 4, minRatios: 10 };
/** Tắt để so sánh trước/sau (chỉ dùng khi đo). */
export const tuning = { calibrate: true };
const MIN_REMAINING = 10;
const DEFAULT_MODEL = 'claude-sonnet-5-5';

export type Parent = 'co-sua-code' | 'chi-doc' | 'ops';
/** Nhóm cha, dùng khi nhóm ý định chưa đủ dữ liệu. */
export const parentOf = (type: WorkType): Parent =>
  (type === 'ops' ? 'ops' : type === 'question' || type === 'explore' ? 'chi-doc' : 'co-sua-code');

/** Trạng thái phiên ngay trước lệnh sắp chạy. */
export interface Before { endContext: number; lastStep: string; model: string; ttlMs: number }

export interface Start {
  c0: number;
  /** Phần ngữ cảnh vẫn đọc được từ đệm dù đệm nguội (phần dùng chung giữa các phiên). */
  shared: number;
  cold: boolean;
  newSession: boolean;
  model: string;
  ttlMs: number;
}

const latest = (list: CommandRecord[]) =>
  list.reduce<CommandRecord | undefined>((a, b) => (!a || b.lastStep > a.lastStep ? b : a), undefined);

/** C0 đầu phiên và phần đọc được từ đệm ở bước đầu, lấy mức giữa của các phiên trước. */
export function startStats(past: CommandRecord[]) {
  const firsts = new Map<string, CommandRecord>();
  for (const p of past) {
    const seen = firsts.get(p.session);
    if (!seen || p.start < seen.start) firsts.set(p.session, p);
  }
  const list = [...firsts.values()];
  return { context: median(list.map((p) => p.c0)) || 0, read: median(list.map((p) => p.firstRead)) || 0 };
}

export function startOf(past: CommandRecord[], session: string, compactions: Compaction[], now: string, before?: Before, model?: string): Start | null {
  const stats = startStats(past);
  const last = before ?? latest(past.filter((p) => p.session === session));
  let c0 = stats.context;
  if (last) {
    const compacted = compactions
      .filter((c) => c.sessionId === session && c.time > last.lastStep && c.time <= now)
      .sort((a, b) => a.time.localeCompare(b.time)).pop();
    c0 = compacted ? compacted.postTokens + (compactExtra(past, compactions, now) ?? stats.context) : last.endContext;
  }
  if (!c0) return null;
  const cold = !last || Date.parse(now) - Date.parse(last.lastStep) > last.ttlMs;
  return {
    c0, cold, newSession: !last, shared: Math.min(stats.read, c0),
    model: model ?? last?.model ?? latest(past)?.model ?? DEFAULT_MODEL,
    ttlMs: last?.ttlMs ?? latest(past)?.ttlMs ?? 3_600_000,
  };
}

/** Ngữ cảnh bước đầu tiên đo được sau mỗi lần compact đã qua (chỉ nhìn các lệnh trong `past`). */
function afterCompactions(past: CommandRecord[], compactions: Compaction[], now: string) {
  const steps = past.flatMap((p) => p.steps.map((s) => ({ session: p.session, time: s.time, context: s.context })))
    .sort((a, b) => a.time.localeCompare(b.time));
  return compactions.filter((c) => c.time <= now).flatMap((c) => {
    const first = steps.find((s) => s.session === c.sessionId && s.time > c.time);
    return first ? [{ post: c.postTokens, context: first.context }] : [];
  });
}

/** Phần được nạp lại ngoài bản tóm tắt sau compact (mức giữa các lần trước). */
function compactExtra(past: CommandRecord[], compactions: Compaction[], now: string): number | undefined {
  const list = afterCompactions(past, compactions, now).map((x) => Math.max(0, x.context - x.post));
  return list.length ? median(list) : undefined;
}

/** Cảnh báo từ mức này của ngưỡng tự compact... */
const NEAR = 0.85;
/** ...tới mức này; vượt xa hơn nghĩa là cửa sổ ngữ cảnh của phiên này lớn hơn. */
const BEYOND = 1.1;

export interface CompactOutlook { context: number; threshold: number; after: number }

/**
 * Ngữ cảnh có gần ngưỡng tự compact không, và C0 sau đó khoảng bao nhiêu. Không nơi nào cho biết ngưỡng,
 * nên lấy ngữ cảnh trước các lần tự compact đã qua: ưu tiên của chính phiên này, không có thì mức giữa.
 */
export function compactOutlook(past: CommandRecord[], compactions: Compaction[], session: string, context: number, now: string): CompactOutlook | null {
  const auto = compactions.filter((c) => c.trigger === 'auto' && (c.preTokens ?? 0) > 0 && c.time <= now)
    .sort((a, b) => a.time.localeCompare(b.time));
  const own = auto.filter((c) => c.sessionId === session).pop();
  const threshold = own?.preTokens ?? median(auto.map((c) => c.preTokens!));
  if (!threshold || context < threshold * NEAR || context > threshold * BEYOND) return null;
  const after = median(afterCompactions(past, compactions, now).map((x) => x.context));
  return after ? { context, threshold, after } : null;
}

export interface Estimate { usd: number; mix: Mix }

function estimate(model: string, ttlMs: number, read: number, write: number, output: number): Estimate | null {
  const price: Price | undefined = priceOf(model);
  if (!price) return null;
  const long = ttlMs > 5 * 60 * 1000;
  const usage: Usage = { input: 0, output, read, write5m: long ? 0 : write, write1h: long ? write : 0, webSearches: 0 };
  return {
    usd: (read * price.read + write * (long ? price.write1h : price.write5m) + output * price.output) / 1e6,
    mix: mixOf(model, usage),
  };
}

/** Chi phí tối thiểu: chỉ riêng việc gửi C0 một lần. */
export function minimumOf(s: Start): Estimate | null {
  const rewritten = s.cold ? s.c0 - s.shared : 0;
  return estimate(s.model, s.ttlMs, s.c0 - rewritten, rewritten, 0);
}

/** Công thức mục 1 của phương pháp: N bước, ngữ cảnh tăng Δ mỗi bước, đầu ra o mỗi bước. */
export function workOf(s: Start, n: number, delta: number, o: number): Estimate | null {
  const rewritten = s.cold ? s.c0 - s.shared : 0;
  return estimate(s.model, s.ttlMs, s.c0 * n + (delta * n * (n - 1)) / 2 - rewritten, n * delta + rewritten, n * o);
}

export interface Group {
  used: 'type' | 'parent' | 'all';
  type?: WorkType;
  parent?: Parent;
  /** Số lệnh cùng ý định đang có. */
  typeCount: number;
  /** Tín hiệu đã thu hẹp nhóm. */
  signals: Signal[];
  list: CommandRecord[];
}

/** Nhóm theo ý định, rồi nhóm cha, rồi tất cả; sau đó thu hẹp theo từng tín hiệu khi phần còn lại vẫn đủ lệnh. */
export function groupOf(past: CommandRecord[], type?: WorkType, minGroup = MIN_GROUP, query: Query = {}, use: Signal[] = PROVEN): Group {
  const typed = type ? past.filter((p) => typeOf(p) === type) : [];
  const parent = type && parentOf(type);
  const near = parent ? past.filter((p) => { const t = typeOf(p); return !!t && parentOf(t) === parent; }) : [];
  const base: Pick<Group, 'used' | 'list'> = type && typed.length >= minGroup ? { used: 'type', list: typed }
    : near.length >= minGroup ? { used: 'parent', list: near }
    : { used: 'all', list: past };
  let list = base.list;
  const signals: Signal[] = [];
  for (const key of use) {
    if (!query[key]) continue;
    const same = list.filter((p) => bucketsOfRecord(p)[key] === query[key]);
    if (same.length >= minGroup) { list = same; signals.push(key); }
  }
  return { used: base.used, list, ...(type && { type }), ...(parent && { parent }), typeCount: typed.length, signals };
}

/** Mức giữa số bước, Δ và o của một nhóm. */
export function typical(list: CommandRecord[]) {
  return {
    n: median(list.map((p) => p.n)),
    delta: Math.max(0, median(list.flatMap((p) => (p.delta === null ? [] : [p.delta]))) || 0),
    o: median(list.map((p) => p.o)),
  };
}

/** Thêm vào danh sách đã sắp xếp. */
function insert(sorted: number[], v: number) {
  let lo = 0, hi = sorted.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid]! < v) lo = mid + 1; else hi = mid; }
  sorted.splice(lo, 0, v);
}
const middle = (s: number[]) => (s.length ? (s[(s.length - 1) >> 1]! + s[s.length >> 1]!) / 2 : 0);

/**
 * Độ phân tán: mỗi lệnh cũ so với công thức dùng mức giữa của CÁC LỆNH ĐỨNG TRƯỚC NÓ trong nhóm
 * (đúng như lúc dự báo nó), với C0 của chính nó. So với mức giữa gồm cả nó sẽ đánh giá thấp sai số.
 */
export function errorRatios(list: CommandRecord[], shared: number): number[] {
  const sorted = [...list].sort((a, b) => a.start.localeCompare(b.start));
  const ns: number[] = [], deltas: number[] = [], os: number[] = [], ratios: number[] = [];
  for (const p of sorted) {
    if (ns.length >= MIN_ANY) {
      const f = workOf(
        { c0: p.c0, shared: Math.min(shared, p.c0), cold: p.cold, newSession: false, model: p.model, ttlMs: p.ttlMs },
        middle(ns), Math.max(0, middle(deltas)), middle(os));
      if (f && f.usd > 0) ratios.push(p.usd / f.usd);
    }
    insert(ns, p.n);
    insert(os, p.o);
    if (p.delta !== null) insert(deltas, p.delta);
  }
  return ratios;
}

export interface Widening { lo: number; hi: number }

/**
 * Hệ số nới bất đối xứng `{ lo, hi }` (mỗi phía nằm trong `[1, cap]`) theo đúng tổng mục tiêu `target`
 * (`budget = 1 - target`, `half = budget / 2`):
 * 1. Tổng tỷ lệ trượt `loMiss + hiMiss <= budget` → giữ `{ lo: 1, hi: 1 }`.
 * 2. Chỉ một đuôi vượt `half` → đuôi kia giữ `1`, đuôi vượt lấy `quantile(needs, Math.min(1, target + otherMiss))`.
 * 3. Cả hai đuôi cùng vượt `half` → mỗi đuôi lấy `quantile(needs, 1 - half)`.
 * Chỉ dùng dữ liệu đứng trước từng lệnh. `ratios` đã theo thứ tự thời gian.
 */
export function widening(ratios: number[], { recent, target, cap, minRatios } = CALIBRATION): Widening {
  const loNeeds: number[] = [];
  const hiNeeds: number[] = [];
  const from = Math.max(minRatios, ratios.length - recent);
  for (let j = from; j < ratios.length; j++) {
    const before = ratios.slice(0, j);
    const lo = quantile(before, 0.1), hi = quantile(before, 0.9), r = ratios[j]!;
    if (!(r > 0) || !(lo > 0) || !(hi > 0)) continue;
    loNeeds.push(r < lo ? lo / r : 1);
    hiNeeds.push(r > hi ? r / hi : 1);
  }
  if (loNeeds.length < minRatios) return { lo: 1, hi: 1 };
  const budget = 1 - target;
  const half = budget / 2;
  const loMiss = loNeeds.filter((v) => v > 1).length / loNeeds.length;
  const hiMiss = hiNeeds.filter((v) => v > 1).length / hiNeeds.length;
  if (loMiss + hiMiss <= budget + 1e-9) return { lo: 1, hi: 1 };
  const clamp = (v: number) => Math.min(cap, Math.max(1, v));
  const loOver = loMiss > half + 1e-9;
  const hiOver = hiMiss > half + 1e-9;
  if (loOver && hiOver) {
    return { lo: clamp(quantile(loNeeds, 1 - half)), hi: clamp(quantile(hiNeeds, 1 - half)) };
  }
  if (loOver) return { lo: clamp(quantile(loNeeds, Math.min(1, target + hiMiss))), hi: 1 };
  return { lo: 1, hi: clamp(quantile(hiNeeds, Math.min(1, target + loMiss))) };
}

export interface Forecast {
  /** ok: đủ dữ liệu; thin: ít dữ liệu, khoảng được nới rộng; none: chỉ có mức tối thiểu. */
  status: 'ok' | 'thin' | 'none';
  min: Estimate;
  lo?: Estimate;
  hi?: Estimate;
  start: Start;
  group: Omit<Group, 'list'> & { count: number };
  /** Số bước giữa của nhóm. */
  n: number;
  /** Số bước đã chạy, nếu đây là dự báo cập nhật trong lúc chạy. */
  step?: number;
}

const scaled = (e: Estimate, usd: number): Estimate => {
  const k = e.usd > 0 ? usd / e.usd : 0;
  const mix = emptyMix();
  for (const key of Object.keys(mix) as (keyof Mix)[]) mix[key] = e.mix[key] * k;
  return { usd, mix };
};

const groupInfo = ({ list, ...rest }: Group) => ({ ...rest, count: list.length });

/** Dự báo trước khi chạy. `past` chỉ gồm lệnh đã kết thúc và dùng được để học. */
export function forecast(past: CommandRecord[], start: Start, type?: WorkType, minGroup = MIN_GROUP, query: Query = {}, use: Signal[] = PROVEN): Forecast | null {
  const min = minimumOf(start);
  if (!min) return null;
  const group = groupOf(past, type, minGroup, query, use);
  const base = { min, start, group: groupInfo(group) };
  if (group.list.length < MIN_ANY) return { ...base, status: 'none', n: 0 };
  const t = typical(group.list);
  const center = workOf(start, t.n, t.delta, t.o)!;
  const ratios = errorRatios(group.list, startStats(past).read);
  const thin = past.length < MIN_ALL || ratios.length < minGroup - MIN_ANY;
  let lo = quantile(ratios, 0.1), hi = quantile(ratios, 0.9);
  if (thin) { lo = Math.min(lo || WIDE.lo, WIDE.lo); hi = Math.max(hi || WIDE.hi, WIDE.hi); }
  const k = thin || !tuning.calibrate ? { lo: 1, hi: 1 } : widening(ratios);
  lo /= k.lo; hi *= k.hi;
  const low = Math.max(min.usd, center.usd * lo);
  return { ...base, status: thin ? 'thin' : 'ok', n: t.n, lo: scaled(center, low), hi: scaled(center, Math.max(low, center.usd * hi)) };
}

/**
 * Cập nhật trong lúc chạy (từ bước 2): dùng Δ và o thật của lệnh này, phần đã tiêu là số thật,
 * số bước còn lại lấy từ các lệnh trước cũng đã đi quá bước hiện tại.
 */
export function running(
  past: CommandRecord[],
  before: Forecast | null,
  steps: Step[],
  agentUSD: number,
  type?: WorkType,
  minGroup = MIN_GROUP,
  options?: { tokenOnly?: boolean },
): Forecast | null {
  const k = steps.length;
  if (k < 2) return null;
  const first = steps[0]!, last = steps[k - 1]!;
  const delta = Math.max(0, (last.context - first.context) / (k - 1));
  const o = steps.reduce((a, s) => a + s.output, 0) / k;
  const spentUSD = steps.reduce((a, s) => a + (s.usd ?? 0), 0) + agentUSD;
  const spentMix = emptyMix();
  const tokenOnly = options?.tokenOnly === true;
  for (const s of steps) {
    if (tokenOnly) {
      spentMix.read += s.usage.read;
      spentMix.write += s.usage.write5m + s.usage.write1h;
      spentMix.input += s.usage.input;
      spentMix.output += s.usage.output;
    } else {
      const m = mixOf(s.model, s.usage);
      for (const key of Object.keys(spentMix) as (keyof Mix)[]) spentMix[key] += m[key];
    }
  }
  const group = groupOf(past, type, minGroup);
  let further = group.list.filter((p) => p.n >= k);
  if (further.length < MIN_REMAINING) further = past.filter((p) => p.n >= k);
  const thin = further.length < MIN_ANY;
  const counts = further.map((p) => p.n);
  const at = (q: number, fallback: number) => (thin ? fallback : quantile(counts, q));
  const ttlMs = last.usage.write1h === 0 && last.usage.write5m > 0 ? 5 * 60 * 1000 : 3_600_000;
  const total = (n: number): Estimate | null => {
    const more = Math.max(0, n - k);
    const restRead = last.context * more + (delta * more * (more - 1)) / 2;
    const restNew = delta * more;
    const restOut = o * more;
    const rest = tokenOnly
      ? { usd: 0, mix: { read: restRead, write: 0, input: restNew, output: restOut } }
      : estimate(last.model, ttlMs, restRead, restNew, restOut);
    if (!rest) return null;
    const mix = emptyMix();
    for (const key of Object.keys(mix) as (keyof Mix)[]) mix[key] = spentMix[key] + rest.mix[key];
    return { usd: spentUSD + rest.usd, mix };
  };
  const lo = total(at(0.1, k)), hi = total(at(0.9, 3 * k));
  if (!lo || !hi) return null;
  const start: Start = before?.start ?? { c0: first.context, shared: 0, cold: false, newSession: false, model: first.model, ttlMs };
  return {
    status: thin || before?.status !== 'ok' ? 'thin' : 'ok',
    min: { usd: spentUSD, mix: spentMix },
    lo, hi, start, group: groupInfo(group), n: at(0.5, 2 * k), step: k,
  };
}
