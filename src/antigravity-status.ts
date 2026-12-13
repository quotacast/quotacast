// Quy đổi token → % hạn mức 5 giờ và thanh trạng thái 1 dòng cho Antigravity.
// 100% cục bộ, không gọi mạng; tái sử dụng lõi percent.ts, forecast.ts, backtest.ts, records.ts, messages.ts.
import { currentAgGroups, type AgQuotaSample } from './antigravity-quota.ts';
import { median, quantile } from './backtest.ts';
import type { Config } from './config.ts';
import { MIN_ALL, MIN_ANY, startStats, typical } from './forecast.ts';
import { approx, percentSpan, type Lang } from './messages.ts';
import { emptyMix, KINDS, MIN_WEIGHTS, nonNegativeFit, type Mix } from './percent.ts';
import { digests, type CommandRecord } from './records.ts';
import type { Report, TimelineTurn } from './types.ts';

const SLACK_MS = 30_000;
const RESET_JITTER_SEC = 120;
const MIN_RISE = 1e-6;
const WIDE = { lo: 0.25, hi: 6 };

/** Ánh xạ tên mô hình trong transcript.jsonl sang tên nhóm hạn mức trong `agy usage --json`. */
export function modelGroupName(model: string): string {
  if (/^(?:gemini|orchestrator)\b/i.test(model)) return 'Gemini Models';
  if (/^(?:claude|gpt|o[134]|chatgpt)\b/i.test(model)) return 'Claude and GPT models';
  return '';
}

/** Tên nhóm ngắn gọn cho thanh trạng thái 1 dòng. */
export function shortGroupName(groupName: string): string {
  if (groupName === 'Gemini Models') return 'Gemini';
  if (groupName === 'Claude and GPT models') return 'Claude/GPT';
  return groupName;
}

export interface AgInterval {
  resetsAt: number;
  from: number;
  to: number;
  /** Mức tăng % hạn mức 5 giờ (giữ nguyên độ chính xác số thực từ remaining_fraction). */
  rise: number;
  /** 4 loại token giữ riêng (không quy đổi qua USD để chạy được cả với mô hình chưa có giá). */
  mix: Mix;
  tokens: number;
  /** % tăng mà không có lượt chạy cục bộ nào thuộc nhóm mô hình này trong khoảng. */
  external: boolean;
  /** Dùng được để học quy đổi token → %. */
  clean: boolean;
}

export type AgConversion =
  | { method: 'weights'; points: number; weights: Mix }
  | { method: 'rough'; points: number; perMillionTokens: number }
  | { method: 'none'; points: number };

export interface AgForecast {
  status: 'ok' | 'thin';
  lo: number;
  hi: number;
  min: number;
  conversion: AgConversion;
  commands: number;
}

const mixTokens = (m: Mix) => m.read + m.write + m.input + m.output;

const recordMix = (r: CommandRecord): Mix => ({
  read: r.usage.read,
  write: r.usage.write5m + r.usage.write1h,
  input: r.usage.input,
  output: r.usage.output,
});

/**
 * Ghép các cặp mốc % liên tiếp trong CÙNG cửa sổ 5 giờ của một nhóm mô hình với
 * các lượt token phát sinh trong `transcript.jsonl` nằm giữa hai mốc thời gian đó.
 */
