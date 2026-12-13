// % hạn mức 5 giờ: chia phần tăng cho các lệnh, phát hiện dùng ở ngoài, học trọng số cho từng loại token.
// Chỉ làm việc với con số. Phương pháp: docs/phuong-phap.md.
import type { Sample } from './limits.ts';
import { priceOf } from './pricing.ts';
import type { TimelineTurn, Usage } from './types.ts';

/** Cần chừng này khoảng sạch mới tính được một hệ số chung %/USD (gọi là ước lượng thô). */
export const MIN_ROUGH = 5;
/** Cần chừng này khoảng sạch mới học riêng trọng số cho 4 loại token. */
export const MIN_WEIGHTS = 30;
// Lượt trả lời được ghi vào log và vào thanh trạng thái lệch nhau một chút.
const SLACK_MS = 30_000;
// Nghỉ lâu hơn mức này trước lượt đầu của khoảng thì không biết phần tăng có từ đâu: không dùng để học.
const MAX_IDLE_MS = 10 * 60 * 1000;
const WINDOW_MS = 5 * 60 * 60 * 1000;
const BASE_MODEL = 'claude-sonnet-5-5';

/** Token của 4 loại, đã quy về cùng "cỡ" mô hình (theo giá đầu vào so với Sonnet 5.5). */
export interface Mix { read: number; write: number; input: number; output: number }
export const KINDS = ['read', 'write', 'input', 'output'] as const;

export const emptyMix = (): Mix => ({ read: 0, write: 0, input: 0, output: 0 });

export function mixOf(model: string, u: Usage): Mix {
  const scale = (priceOf(model)?.input ?? priceOf(BASE_MODEL)!.input) / priceOf(BASE_MODEL)!.input;
  return { read: u.read * scale, write: (u.write5m + u.write1h) * scale, input: u.input * scale, output: u.output * scale };
}

export const tokensOf = (u: Usage) => u.input + u.output + u.read + u.write5m + u.write1h;

export interface Interval {
  resetsAt: number;
  from: number;
  to: number;
  /** % tăng trong khoảng. */
  rise: number;
  usd: number;
  mix: Mix;
  /** % tăng mà không có hoạt động Claude Code nào: dùng ở ngoài. */
  external: boolean;
  /** Dùng được để học hệ số. */
  clean: boolean;
}

export interface CommandSpan { id: string; start: string; end: string; interrupted: boolean }

export interface CommandQuota {
  /** % được chia cho lệnh, theo tỷ lệ token trong từng khoảng. */
  percent: number;
  /** Tỷ lệ token của lệnh nằm trong các khoảng đo được. */
  covered: number;
  before?: number;
  after?: number;
  /** Có phần dùng ở ngoài chen vào lúc lệnh đang chạy: "lẫn". */
  mixed: boolean;
}

/** Các khoảng giữa hai lần ghi % liên tiếp trong cùng cửa sổ (khoảng đầu tính từ lúc cửa sổ mở, % = 0). */
export function intervals(samples: Sample[], turns: TimelineTurn[], interrupted: Set<string> = new Set()): Interval[] {
  const windows = new Map<number, { at: number; used: number }[]>();
  for (const s of samples) {
    const w = s.fiveHour;
    if (!w) continue;
    const list = windows.get(w.resetsAt) ?? [];
    list.push({ at: Date.parse(s.time), used: w.used });
    windows.set(w.resetsAt, list);
  }
  const timed = turns.map((t) => ({ t, at: Date.parse(t.time) })).sort((a, b) => a.at - b.at);
  const result: Interval[] = [];
  for (const [resetsAt, list] of [...windows].sort((a, b) => a[0] - b[0])) {
    let previous = { at: resetsAt * 1000 - WINDOW_MS, used: 0 };
    let first = true;
    for (const s of list.sort((a, b) => a.at - b.at)) {
      if (s.used <= previous.used) continue;
      const inside = timed.filter((x) => x.at > previous.at && x.at <= s.at);
      const external = !timed.some((x) => x.at > previous.at - SLACK_MS && x.at <= s.at);
      const mix = emptyMix();
      for (const { t } of inside) {
        const m = mixOf(t.model, t.usage);
        for (const k of KINDS) mix[k] += m[k];
      }
      result.push({
        resetsAt, from: previous.at, to: s.at, rise: s.used - previous.used, mix, external,
        usd: inside.reduce((a, x) => a + x.t.usd, 0),
        clean: !first && !external && inside.length > 0 && inside[0]!.at - previous.at <= MAX_IDLE_MS &&
          !inside.some((x) => interrupted.has(x.t.commandId)),
      });
      previous = s;
      first = false;
    }
  }
  return result;
}

