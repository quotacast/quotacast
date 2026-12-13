// In kết quả chạy thử. Chỉ in con số.
import { formulaFit, median, quantile, score, type Item, type Row } from './backtest.ts';
import type { Sample } from './limits.ts';
import { exhaustedWindows, MIN_SAMPLES, type Conversion } from './quota.ts';

const dec = (v: number, d = 1) => (Number.isFinite(v) ? v.toFixed(d).replace('.', ',') : '-');
const pct = (v: number) => (Number.isFinite(v) ? `${dec(v * 100)}%` : '-');
const big = (v: number) => Math.round(v).toLocaleString('vi-VN');

function table(header: string[], body: string[][]): string {
  return [`| ${header.join(' | ')} |`, `|${header.map(() => '---').join('|')}|`, ...body.map((r) => `| ${r.join(' | ')} |`)].join('\n');
}

function scoreRows(label: string, rows: Row[]): string[][] {
  return (['a', 'b'] as const).map((key) => {
    const s = score(rows, key);
    return [label, key.toUpperCase(), String(s.n), pct(s.hit), pct(s.below), pct(s.above), `${dec(s.widthMean)}×`, `${dec(s.widthMedian)}×`];
  });
}
const SCORE_HEADER = ['Nhóm', 'Cách', 'Số lệnh', 'Trúng', 'Dưới khoảng', 'Vượt khoảng', 'Rộng TB', 'Rộng trung vị'];

function distribution(items: Item[]): string {
  const row = (label: string, values: number[], d = 0) =>
    [label, ...[0.1, 0.5, 0.9].map((q) => (d ? dec(quantile(values, q), d) : big(quantile(values, q))))];
  return table(['Số đo mỗi lệnh', 'p10', 'p50', 'p90'], [
    row('C₀ (token)', items.map((i) => i.c0)),
    row('N (bước)', items.map((i) => i.n)),
    row('Δ (token/bước, lệnh ≥ 2 bước)', items.flatMap((i) => (i.delta === null ? [] : [i.delta]))),
    row('o (token ra/bước)', items.map((i) => i.o)),
    row('Tổng token', items.map((i) => i.tokens)),
    row('Chi phí quy đổi (USD)', items.map((i) => i.usd), 3),
  ]);
}

export function backtestReport(items: Item[], rows: Row[], skipped: { unpriced: number; noMainStep: number }, samples: Sample[]): string {
  const both = rows.filter((r) => r.a && r.b);
  const group = (label: string, test: (r: Row) => boolean) => {
    const list = both.filter(test);
    return list.length ? scoreRows(label, list) : [];
  };
  const projects = [...new Set(both.map((r) => r.item.project))];
  const half = Math.floor(both.length / 2);
  const firstOfSession = new Set<Item>();
  const seen = new Set<string>();
  for (const i of items) if (!seen.has(i.session)) { seen.add(i.session); firstOfSession.add(i); }

  const factor = (p: number, t: number) => Math.max(p / t, t / p);
  const withB = both.map((r) => ({ r, c: r.center! }));
  const fit = formulaFit(items);
  const exhausted = exhaustedWindows(samples);

  return [
    `Số lệnh đo được: ${items.length} (bỏ ${skipped.unpriced} lệnh chưa biết giá, ${skipped.noMainStep} lệnh không có bước ở phiên chính).`,
    `Chấm điểm trên ${both.length} lệnh mà cả hai cách đều đưa ra dự báo.`,
    '',
    distribution(items),
    '',
    `Chênh lệch chi phí p90/p10: ${dec(quantile(items.map((i) => i.usd), 0.9) / quantile(items.map((i) => i.usd), 0.1))} lần.`,
    `Công thức dùng số đo thật (${fit.n} lệnh): R² trên thang log ${dec(fit.r2, 2)}, tỷ số thực tế/công thức trung vị ${dec(fit.medianRatio, 2)}.`,
    '',
    '## Điểm chung',
    table(SCORE_HEADER, scoreRows('Tất cả', both)),
    '',
    '## Theo thời gian và dự án (dự án đánh số, không ghi tên)',
    table(SCORE_HEADER, [
      ...(both.length > 1 ? [...scoreRows('Nửa đầu', both.slice(0, half)), ...scoreRows('Nửa sau', both.slice(half))] : []),
      ...projects.flatMap((p, k) => group(`Dự án ${k + 1}`, (r) => r.item.project === p)),
    ]),
    '',
    '## Theo loại lệnh',
    table(SCORE_HEADER, [
      ...group('N thật 1-3 bước', (r) => r.item.n <= 3),
      ...group('N thật 4-10', (r) => r.item.n > 3 && r.item.n <= 10),
      ...group('N thật 11-30', (r) => r.item.n > 10 && r.item.n <= 30),
      ...group('N thật > 30', (r) => r.item.n > 30),
      ...group('Lời giao < 100 ký tự', (r) => r.item.signals.chars < 100),
      ...group('Lời giao 100-999', (r) => r.item.signals.chars >= 100 && r.item.signals.chars < 1000),
      ...group('Lời giao ≥ 1000', (r) => r.item.signals.chars >= 1000),
      ...group('Có nhắc file', (r) => r.item.signals.files > 0),
      ...group('Có dán lỗi/log', (r) => r.item.signals.hasLog),
      ...group('Lệnh đầu phiên', (r) => firstOfSession.has(r.item)),
      ...group('Có dùng subagent', (r) => r.item.hasSubagent),
    ]),
    '',
    '## Các phần của Cách B',
    `- C₀ ước lượng trước lệnh: lệch trung vị ${pct(median(withB.map(({ r, c }) => Math.abs(c.c0 - r.item.c0) / r.item.c0)))}.`,
    `- N đoán từ tín hiệu: sai trung vị ${dec(median(withB.map(({ r, c }) => factor(c.n, r.item.n))), 2)} lần.`,
    `- N đoán bằng trung vị lệnh trước (không dùng tín hiệu): sai trung vị ${dec(median(withB.map(({ r, c }) => factor(c.naiveN, r.item.n))), 2)} lần.`,
    '',
    '## Cảnh báo kịp',
    exhausted
      ? `Có ${exhausted} cửa sổ hạn mức bị hết. Chưa có cách chấm cảnh báo.`
      : `Chưa đủ dữ liệu: ${samples.length} điểm trong han-muc.jsonl, 0 lần hạn mức 5 giờ bị hết.`,
  ].join('\n');
}

export function quotaReport(c: Conversion): string {
  if (c.samples < MIN_SAMPLES) return `Chưa đủ dữ liệu để quy đổi: mới có ${c.samples} điểm (cần ${MIN_SAMPLES}).`;
  const errors = c.points.flatMap((p) => (p.predicted === null ? [] : [Math.abs(p.predicted - p.used)]));
  return [
    `Điểm hạn mức: ${c.samples}, thuộc ${c.windows} cửa sổ 5 giờ.`,
    table(['Giờ ghi (UTC)', 'Chi phí từ đầu cửa sổ (USD)', '% thật', '% dự đoán từ cửa sổ khác', 'Lệch (điểm %)'],
      c.points.map((p) => [p.time.slice(0, 16).replace('T', ' '), dec(p.usd, 3), dec(p.used),
        p.predicted === null ? '-' : dec(p.predicted), p.predicted === null ? '-' : dec(Math.abs(p.predicted - p.used))])),
    errors.length
      ? `Sai số tuyệt đối trung vị: ${dec(median(errors))} điểm %, lớn nhất ${dec(Math.max(...errors))} điểm %.`
      : 'Không tính được sai số: cần ít nhất 2 cửa sổ có chi phí.',
  ].join('\n');
}
