// Tốc độ tiêu thụ (burn rate) theo token và USD quy đổi.
// Tái sử dụng lõi hiện có: digests (records.ts), typical/startStats (forecast.ts), median/quantile (backtest.ts), tokensOf (percent.ts).
import { median, quantile } from './backtest.ts';
import { startStats, typical } from './forecast.ts';
import { short, table } from './format.ts';
import { tokensOf } from './percent.ts';
import { digests } from './records.ts';
import type { Project, Report, Totals } from './types.ts';

const ANSI = /\u001b(?:\[[0-9;?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\))|[\x00-\x1f\x7f-\x9f]/g;
const clean = (s: string) => s.replace(ANSI, '');
const dec = (v: number, digits = 1) => v.toFixed(digits).replace('.', ',');
const exact = (n: number) => n.toLocaleString('vi-VN');
const when = (iso: string) => (iso ? new Date(iso).toLocaleString('sv-SE').slice(0, 16) : '-');
const localDay = (iso: string) => {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? new Date(ms).toLocaleDateString('sv-SE') : '';
};

function money(t: Totals, divide = 1): string {
  if (t.turns > 0 && t.unpricedTurns === t.turns) return '?';
  return `${(t.usd / divide).toFixed(2).replace('.', ',')}${t.unpricedTurns ? '+' : ''}`;
}

export interface Quantiles { p10: number; p50: number; p90: number }

export interface BurnRate {
  totalTokens: number;
  input: number;
  output: number;
  write: number;
  read: number;
  cacheHitRate: number | null;
  activeDays: number;
  tokensPerDay: number;
  usdPerDay: number | null;
  usdPartial: boolean;
  activeMinutes: number;
  timedTokens: number;
  tokensPerMin: number | null;
  usdPerMin: number | null;
  commands: number;
  tokensPerCommand: Quantiles | null;
  usdPerCommand: Quantiles | null;
  typical: { c0: number; n: number; delta: number; o: number } | null;
  unpricedModels: string[];
}

function activeDaysOf(report: Report): number {
  const days = new Set<string>();
  for (const p of report.projects) {
    for (const c of p.commands) {
      for (const s of c.steps) {
        const d = localDay(s.time);
        if (d) days.add(d);
      }
      if (!c.steps.length) {
        const d = localDay(c.start);
        if (d) days.add(d);
      }
    }
    if (p.last) {
      const d = localDay(p.last);
      if (d) days.add(d);
    }
  }
  return days.size || Math.max(1, ...report.projects.map((p) => p.activeDays));
}

export function burnSummary(report: Report): BurnRate {
  const records = digests(report).flatMap((d) => d.records);
  const t = report.totals;
  const totalTokens = tokensOf(t);
  const write = t.write5m + t.write1h;
  const promptTokens = t.input + write + t.read;
  const cacheHitRate = promptTokens > 0 ? t.read / promptTokens : null;

  const activeDays = report.totals.turns > 0 ? activeDaysOf(report) : 0;
  const hasPriced = t.turns > 0 && t.unpricedTurns < t.turns;
  const usdPartial = hasPriced && t.unpricedTurns > 0;
  const tokensPerDay = activeDays > 0 ? totalTokens / activeDays : 0;
  const usdPerDay = activeDays > 0 && hasPriced ? t.usd / activeDays : null;

  let activeMs = 0;
  let timedTokens = 0;
  let timedUsd = 0;
  let timedPriced = false;
  for (const r of records) {
    const ms = r.facts?.durationMs ?? 0;
    if (ms <= 0) continue;
    activeMs += ms;
    timedTokens += tokensOf(r.usage);
    if (!r.unpriced) {
      timedUsd += r.usd;
      timedPriced = true;
    }
  }
  const activeMinutes = activeMs / 60_000;
  const tokensPerMin = activeMinutes > 0 ? timedTokens / activeMinutes : null;
  const usdPerMin = activeMinutes > 0 && timedPriced ? timedUsd / activeMinutes : null;

  const cmdTokens = records.map((r) => tokensOf(r.usage));
  const tokensPerCommand: Quantiles | null = cmdTokens.length
    ? { p10: quantile(cmdTokens, 0.1), p50: median(cmdTokens), p90: quantile(cmdTokens, 0.9) }
    : null;

  const pricedCmdUsd = records.filter((r) => !r.unpriced).map((r) => r.usd);
  const usdPerCommand: Quantiles | null = pricedCmdUsd.length
    ? { p10: quantile(pricedCmdUsd, 0.1), p50: median(pricedCmdUsd), p90: quantile(pricedCmdUsd, 0.9) }
    : null;

  const typ = records.length ? typical(records) : null;
  const c0 = records.length ? (startStats(records).context || median(records.map((r) => r.c0))) : 0;
  const unpricedModels = [...report.models].filter(([, mt]) => mt.unpricedTurns > 0).map(([m]) => clean(m));

  return {
    totalTokens,
    input: t.input,
    output: t.output,
    write,
    read: t.read,
    cacheHitRate,
    activeDays,
    tokensPerDay,
    usdPerDay,
    usdPartial,
    activeMinutes,
    timedTokens,
    tokensPerMin,
    usdPerMin,
    commands: records.length,
    tokensPerCommand,
    usdPerCommand,
    typical: typ ? { c0, n: typ.n, delta: typ.delta, o: typ.o } : null,
    unpricedModels,
  };
}

function usdValue(v: number | null, partial = false): string {
  if (v === null) return 'chưa có giá';
  const digits = v > 0 && v < 0.05 ? 3 : 2;
  return `${dec(v, digits)}${partial ? '+' : ''} USD`;
}

export function burnRateLines(report: Report): string[] {
  const b = burnSummary(report);
  const out = ['Tốc độ tiêu thụ (burn rate):'];
  if (b.activeDays > 0) {
    out.push(`- Theo ngày hoạt động (${b.activeDays} ngày): ${short(Math.round(b.tokensPerDay))} token/ngày · USD/ngày: ${usdValue(b.usdPerDay, b.usdPartial)}`);
  }
  if (b.tokensPerMin !== null) {
    out.push(`- Theo thời gian chạy (${dec(b.activeMinutes)} phút): ${short(Math.round(b.tokensPerMin))} token/phút · USD/phút: ${usdValue(b.usdPerMin, b.usdPartial)}`);
  }
  if (b.tokensPerCommand) {
    const q = b.tokensPerCommand;
    const usdPart = b.usdPerCommand
      ? `${dec(b.usdPerCommand.p50, b.usdPerCommand.p50 < 0.05 ? 3 : 2)} USD (${dec(b.usdPerCommand.p10, 2)}–${dec(b.usdPerCommand.p90, 2)})${b.usdPartial ? '+' : ''}`
      : 'chưa có giá';
    out.push(`- Mỗi lệnh (trung vị, p10–p90): ${short(Math.round(q.p50))} token (${short(Math.round(q.p10))}–${short(Math.round(q.p90))}) · USD/lệnh: ${usdPart}`);
  }
  if (b.typical) {
    const hit = b.cacheHitRate !== null ? ` · đọc đệm ${dec(b.cacheHitRate * 100)}%` : '';
    out.push(`- Nhịp lệnh (lõi dự báo): C₀ ${short(Math.round(b.typical.c0))} · N ${dec(b.typical.n)} bước · Δ ${short(Math.round(b.typical.delta))} token/bước · o ${short(Math.round(b.typical.o))} token/bước${hit}`);
  }
  return out;
}

export function antigravityProjectTable(report: Report): string {
  const names = report.projects.map((p) => p.name);
  const label = (p: Project) => clean(names.filter((n) => n === p.name).length > 1 ? p.key : p.name);
  const b = burnSummary(report);
  const row = (name: string, commands: number, t: Totals, perDayTokens: string, last: string) => [
    name,
    String(commands),
    String(t.turns),
    short(t.input),
    short(t.output),
    short(t.read),
    short(tokensOf(t)),
    perDayTokens,
    money(t),
    last,
  ];
  const rows = report.projects.map((p) =>
    row(label(p), p.commands.length, p.totals, short(Math.round(tokensOf(p.totals) / (p.activeDays || 1))), when(p.last)));
  const totalCommands = report.projects.reduce((a, p) => a + p.commands.length, 0);
  rows.push(row('TỔNG', totalCommands, report.totals, b.activeDays ? short(Math.round(b.tokensPerDay)) : '-', ''));

  const out = [
    'Nguồn dữ liệu: Antigravity (chỉ đọc cục bộ; log không có % hạn mức, hiển thị theo token và USD quy đổi)',
    '',
    table(['Hội thoại', 'Lệnh', 'Lượt', 'Đầu vào', 'Đầu ra', 'Đọc đệm', 'Tổng token', 'Token/ngày', 'USD', 'Gần nhất'], rows),
    '',
    ...burnRateLines(report),
    '',
    `Đã đọc ${report.files} file transcript.jsonl.${report.duplicateLines ? ` Đã loại ${exact(report.duplicateLines)} dòng ghi lặp.` : ''}`,
    'USD là quy đổi theo giá API công khai, không phải tiền bạn trả cho gói dịch vụ. tr = triệu, ng = nghìn.',
  ];
  if (report.badLines) out.push(`Bỏ qua ${report.badLines} dòng không đọc được.`);
  if (b.unpricedModels.length) {
    out.push(`Chưa có giá cho: ${b.unpricedModels.join(', ')}. Số USD có dấu + hoặc ? còn thiếu (không tự đoán giá).`);
  }
  return out.join('\n');
}