export function agIntervals(samples: AgQuotaSample[], turns: TimelineTurn[], groupName: string): AgInterval[] {
  const points: { at: number; used: number; resetsAt: number }[] = [];
  for (const s of samples) {
    const at = Date.parse(s.time);
    if (!Number.isFinite(at)) continue;
    const b = s.groups.find((g) => g.name === groupName)?.fiveHour;
    if (!b || b.resetsAt === undefined) continue;
    points.push({ at, used: b.used, resetsAt: b.resetsAt });
  }
  if (points.length < 2) return [];

  // Gom các mốc thuộc cùng cửa sổ 5h (chịu sai lệch nhẹ <= 120 giây của reset_time).
  points.sort((a, b) => a.resetsAt - b.resetsAt || a.at - b.at);
  const windows: { resetsAt: number; list: typeof points }[] = [];
  for (const p of points) {
    const last = windows[windows.length - 1];
    if (last && Math.abs(p.resetsAt - last.resetsAt) <= RESET_JITTER_SEC) {
      last.list.push(p);
    } else {
      windows.push({ resetsAt: p.resetsAt, list: [p] });
    }
  }

  const groupTurns = turns
    .filter((t) => modelGroupName(t.model) === groupName)
    .map((t) => ({ t, at: Date.parse(t.time) }))
    .filter((x) => Number.isFinite(x.at))
    .sort((a, b) => a.at - b.at);

  const result: AgInterval[] = [];
  for (const w of windows) {
    const list = w.list.sort((a, b) => a.at - b.at);
    let prev = list[0]!;
    for (let i = 1; i < list.length; i++) {
      const curr = list[i]!;
      if (curr.at <= prev.at) continue;
      const rise = curr.used - prev.used;
      if (rise <= MIN_RISE) {
        if (curr.used > prev.used) prev = curr;
        continue;
      }
      const inside = groupTurns.filter((x) => x.at > prev.at && x.at <= curr.at);
      const external = !groupTurns.some((x) => x.at > prev.at - SLACK_MS && x.at <= curr.at);
      const mix = emptyMix();
      for (const { t } of inside) {
        mix.read += t.usage.read;
        mix.write += t.usage.write5m + t.usage.write1h;
        mix.input += t.usage.input;
        mix.output += t.usage.output;
      }
      const tokens = mixTokens(mix);
      result.push({
        resetsAt: w.resetsAt,
        from: prev.at,
        to: curr.at,
        rise,
        mix,
        tokens,
        external,
        clean: !external && tokens > 0,
      });
      prev = curr;
    }
  }
  return result.sort((a, b) => a.from - b.from);
}

/**
 * Học quy đổi token → % hạn mức 5 giờ:
 * - 0 khoảng sạch: `none` (không tự đoán).
 * - 1..29 khoảng sạch: `rough` (nhờ `remaining_fraction` là số thực chính xác cao).
 * - ≥ 30 khoảng sạch: `weights` (hồi quy không âm `nonNegativeFit` cho riêng 4 loại token).
 */
export function learnAgConversion(list: AgInterval[]): AgConversion {
  const clean = list.filter((i) => i.clean && i.tokens > 0 && i.rise > MIN_RISE);
  if (clean.length >= MIN_WEIGHTS) {
    const w = nonNegativeFit(
      clean.map((i) => KINDS.map((k) => i.mix[k] / 1e6)),
      clean.map((i) => i.rise),
    );
    if (w.some((v) => v > 0)) {
      return {
        method: 'weights',
        points: clean.length,
        weights: { read: w[0]!, write: w[1]!, input: w[2]!, output: w[3]! },
      };
    }
  }
  const totalTokens = clean.reduce((a, i) => a + i.tokens, 0);
  const totalRise = clean.reduce((a, i) => a + i.rise, 0);
  if (clean.length >= 1 && totalTokens > 0 && totalRise > MIN_RISE) {
    return { method: 'rough', points: clean.length, perMillionTokens: totalRise / (totalTokens / 1e6) };
  }
  return { method: 'none', points: clean.length };
}

export function agToPercent(c: AgConversion, mix: Mix): number | null {
  if (c.method === 'weights') return KINDS.reduce((a, k) => a + (c.weights[k] * mix[k]) / 1e6, 0);
  if (c.method === 'rough') return (c.perMillionTokens * mixTokens(mix)) / 1e6;
  return null;
}

/** Công thức mục 1 (docs/phuong-phap.md) viết theo 4 loại token riêng cho Antigravity. */
function formulaMix(c0: number, shared: number, cold: boolean, n: number, delta: number, o: number): Mix {
  const rewritten = cold ? Math.max(0, c0 - shared) : 0;
  const totalContext = c0 * n + (delta * n * (n - 1)) / 2;
  return {
    read: Math.max(0, totalContext - rewritten),
    write: 0,
    input: n * delta + rewritten,
    output: n * o,
  };
}

