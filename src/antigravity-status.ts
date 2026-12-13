// Quy đổi token → % hạn mức 5 giờ và thanh trạng thái 1 dòng cho Antigravity.
// 100% cục bộ, không gọi mạng; tái sử dụng trực tiếp lõi forecast.ts, alerts.ts, statusline.ts,
// variables.ts, signals.ts, percent.ts, backtest.ts, records.ts và messages.ts.
import { bigCommand } from './alerts.ts';
import { currentAgGroups, type AgQuotaSample } from './antigravity-quota.ts';
import { quantile } from './backtest.ts';
import { isBenchRecord } from './bench.ts';
import type { Config } from './config.ts';
import {
  groupOf,
  MIN_ALL,
  MIN_ANY,
  startStats,
  tuning,
  typical,
  WIDE,
  widening,
  type Widening,
} from './forecast.ts';
import { approx, percentSpan, toneOf, type Lang } from './messages.ts';
import { emptyMix, KINDS, MIN_WEIGHTS, nonNegativeFit, type Mix } from './percent.ts';
import { digests, type CommandRecord } from './records.ts';
import { languageOf } from './signals.ts';
import type { Level } from './statusline.ts';
import type { Report, TimelineTurn } from './types.ts';
import { PROVEN, queryNow, type Signal } from './variables.ts';

const SLACK_MS = 30_000;
const RESET_JITTER_SEC = 120;
const MIN_RISE = 1e-6;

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

export interface AgStatusOptions {
  /** Mã hội thoại hiện tại (từ hook `conversationId` hoặc `--conversation`). */
  conversationId?: string;
  /** Lời giao việc hiện tại (chỉ đọc trong bộ nhớ để trích mã `lang` qua `languageOf`). */
  prompt?: string;
  /** % hạn mức 5 giờ hiện tại của nhóm (dùng cho `queryNow`). */
  quotaUsed?: number;
  /** Bật true nếu muốn tính gộp cả dữ liệu bài test (mặc định loại bỏ). */
  includeBench?: boolean;
}