export function commandQuotas(samples: Sample[], turns: TimelineTurn[], commands: CommandSpan[]): Map<string, CommandQuota> {
  const list = intervals(samples, turns);
  const quotas = new Map<string, CommandQuota>();
  const total = new Map<string, number>(), covered = new Map<string, number>(), percent = new Map<string, number>();
  const bump = (map: Map<string, number>, key: string, v: number) => map.set(key, (map.get(key) ?? 0) + v);
  const timed = turns.map((t) => ({ id: t.commandId, at: Date.parse(t.time), tokens: tokensOf(t.usage) }));
  for (const t of timed) bump(total, t.id, t.tokens);
  for (const i of list) {
    const inside = timed.filter((t) => t.at > i.from && t.at <= i.to);
    const sum = inside.reduce((a, t) => a + t.tokens, 0);
    if (!sum) continue;
    for (const t of inside) {
      bump(percent, t.id, (i.rise * t.tokens) / sum);
      bump(covered, t.id, t.tokens);
    }
  }
  const points = samples.flatMap((s) => (s.fiveHour ? [{ at: Date.parse(s.time), ...s.fiveHour }] : [])).sort((a, b) => a.at - b.at);
  for (const c of commands) {
    const start = Date.parse(c.start), end = Date.parse(c.end);
    const before = points.filter((p) => p.at <= start && p.resetsAt * 1000 > start).pop();
    const after = points.find((p) => p.at >= end && p.resetsAt * 1000 - WINDOW_MS <= end);
    quotas.set(c.id, {
      percent: percent.get(c.id) ?? 0,
      covered: total.get(c.id) ? (covered.get(c.id) ?? 0) / total.get(c.id)! : 0,
      ...(before && { before: before.used }),
      ...(after && { after: after.used }),
      mixed: list.some((i) => i.external && i.from < end && i.to > start),
    });
  }
  return quotas;
}

/** Hồi quy bình phương tối thiểu với trọng số không âm (hạ tọa độ). */
export function nonNegativeFit(x: number[][], y: number[]): number[] {
  const k = x[0]?.length ?? 0;
  const w = new Array<number>(k).fill(0);
  const left = [...y];
  for (let pass = 0; pass < 2000; pass++) {
    for (let j = 0; j < k; j++) {
      let top = 0, bottom = 0;
      for (let i = 0; i < x.length; i++) { top += x[i]![j]! * left[i]!; bottom += x[i]![j]! ** 2; }
      if (!bottom) continue;
      const next = Math.max(0, w[j]! + top / bottom);
      for (let i = 0; i < x.length; i++) left[i]! -= (next - w[j]!) * x[i]![j]!;
      w[j] = next;
    }
  }
  return w;
}

export type Conversion =
  | { method: 'weights'; points: number; weights: Mix }
  | { method: 'rough'; points: number; perUSD: number }
  | { method: 'none'; points: number };

/** Chọn cách quy đổi theo số điểm sạch đang có. Không đủ thì nói không đủ. */
export function learnConversion(list: Interval[]): Conversion {
  const clean = list.filter((i) => i.clean);
  if (clean.length >= MIN_WEIGHTS) {
    // Đơn vị triệu token.
    const w = nonNegativeFit(clean.map((i) => KINDS.map((k) => i.mix[k] / 1e6)), clean.map((i) => i.rise));
    if (w.some((v) => v > 0)) return { method: 'weights', points: clean.length, weights: { read: w[0]!, write: w[1]!, input: w[2]!, output: w[3]! } };
  }
  const usd = clean.reduce((a, i) => a + i.usd, 0);
  if (clean.length >= MIN_ROUGH && usd > 0) return { method: 'rough', points: clean.length, perUSD: clean.reduce((a, i) => a + i.rise, 0) / usd };
  return { method: 'none', points: clean.length };
}

/** % hạn mức của một khối lượng công việc, hoặc null nếu chưa đủ dữ liệu quy đổi. */
export function toPercent(c: Conversion, usd: number, mix: Mix): number | null {
  if (c.method === 'weights') return KINDS.reduce((a, k) => a + (c.weights[k] * mix[k]) / 1e6, 0);
  return c.method === 'rough' ? c.perUSD * usd : null;
}
