// Bảng số liệu đo được: đối chiếu, sự kiện, % hạn mức, agent con.
import { short as num, table } from './format.ts';
import { KINDS, MIN_ROUGH, MIN_WEIGHTS, tokensOf } from './percent.ts';
import type { Dataset } from './store.ts';

const day = (iso: string) => new Date(iso).toLocaleString('sv-SE').slice(0, 16);
const usd = (v: number) => v.toFixed(2).replace('.', ',');
const pct = (v: number) => `${(v * 100).toFixed(1).replace('.', ',')}%`;
const duration = (s: number) => (s < 120 ? `${s} giây` : `${Math.round(s / 60)} phút`);

export function conversionText(data: Dataset): string {
  const c = data.conversion, n = data.intervals.length;
  const outside = data.intervals.filter((i) => i.external);
  const head = `Khoảng đo % hạn mức: ${n}; sạch (dùng để học): ${c.points}; có phần tăng khi Claude Code không hoạt động: ${outside.length} (${outside.reduce((a, i) => a + i.rise, 0)} điểm %).`;
  if (c.method === 'weights') {
    const names = { read: 'đọc đệm', write: 'ghi đệm', input: 'đầu vào', output: 'đầu ra' };
    return `${head}\nTrọng số học được (% hạn mức cho 1 triệu token cỡ Sonnet 5.5): ${KINDS.map((k) => `${names[k]} ${c.weights[k].toFixed(3)}`).join(', ')}.`;
  }
  if (c.method === 'rough') {
    return `${head}\nChưa đủ để học riêng từng loại token (${c.points}/${MIN_WEIGHTS} điểm). Tạm dùng một hệ số chung (thô): ${c.perUSD.toFixed(2)} điểm % cho 1 USD quy đổi.`;
  }
  return `${head}\nChưa đủ dữ liệu để quy đổi ra % (${c.points}/${MIN_ROUGH} điểm sạch). Không đưa ra số %.`;
}

export function dataReport(data: Dataset, limit: number): string {
  const r = data.records;
  const shown = limit ? r.slice(-limit) : r;
  const rows = shown.map((x) => [
    day(x.start), String(x.n), String(x.agents.length), num(x.usage.read), num(x.usage.write5m + x.usage.write1h),
    num(x.usage.input), num(x.usage.output), usd(x.usd),
    x.quota && x.quota.covered > 0 ? `${x.quota.percent.toFixed(1)}${x.quota.covered < 0.99 ? '+' : ''}` : '–',
    [x.interrupted && 'bị ngắt', x.quota?.mixed && 'lẫn', x.missingData && 'thiếu dữ liệu', x.unpriced && 'chưa có giá'].filter(Boolean).join(', '),
  ]);
  const agents = r.flatMap((x) => x.agents);
  const agentUSD = agents.reduce((a, x) => a + x.usd, 0), total = r.reduce((a, x) => a + x.usd, 0);
  const missing = data.reconciles.filter((x) => x.missing);
  const misses = data.cacheMisses;
  return [
    table(['Bắt đầu', 'Bước', 'Agent con', 'Đọc đệm', 'Ghi đệm', 'Đầu vào', 'Đầu ra', 'USD', '% 5 giờ', 'Cờ'], rows, 1),
    '',
    `${r.length} lệnh. Agent con: ${agents.length} bản ghi, ${usd(agentUSD)} USD (${pct(total ? agentUSD / total : 0)} tổng). Tổng token agent con: ${num(agents.reduce((a, x) => a + tokensOf(x.usage), 0))}.`,
    `Đối chiếu với số Claude Code tự ghi: ${data.reconciles.length} phiên có số, ${missing.length} phiên lệch quá 5% (gắn cờ "thiếu dữ liệu").`,
    ...missing.map((x) => `  phiên ${x.sessionId.slice(0, 8)}: log ${usd(x.logUSD)} USD, Claude Code ${usd(x.claudeUSD)} USD (chênh ${pct(x.gap)})`),
    `Mất bộ nhớ đệm: ${misses.length} lần.`,
    ...misses.slice(-10).map((m) => `  ${day(m.time)}: ghi lại ${num(m.written)} token, nghỉ trước đó ${duration(m.gapSeconds)}, ${m.modelChanged ? 'CÓ' : 'không'} đổi mô hình`),
    `Nén ngữ cảnh (compact): ${data.compactions.length} lần.`,
    `Bị ngắt: ${r.filter((x) => x.interrupted).length} lệnh. Lẫn: ${r.filter((x) => x.quota?.mixed).length} lệnh. Hai loại này không dùng để học.`,
    '',
    conversionText(data),
    '"+" ở cột % nghĩa là mới đo được một phần lệnh.',
  ].join('\n');
}