export interface AgForecast {
  status: 'ok' | 'thin';
  lo: number;
  hi: number;
  min: number;
  /** Ngữ cảnh nền C₀ đã dùng để dự báo. */
  c0: number;
  cold: boolean;
  /** Hệ số nới bất đối xứng `{ lo, hi }` từ `widening(ratios)`. */
  widening: Widening;
  /** Tín hiệu đã thu hẹp nhóm (ví dụ `['lang']`). */
  signals: Signal[];
  conversion: AgConversion;
  /** Số lệnh trong nhóm dùng để dự báo. */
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
    if (s.bench) continue;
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

/**
 * Độ phân tán không nhìn trước tương lai (đồng bộ với `errorRatios` của `forecast.ts`):
 * mỗi lệnh cũ so với công thức dùng mức giữa của các lệnh đứng TRƯỚC nó trong nhóm.
 */
function agErrorRatios(list: CommandRecord[], shared: number, conversion: AgConversion): number[] {
  const sorted = [...list].sort((a, b) => a.start.localeCompare(b.start));
  const ns: number[] = [], deltas: number[] = [], os: number[] = [], ratios: number[] = [];
  for (const p of sorted) {
    if (ns.length >= MIN_ANY) {
      const f = agToPercent(
        conversion,
        formulaMix(p.c0, Math.min(shared, p.c0), p.cold, middleOf(ns), Math.max(0, middleOf(deltas)), middleOf(os)),
      );
      const actual = agToPercent(conversion, recordMix(p));
      if (f !== null && f > 0 && actual !== null && actual > 0) ratios.push(actual / f);
    }
    insertSorted(ns, p.n);
    insertSorted(os, p.o);
    if (p.delta !== null) insertSorted(deltas, p.delta);
  }
  return ratios;
}

/**
 * Dự báo khoảng % hạn mức 5 giờ của lệnh kế tiếp cho một nhóm mô hình Antigravity.
 * Đồng bộ hoàn toàn với `hooks.ts` + `forecast.ts`:
 * - Khi có `conversationId`: lấy `C₀` từ đúng hội thoại đó; hội thoại mới dùng `startStats` (không lấy của hội thoại khác).
 * - Khi không có `conversationId`: fallback lấy hội thoại mới nhất trong nhóm.
 * - Khi có `prompt`: rút `lang` qua `languageOf` → `queryNow` → `groupOf(..., PROVEN)`.
 * - Áp dụng `agErrorRatios` + `WIDE` + `widening(ratios)` đúng như `forecast.ts`.
 */
export function forecastAgNext(
  report: Report,
  groupName: string,
  conversion: AgConversion,
  now: Date,
  minGroup = 20,
  options: AgStatusOptions = {},
): AgForecast | null {
  if (conversion.method === 'none') return null;
  const past = digests(report)
    .flatMap((d) => d.records)
    .filter((r) => modelGroupName(r.model) === groupName && !r.interrupted && (options.includeBench || !isBenchRecord(r)))
    .sort((a, b) => a.start.localeCompare(b.start));
  if (!past.length) return null;

  const stats = startStats(past);
  let own: CommandRecord[];
  if (options.conversationId) {
    own = past.filter((r) => r.session === options.conversationId);
  } else {
    const latest = past.reduce<CommandRecord>((a, b) => (b.lastStep > a.lastStep ? b : a), past[0]!);
    own = past.filter((r) => r.session === latest.session);
  }
  const last = own[own.length - 1];
  const c0 = last ? last.endContext : stats.context;
  if (!(c0 > 0)) return null;
  const cold = !last || !Number.isFinite(Date.parse(last.lastStep)) || now.getTime() - Date.parse(last.lastStep) > last.ttlMs;
  const shared = Math.min(stats.read, c0);

  const lang = options.prompt ? languageOf(options.prompt) : undefined;
  const query = queryNow(own, now.toISOString(), {
    ...(lang && { lang }),
    ...(options.quotaUsed !== undefined && { quota: options.quotaUsed }),
  });
  const group = groupOf(past, undefined, minGroup, query, PROVEN);
  if (!group.list.length) return null;

  const t = typical(group.list);
  const minPct = agToPercent(conversion, formulaMix(c0, shared, cold, 1, 0, 0));
  const centerPct = agToPercent(conversion, formulaMix(c0, shared, cold, t.n, t.delta, t.o));
  if (minPct === null || centerPct === null || !(centerPct > 0)) return null;

  const ratios = agErrorRatios(group.list, stats.read, conversion);
  const thin = past.length < MIN_ALL || ratios.length < minGroup - MIN_ANY;
  let loR = ratios.length ? quantile(ratios, 0.1) : WIDE.lo;
  let hiR = ratios.length ? quantile(ratios, 0.9) : WIDE.hi;
  if (thin) {
    loR = Math.min(loR || WIDE.lo, WIDE.lo);
    hiR = Math.max(hiR || WIDE.hi, WIDE.hi);
  }
  const k = thin || !tuning.calibrate ? { lo: 1, hi: 1 } : widening(ratios);
  loR /= k.lo;
  hiR *= k.hi;

  const lo = Math.max(minPct, centerPct * loR);
  const hi = Math.max(lo, centerPct * hiR);
  return {
    status: thin ? 'thin' : 'ok',
    lo,
    hi,
    min: minPct,
    c0,
    cold,
    widening: k,
    signals: group.signals,
    conversion,
    commands: group.list.length,
  };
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

/** Dấu trung thực khớp `marksOf` của `src/statusline.ts`. */
function agMarksOf(lang: Lang, fc: AgForecast): string {
  const vi = lang === 'vi';
  const marks = [
    fc.status !== 'ok' && (vi ? 'ít dữ liệu' : 'little data'),
    fc.conversion.method === 'rough' && (vi ? 'thô' : 'rough'),
  ].filter(Boolean).join(', ');
  return marks ? ` (${marks})` : '';
}

const localClock = (resetsAt: number) => new Date(resetsAt * 1000).toLocaleString('sv-SE').slice(11, 16);
const PIPE_HINT = 'agy usage --json | node src/cli.ts log-quota --provider antigravity';

const LEVEL_RANK: Record<Level, number> = { normal: 0, warn: 1, alert: 2 };

export interface AgStatusResult {
  line: string;
  level: Level;
  warn: boolean;
}

/**
 * Thanh trạng thái 1 dòng cho Antigravity, đồng bộ chuẩn `statusline.ts` + `alerts.ts`:
 * - Ẩn nhóm đang ở 0% (nếu tất cả đều 0% thì hiện 1 dòng gọn).
 * - Đủ dữ liệu quy đổi: `Gemini: [⚠ ]5h X% (đặt lại HH:MM) · tuần Y% · [⚠ ]lệnh tới ~a–b% · còn lại sau đó ~c–d%[ (ít dữ liệu, thô)]`
 * - Chưa đủ mốc: `Gemini: [⚠ ]5h X% (đặt lại HH:MM) · tuần Y% · (cần thêm mốc % để dự báo lệnh tới)`
 * - Ngưỡng khớp `config.ts` & `alerts.ts`: pin yếu `left <= 20%` (`warn`) / `left <= 10%` (`alert`);
 *   lệnh lớn nghiêm ngặt `hi > 0.25 * left` (`warn`) / `hi > left` (`alert`).
 * - Đặt `⚠` sát từng mục bị cảnh báo (`⚠ 5h ...`, `⚠ lệnh tới ...`).
 */
export function agStatusLineFull(
  samples: AgQuotaSample[],
  report: Report | null,
  config: Config,
  now: Date,
  options: AgStatusOptions = {},
): AgStatusResult {
  const lang = config.ngon_ngu;
  const vi = lang === 'vi';
  const groups = currentAgGroups(samples, now);
  if (!samples.length || !groups.length) {
    return {
      line: vi
        ? `Antigravity: chưa có số hạn mức (pipe: ${PIPE_HINT})`
        : `Antigravity: no quota data yet (pipe: ${PIPE_HINT})`,
      level: 'normal',
      warn: false,
    };
  }

  const active = groups.filter((g) => (g.fiveHour?.used ?? 0) > 0 || (g.weekly?.used ?? 0) > 0);
  if (!active.length) {
    return {
      line: vi
        ? 'Antigravity: tất cả nhóm 0% (5h & tuần còn 100%)'
        : 'Antigravity: all groups 0% (5h & weekly 100% left)',
      level: 'normal',
      warn: false,
    };
  }

  let overall: Level = 'normal';

  const rendered = active.map((g) => {
    const label = shortGroupName(g.name);
    const segs: string[] = [];
    const used5h = g.fiveHour?.used;
    const left5h = used5h === undefined ? undefined : Math.max(0, 100 - used5h);
    const tone = left5h === undefined ? 'calm' : toneOf(config.muc_pin, left5h);

    if (g.fiveHour) {
      const reset = g.fiveHour.resetsAt !== undefined
        ? ` (${vi ? 'đặt lại' : 'resets'} ${localClock(g.fiveHour.resetsAt)})`
        : '';
      segs.push(`${tone !== 'calm' ? '⚠ ' : ''}5h ${formatPct(g.fiveHour.used, lang)}${reset}`);
    }
    if (g.weekly) {
      segs.push(`${vi ? 'tuần' : 'week'} ${formatPct(g.weekly.used, lang)}`);
    }

    const conversion = report ? learnAgConversion(agIntervals(samples, report.timeline, g.name)) : { method: 'none' as const, points: 0 };
    const fc = report
      ? forecastAgNext(report, g.name, conversion, now, config.nhom_toi_thieu, { ...options, ...(used5h !== undefined && { quotaUsed: used5h }) })
      : null;

    const big = fc ? bigCommand(config, fc.hi, used5h) : null;
    const groupLevel: Level = big?.over || tone === 'critical' ? 'alert' : big || tone === 'low' ? 'warn' : 'normal';
    if (LEVEL_RANK[groupLevel] > LEVEL_RANK[overall]) overall = groupLevel;

    if (fc) {
      const span = approx(percentSpan(lang, fc.lo, fc.hi));
      const marks = agMarksOf(lang, fc);
      const nextPart = `${big ? '⚠ ' : ''}${vi ? 'lệnh tới' : 'next'} ${span}`;
      if (left5h !== undefined) {
        const after = approx(afterSpan(lang, left5h, fc.lo, fc.hi));
        segs.push(`${nextPart} · ${vi ? 'còn lại sau đó' : 'left after'} ${after}${marks}`);
      } else {
        segs.push(`${nextPart}${marks}`);
      }
    } else {
      segs.push(vi ? '(cần thêm mốc % để dự báo lệnh tới)' : '(need more % samples to forecast next task)');
    }

    return `${label}: ${segs.join(' · ')}`;
  });

  return { line: rendered.join(' | '), level: overall, warn: overall !== 'normal' };
}