function insertSorted(sorted: number[], v: number) {
  let lo = 0, hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid]! < v) lo = mid + 1;
    else hi = mid;
  }
  sorted.splice(lo, 0, v);
}
const middleOf = (s: number[]) => (s.length ? (s[(s.length - 1) >> 1]! + s[s.length >> 1]!) / 2 : 0);

/** Dự báo khoảng % hạn mức 5 giờ của lệnh kế tiếp cho một nhóm mô hình Antigravity. */
export function forecastAgNext(report: Report, groupName: string, conversion: AgConversion, now: Date): AgForecast | null {
  if (conversion.method === 'none') return null;
  const records = digests(report)
    .flatMap((d) => d.records)
    .filter((r) => modelGroupName(r.model) === groupName && !r.interrupted)
    .sort((a, b) => a.start.localeCompare(b.start));
  if (!records.length) return null;

  const stats = startStats(records);
  const last = records.reduce<CommandRecord>((a, b) => (b.lastStep > a.lastStep ? b : a), records[0]!);
  const warm = Number.isFinite(Date.parse(last.lastStep)) && now.getTime() - Date.parse(last.lastStep) <= last.ttlMs;
  const c0 = warm ? last.endContext : (stats.context || last.c0);
  if (!(c0 > 0)) return null;
  const cold = !warm;
  const shared = Math.min(stats.read, c0);

  const t = typical(records);
  const minPct = agToPercent(conversion, formulaMix(c0, shared, cold, 1, 0, 0));
  const centerPct = agToPercent(conversion, formulaMix(c0, shared, cold, t.n, t.delta, t.o));
  if (minPct === null || centerPct === null || !(centerPct > 0)) return null;

  // Tỷ số sai số không nhìn trước tương lai (mỗi lệnh chỉ so với các lệnh đứng trước nó).
  const ns: number[] = [], deltas: number[] = [], os: number[] = [], ratios: number[] = [];
  for (const p of records) {
    if (ns.length >= MIN_ANY) {
      const f = agToPercent(
        conversion,
        formulaMix(p.c0, Math.min(stats.read, p.c0), p.cold, middleOf(ns), Math.max(0, middleOf(deltas)), middleOf(os)),
      );
      const actual = agToPercent(conversion, recordMix(p));
      if (f !== null && f > 0 && actual !== null && actual > 0) ratios.push(actual / f);
    }
    insertSorted(ns, p.n);
    insertSorted(os, p.o);
    if (p.delta !== null) insertSorted(deltas, p.delta);
  }

  const thin = records.length < MIN_ALL || ratios.length < 15;
  let loR = ratios.length ? quantile(ratios, 0.1) : WIDE.lo;
  let hiR = ratios.length ? quantile(ratios, 0.9) : WIDE.hi;
  if (thin) {
    loR = Math.min(loR || WIDE.lo, WIDE.lo);
    hiR = Math.max(hiR || WIDE.hi, WIDE.hi);
  }
  const lo = Math.max(minPct, centerPct * loR);
  const hi = Math.max(lo, centerPct * hiR);
  return { status: thin ? 'thin' : 'ok', lo, hi, min: minPct, conversion, commands: records.length };
}

function formatPct(v: number, lang: Lang): string {
  const clamped = Math.max(0, Math.min(100, v));
  let rounded: number;
  if (clamped === 0 || clamped === 100) rounded = clamped;
  else if (clamped < 0.1) rounded = Math.round(clamped * 100) / 100;
  else rounded = Math.round(clamped * 10) / 10;
  const text = String(rounded);
  return `${lang === 'vi' ? text.replace('.', ',') : text}%`;
}

function afterSpan(lang: Lang, left: number, lo: number, hi: number): string {
  const val = (v: number) => {
    if (v <= 0) return '0';
    if (v < 0.1) return lang === 'vi' ? 'dưới 0,1' : 'under 0.1';
    const d = v < 10 ? 1 : 0;
    const s = v.toFixed(d);
    return lang === 'vi' ? s.replace('.', ',') : s;
  };
  const a = val(left - hi);
  const b = val(left - lo);
  return `${a === b ? a : `${a}–${b}`}%`;
}

