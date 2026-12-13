import type { Project, Report, Totals } from './types.ts';

export function short(n: number): string {
  const f = (v: number) => v.toFixed(1).replace('.', ',');
  if (n >= 1_000_000) return `${f(n / 1_000_000)} tr`;
  if (n >= 1_000) return `${f(n / 1_000)} ng`;
  return String(n);
}

const exact = (n: number) => n.toLocaleString('vi-VN');

/** Dấu "+" nghĩa là còn lượt chưa biết giá, số thật cao hơn. */
function money(t: Totals, divide = 1): string {
  if (t.turns > 0 && t.unpricedTurns === t.turns) return '?';
  return `${(t.usd / divide).toFixed(2).replace('.', ',')}${t.unpricedTurns ? '+' : ''}`;
}

function when(iso: string): string {
  return iso ? new Date(iso).toLocaleString('sv-SE').slice(0, 16) : '-';
}

export function table(header: string[], rows: string[][], leftColumns = 1): string {
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i]!.length)));
  const line = (r: string[]) =>
    r.map((c, i) => (i < leftColumns ? c.padEnd(widths[i]!) : c.padStart(widths[i]!))).join('  ').trimEnd();
  return [line(header), widths.map((w) => '-'.repeat(w)).join('  '), ...rows.map(line)].join('\n');
}

const tokenCells = (t: Totals) => [short(t.input), short(t.output), short(t.write5m + t.write1h), short(t.read)];
const TOKEN_HEADER = ['Đầu vào', 'Đầu ra', 'Ghi đệm', 'Đọc đệm'];
const NOTE = 'USD là quy đổi theo giá API công khai, không phải tiền bạn trả cho gói Pro. tr = triệu, ng = nghìn.';

const ANSI = /\u001b(?:\[[0-9;?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\))|[\x00-\x1f\x7f-\x9f]/g;
const clean = (s: string) => s.replace(ANSI, '');

function warnings(report: Report): string[] {
  const out: string[] = [];
  if (report.badLines) out.push(`Bỏ qua ${report.badLines} dòng không đọc được.`);
  const unknown = [...report.models].filter(([, t]) => t.unpricedTurns).map(([m]) => clean(m));
  if (unknown.length) out.push(`Chưa có giá cho: ${unknown.join(', ')}. Số USD có dấu + hoặc ? còn thiếu.`);
  return out;
}

export function projectTable(report: Report): string {
  const names = report.projects.map((p) => p.name);
  const label = (p: Project) => clean(names.filter((n) => n === p.name).length > 1 ? p.key : p.name);
  const row = (name: string, sessions: number, commands: number, t: Totals, perDay: string, last: string) =>
    [name, String(sessions), String(commands), String(t.turns), ...tokenCells(t), money(t), perDay, last];
  const rows = report.projects.map((p) =>
    row(label(p), p.sessions, p.commands.length, p.totals, money(p.totals, p.activeDays || 1), when(p.last)));
  const sum = (f: (p: Project) => number) => report.projects.reduce((a, p) => a + f(p), 0);
  rows.push(row('TỔNG', sum((p) => p.sessions), sum((p) => p.commands.length), report.totals, '', ''));
  return [
    table(['Dự án', 'Phiên', 'Lệnh', 'Lượt', ...TOKEN_HEADER, 'USD', 'USD/ngày', 'Gần nhất'], rows),
    '',
    NOTE,
    'USD/ngày: trung bình trên những ngày có hoạt động.',
    ...warnings(report),
  ].join('\n');
}

export function commandTable(report: Report, project: Project, limit: number): string {
  const numbered = project.commands.map((c, i) => ({ c, n: i + 1 }));
  const shown = limit > 0 ? numbered.slice(-limit) : numbered;
  const rows = shown.map(({ c, n }) => [
    String(n), when(c.start), c.sessionId.slice(0, 8), minutes(c.start, c.end),
    String(c.totals.turns), String(c.totals.subagentTurns), String(c.totals.toolCalls),
    ...tokenCells(c.totals), money(c.totals),
  ]);
  const out = [
    `Dự án: ${clean(project.name)} (${project.commands.length} lệnh, hiện ${shown.length} lệnh gần nhất)`,
    '',
    table(['#', 'Bắt đầu', 'Phiên', 'Phút', 'Lượt', 'Subagent', 'Công cụ', ...TOKEN_HEADER, 'USD'], rows, 3),
    '',
    `Cả dự án: ${exact(project.totals.turns)} lượt, ${money(project.totals)} USD.`,
  ];
  if (project.outside.turns) {
    out.push(`Trong đó ${project.outside.turns} lượt (${money(project.outside)} USD) không gắn được với lệnh nào.`);
  }
  out.push(NOTE, 'Phút: từ lúc gửi lệnh đến lượt trả lời cuối, gồm cả thời gian chờ bạn cho phép.', ...warnings(report));
  return out.join('\n');
}

function minutes(start: string, end: string): string {
  const ms = Date.parse(end) - Date.parse(start);
  return Number.isFinite(ms) ? (ms / 60_000).toFixed(1).replace('.', ',') : '-';
}

/** Số đầy đủ theo mô hình, để đối chiếu với ccusage. */
export function modelTable(report: Report): string {
  const row = (name: string, t: Totals) => [
    name, exact(t.turns), exact(t.input), exact(t.output), exact(t.write5m + t.write1h), exact(t.read), money(t),
  ];
  const rows = [...report.models].sort(([a], [b]) => a.localeCompare(b)).map(([m, t]) => row(clean(m), t));
  rows.push(row('TỔNG', report.totals));
  return [
    table(['Mô hình', 'Lượt', ...TOKEN_HEADER, 'USD'], rows),
    '',
    `Đã đọc ${report.files} file. Đã loại ${exact(report.duplicateLines)} dòng ghi lặp.`,
    NOTE,
    ...warnings(report),
  ].join('\n');
}