const localClock = (resetsAt: number) => new Date(resetsAt * 1000).toLocaleString('sv-SE').slice(11, 16);
const PIPE_HINT = 'agy usage --json | node src/cli.ts log-quota --provider antigravity';

export interface AgStatusResult {
  line: string;
  warn: boolean;
}

/**
 * Thanh trạng thái 1 dòng cho Antigravity:
 * - Ẩn nhóm đang ở 0% (nếu tất cả đều 0% thì hiện 1 dòng gọn).
 * - Đủ dữ liệu quy đổi: `Gemini: 5h X% (đặt lại HH:MM) · tuần Y% · lệnh tới ~a–b% · còn lại ~c–d%`
 * - Chưa đủ mốc: `Gemini: 5h X% (đặt lại HH:MM) · tuần Y% · (cần thêm mốc % để dự báo lệnh tới)`
 * - Tự gắn `⚠` ở đầu dòng nếu 5h còn ≤ 20% hoặc lệnh tới dự kiến ngốn ≥ 25% phần còn lại.
 */
export function agStatusLineFull(
  samples: AgQuotaSample[],
  report: Report | null,
  config: Config,
  now: Date,
): AgStatusResult {
  const lang = config.ngon_ngu;
  const vi = lang === 'vi';
  const groups = currentAgGroups(samples, now);
  if (!samples.length || !groups.length) {
    return {
      line: vi
        ? `Antigravity: chưa có số hạn mức (pipe: ${PIPE_HINT})`
        : `Antigravity: no quota data yet (pipe: ${PIPE_HINT})`,
      warn: false,
    };
  }

  const active = groups.filter((g) => (g.fiveHour?.used ?? 0) > 0 || (g.weekly?.used ?? 0) > 0);
  if (!active.length) {
    return {
      line: vi
        ? 'Antigravity: tất cả nhóm 0% (5h & tuần còn 100%)'
        : 'Antigravity: all groups 0% (5h & weekly 100% left)',
      warn: false,
    };
  }

  const lowThreshold = config.muc_pin.length ? Math.max(...config.muc_pin) : 20;
  const bigShare = config.nguong_lenh_lon;
  let warn = false;

  const rendered = active.map((g) => {
    const label = shortGroupName(g.name);
    const segs: string[] = [];
    const left5h = g.fiveHour ? Math.max(0, 100 - g.fiveHour.used) : undefined;

    if (g.fiveHour) {
      const reset = g.fiveHour.resetsAt !== undefined
        ? ` (${vi ? 'đặt lại' : 'resets'} ${localClock(g.fiveHour.resetsAt)})`
        : '';
      segs.push(`5h ${formatPct(g.fiveHour.used, lang)}${reset}`);
      if (left5h! <= lowThreshold) warn = true;
    }
    if (g.weekly) {
      segs.push(`${vi ? 'tuần' : 'week'} ${formatPct(g.weekly.used, lang)}`);
    }

    const conversion = report ? learnAgConversion(agIntervals(samples, report.timeline, g.name)) : { method: 'none' as const, points: 0 };
    const fc = report ? forecastAgNext(report, g.name, conversion, now) : null;

    if (fc) {
      const span = approx(percentSpan(lang, fc.lo, fc.hi));
      segs.push(`${vi ? 'lệnh tới' : 'next'} ${span}`);
      if (left5h !== undefined) {
        const after = approx(afterSpan(lang, left5h, fc.lo, fc.hi));
        segs.push(`${vi ? 'còn lại' : 'left'} ${after}`);
        if (fc.hi >= bigShare * left5h || fc.hi > left5h) warn = true;
      }
    } else {
      segs.push(vi ? '(cần thêm mốc % để dự báo lệnh tới)' : '(need more % samples to forecast next task)');
    }

    return `${label}: ${segs.join(' · ')}`;
  });

  const body = rendered.join(' | ');
  return { line: warn ? `⚠ ${body}` : body, warn };
}
