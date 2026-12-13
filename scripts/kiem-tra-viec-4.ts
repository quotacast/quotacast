// Soi lại kết quả Việc 4. Chỉ in con số. Không đổi phương pháp dự báo.
// Chạy: node scripts/kiem-tra-viec-4.ts <thư mục projects>
import { buildItems, centerB, fitRidge, formulaUSD, median, quantile, runBacktest, type Item, type Range, type Row } from '../src/backtest.ts';
import { defaultProjectsDir, readHistory } from '../src/history.ts';
import { priceOf } from '../src/pricing.ts';

const report = await readHistory(process.argv[2] ?? defaultProjectsDir());
const { items } = buildItems(report);
const rows = runBacktest(items, report.compactions);
const both = rows.filter((r) => r.a && r.b);

const d = (v: number, n = 3) => v.toFixed(n).replace('.', ',');
const k = (v: number) => Math.round(v).toLocaleString('vi-VN');
const pc = (v: number) => `${d(v * 100, 1)}%`;
const hit = (u: number, g: Range) => u >= g.lo && u <= g.hi;
const verdict = (u: number, g: Range) => (hit(u, g) ? 'trúng' : u > g.hi ? 'trượt (vượt)' : 'trượt (thấp hơn)');
const range = (g: Range) => `${d(g.lo)} – ${d(g.hi)}`;
const share = <T>(list: T[], test: (x: T) => boolean) => list.filter(test).length / list.length;
const pastOf = (item: Item) => rows.filter((r) => r.item !== item && r.item.start < item.start && r.item.end <= item.start);

console.log(`== 1. BA LỆNH (chọn theo quy tắc: gần phân vị chi phí 10%, 50%, 95% trong ${both.length} lệnh được chấm)`);
for (const [label, q] of [['NHỎ', 0.1], ['VỪA', 0.5], ['LỚN', 0.95]] as const) {
  const target = quantile(both.map((r) => r.item.usd), q);
  const row = both.reduce((a, b) => (Math.abs(b.item.usd - target) < Math.abs(a.item.usd - target) ? b : a));
  const i = row.item, c = row.center!, done = pastOf(i), past = done.map((r) => r.item);
  const same = past.filter((p) => p.project === i.project).map((p) => p.usd);
  const delta = Math.max(0, median(past.flatMap((p) => (p.delta === null ? [] : [p.delta]))));
  const o = median(past.map((p) => p.o));
  const before = past.filter((p) => p.session === i.session).sort((a, b) => a.lastStep.localeCompare(b.lastStep)).pop();
  const model = (before ?? [...past].sort((a, b) => a.lastStep.localeCompare(b.lastStep)).pop()!).model;
  const price = priceOf(model)!;
  const cold = !before || Date.parse(i.start) - Date.parse(before.lastStep) > 3600_000;
  const check = formulaUSD(price, { c0: c.c0, n: c.n, delta, o, cold });
  const ratios = done.flatMap((r) => (r.center ? [r.item.usd / r.center.usd] : []));
  console.log(`
-- Lệnh ${label} (thứ ${items.indexOf(i) + 1}/747, bắt đầu ${i.start.slice(0, 16)} UTC)
Đầu vào: C0 ước lượng ${k(c.c0)} token | lời giao ${i.signals.chars} ký tự | ${i.signals.files} file | dán lỗi/log: ${i.signals.hasLog ? 'có' : 'không'}
Cách A: ${same.length} lệnh trước cùng dự án; p10 = ${d(quantile(same, 0.1))}, p90 = ${d(quantile(same, 0.9))} USD
Cách B bước 1: học từ ${past.length} lệnh trước. Đoán N = ${d(c.n, 2)} bước; delta = ${k(delta)}; o = ${k(o)}; mô hình ${model}; phải ghi lại đệm: ${cold ? 'có' : 'không'}
Cách B bước 2: giá USD/1 triệu token: đọc đệm ${price.read}, ra ${price.output}, ghi đệm ${price.write1h}
  đọc = N*C0 + delta*N*(N-1)/2 = ${k(c.c0 * c.n + (delta * c.n * (c.n - 1)) / 2)} token
  ra  = N*o = ${k(c.n * o)} token ; ghi = N*delta = ${k(c.n * delta)} token${cold ? ` ; thêm C0*(ghi - đọc)` : ''}
  chi phí giữa = ${d(check, 4)} USD (máy dự báo đã dùng ${d(c.usd, 4)})
Cách B bước 3: ${ratios.length} tỷ số thực tế/dự báo trước đó; p10 = ${d(quantile(ratios, 0.1))}, p90 = ${d(quantile(ratios, 0.9))}
Khoảng A: ${range(row.a!)} USD
Khoảng B: ${range(row.b!)} USD
Thực tế : ${d(i.usd)} USD (C0 thật ${k(i.c0)}, N thật ${i.n}) -> A ${verdict(i.usd, row.a!)}, B ${verdict(i.usd, row.b!)}`);
}

console.log('\n== 2. LẼ THƯỜNG');
const sorted = [...both].sort((a, b) => b.item.usd - a.item.usd);
const list = (title: string, part: Row[]) => {
  console.log(`\n${title}\n| # | Thực tế USD | N thật | N đoán | C0 | Ký tự | Khoảng A | A | Khoảng B | B |\n|---|---|---|---|---|---|---|---|---|---|`);
  part.forEach((r, n) => console.log(`| ${n + 1} | ${d(r.item.usd)} | ${r.item.n} | ${d(r.center!.n, 1)} | ${k(r.center!.c0)} | ${r.item.signals.chars} | ${range(r.a!)} | ${verdict(r.item.usd, r.a!)} | ${range(r.b!)} | ${verdict(r.item.usd, r.b!)} |`));
};
list('5 lệnh TỐN NHẤT', sorted.slice(0, 5));
list('5 lệnh RẺ NHẤT', sorted.slice(-5));

const mid = (g: Range) => Math.sqrt(g.lo * g.hi);
const ranks = (v: number[]) => {
  const order = v.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
  const out: number[] = [];
  for (let s = 0, e = 0; s < order.length; s = e) {
    while (e < order.length && order[e]![0] === order[s]![0]) e++;
    for (let j = s; j < e; j++) out[order[j]![1]] = (s + e - 1) / 2;
  }
  return out;
};
const corr = (x: number[], y: number[]) => {
  const a = ranks(x), b = ranks(y), m = (a.length - 1) / 2;
  let ab = 0, aa = 0, bb = 0;
  a.forEach((v, i) => { ab += (v - m) * (b[i]! - m); aa += (v - m) ** 2; bb += (b[i]! - m) ** 2; });
  return ab / Math.sqrt(aa * bb);
};
const actual = both.map((r) => r.item.usd);
const tenth = Math.round(both.length / 10);
const avgMid = (part: Row[], key: 'a' | 'b') => median(part.map((r) => mid(r[key]!)));
console.log(`\nGiữa khoảng dự báo (trung vị), 10% lệnh tốn nhất so với 10% rẻ nhất:`);
for (const key of ['a', 'b'] as const) {
  const hi = avgMid(sorted.slice(0, tenth), key), lo = avgMid(sorted.slice(-tenth), key);
  console.log(`  ${key.toUpperCase()}: ${d(hi)} so với ${d(lo)} USD = ${d(hi / lo, 2)} lần`);
}
console.log(`  Thực tế: ${d(median(actual.slice().sort((a, b) => b - a).slice(0, tenth)))} so với ${d(median(actual.slice().sort((a, b) => a - b).slice(0, tenth)))} USD`);
console.log('Tương quan thứ hạng với chi phí thật (1 = xếp đúng hoàn toàn, 0 = ngẫu nhiên):');
console.log(`  A ${d(corr(both.map((r) => mid(r.a!)), actual), 2)} | B ${d(corr(both.map((r) => r.center!.usd), actual), 2)} | chỉ dùng C0 ước lượng ${d(corr(both.map((r) => r.center!.c0), actual), 2)}`);
console.log(`  N đoán so với N thật: ${d(corr(both.map((r) => r.center!.n), both.map((r) => r.item.n)), 2)}`);

console.log('\n== 3a. KHOẢNG CÓ QUÁ RỘNG KHÔNG');
const all = items.map((i) => i.usd);
console.log(`Chi phí mọi lệnh p10..p90 (nhìn lại): ${d(quantile(all, 0.1))} – ${d(quantile(all, 0.9))} USD = ${d(quantile(all, 0.9) / quantile(all, 0.1), 1)} lần`);
/** Co giãn mọi khoảng cùng một hệ số (trên thang log) cho đến khi trúng đúng mức đích. Chỉ để so sánh, có nhìn lại. */
function atCoverage(pairs: [number, Range][], goal: number) {
  const need = pairs.map(([u, g]) => Math.abs(Math.log(u / mid(g))) / (Math.log(g.hi / g.lo) / 2));
  const s = quantile(need, goal);
  return median(pairs.map(([, g]) => (g.hi / g.lo) ** s));
}
const pairs = (key: 'a' | 'b') => both.map((r) => [r.item.usd, r[key]!] as [number, Range]);
console.log(`Ép cả hai trúng đúng 80%: độ rộng trung vị A ${d(atCoverage(pairs('a'), 0.8), 1)} lần, B ${d(atCoverage(pairs('b'), 0.8), 1)} lần`);

console.log('\n== 3b. NHÌN TRƯỚC TƯƠNG LAI, thử trên dữ liệu thật');
let same = 0;
for (const r of both) {
  // Chỉ giữ lệnh k và những lệnh đã xong trước nó; phá số đo của chính lệnh k.
  const broken: Item = { ...r.item, usd: 999, n: 999, c0: 9e6, o: 9e5, delta: 9e5, tokens: 1, endContext: 9e6, end: '2099-01-01T00:00:00.000Z', lastStep: '2099-01-01T00:00:00.000Z', model: 'claude-fable-5' };
  const cut = [...pastOf(r.item).map((p) => p.item), broken];
  const got = runBacktest(cut, report.compactions.filter((c) => c.time <= r.item.start)).find((x) => x.item === broken)!;
  // Tỷ số của lệnh trước được tính lại từ đúng quá khứ của nó nên phải ra y hệt.
  if (JSON.stringify([got.a, got.b]) === JSON.stringify([r.a, r.b])) same++;
}
console.log(`${same}/${both.length} lệnh ra y hệt dự báo khi xóa sạch tương lai và phá số đo của chính nó.`);

console.log('\n== 3c. B CÓ THẬT TỐT HƠN A KHÔNG');
const count = (a: boolean, b: boolean) => both.filter((r) => hit(r.item.usd, r.a!) === a && hit(r.item.usd, r.b!) === b).length;
console.log(`Cả hai trúng ${count(true, true)} | chỉ A trúng ${count(true, false)} | chỉ B trúng ${count(false, true)} | cả hai trượt ${count(false, false)}`);
/** Điểm phạt: độ rộng + phạt nặng khi trượt (thang log, mức 80%). Thấp hơn là tốt hơn. */
const penalty = (u: number, g: Range) => Math.log(g.hi / g.lo) + 10 * (Math.max(0, Math.log(g.lo / u)) + Math.max(0, Math.log(u / g.hi)));
const meanPenalty = (p: [number, Range][]) => p.reduce((a, [u, g]) => a + penalty(u, g), 0) / p.length;

/** Các cách đơn giản hơn, cũng chỉ dùng quá khứ. */
function walk(center: (past: Item[], r: Row) => number): Map<Item, Range> {
  const centers = new Map<Item, number>(), out = new Map<Item, Range>();
  for (const r of rows) {
    const done = pastOf(r.item);
    if (!r.center) continue;
    const c = center(done.map((x) => x.item), r);
    centers.set(r.item, c);
    const ratios = done.flatMap((x) => (centers.has(x.item) ? [x.item.usd / centers.get(x.item)!] : []));
    if (ratios.length >= 20) out.set(r.item, { lo: c * quantile(ratios, 0.1), hi: c * quantile(ratios, 0.9) });
  }
  return out;
}
const formulaWithN = (past: Item[], r: Row, n: number) => {
  // Giữ nguyên C0, delta, o, mô hình, đệm như Cách B; chỉ thay cách đoán N.
  const q = { project: r.item.project, session: r.item.session, start: r.item.start, signals: r.item.signals };
  const c = centerB(past, q, report.compactions)!;
  const before = past.filter((p) => p.session === q.session).sort((a, b) => a.lastStep.localeCompare(b.lastStep)).pop();
  const price = priceOf((before ?? [...past].sort((a, b) => a.lastStep.localeCompare(b.lastStep)).pop()!).model)!;
  const delta = Math.max(0, median(past.flatMap((p) => (p.delta === null ? [] : [p.delta]))));
  const cold = !before || Date.parse(q.start) - Date.parse(before.lastStep) > 3600_000;
  return formulaUSD(price, { c0: c.c0, n, delta, o: median(past.map((p) => p.o)), cold });
};
const variants: [string, Map<Item, Range>][] = [
  ['A: p10-p90 lệnh trước', new Map(both.map((r) => [r.item, r.a!]))],
  ['B đầy đủ', new Map(both.map((r) => [r.item, r.b!]))],
  ['Đơn giản 1: chỉ nhân C0 (không công thức, không đoán N)', walk((_, r) => r.center!.c0)],
  ['Đơn giản 2: công thức, N = trung vị lệnh trước (bỏ tín hiệu)', walk((past, r) => formulaWithN(past, r, r.center!.naiveN))],
  ['B bỏ tín hiệu lời giao, đoán N chỉ từ C0', walk((past, r) => formulaWithN(past, r,
    Math.max(1, Math.exp(fitRidge(past.map((p) => [Math.log1p(p.c0)]), past.map((p) => Math.log(p.n)))([Math.log1p(r.center!.c0)])))))],
];
console.log('| Cách | Số lệnh | Trúng | Rộng trung vị | Rộng khi ép trúng 80% | Điểm phạt (thấp = tốt) |\n|---|---|---|---|---|---|');
for (const [name, map] of variants) {
  const p = both.flatMap((r) => (map.has(r.item) ? [[r.item.usd, map.get(r.item)!] as [number, Range]] : []));
  console.log(`| ${name} | ${p.length} | ${pc(share(p, ([u, g]) => hit(u, g)))} | ${d(median(p.map(([, g]) => g.hi / g.lo)), 1)}× | ${d(atCoverage(p, 0.8), 1)}× | ${d(meanPenalty(p), 2)} |`);
}
console.log('\nTheo từng phiên (điểm phạt, thấp = tốt):\n| Phiên | Số lệnh | Trúng A | Trúng B | Phạt A | Phạt B |\n|---|---|---|---|---|---|');
let wins = 0;
const sessions = [...new Set(both.map((r) => r.item.session))];
sessions.forEach((s, n) => {
  const part = both.filter((r) => r.item.session === s);
  const p = (key: 'a' | 'b') => part.map((r) => [r.item.usd, r[key]!] as [number, Range]);
  if (meanPenalty(p('b')) < meanPenalty(p('a'))) wins++;
  console.log(`| ${n + 1} | ${part.length} | ${pc(share(p('a'), ([u, g]) => hit(u, g)))} | ${pc(share(p('b'), ([u, g]) => hit(u, g)))} | ${d(meanPenalty(p('a')), 2)} | ${d(meanPenalty(p('b')), 2)} |`);
});
console.log(`B ít điểm phạt hơn A ở ${wins}/${sessions.length} phiên.`);

console.log('\n== 4. KIỂM TRA CÁC GIẢ ĐỊNH');
const errors = both.map((r) => Math.abs(r.center!.c0 - r.item.c0) / r.item.c0);
console.log(`C0 ước lượng lệch: trung vị ${d(median(errors) * 100, 3)}%, p90 ${pc(quantile(errors, 0.9))}; lệch trên 10%: ${errors.filter((e) => e > 0.1).length} lệnh`);
const prevModel = new Map<string, string>();
let switched = 0;
for (const i of items) { if (prevModel.has(i.session) && prevModel.get(i.session) !== i.model) switched++; prevModel.set(i.session, i.model); }
console.log(`Lệnh đổi mô hình so với lệnh trước cùng phiên: ${switched}`);
const multi = items.filter((i) => i.delta !== null);
console.log(`Lệnh chỉ 1 bước (không có delta): ${items.length - multi.length}; delta âm (nghi nén giữa lệnh): ${multi.filter((i) => i.delta! < 0).length}/${multi.length}`);
console.log(`Lệnh 0 ký tự: ${items.filter((i) => i.signals.chars === 0).length}; có subagent: ${items.filter((i) => i.hasSubagent).length}`);
const outside = report.projects.reduce((a, p) => a + p.outside.usd, 0);
console.log(`Chi phí không gắn được vào lệnh nào: ${pc(outside / report.totals.usd)}`);

// Công thức khớp đến đâu khi lần lượt bớt số đo thật.
const r2 = (list: [number, number][]) => {
  const m = list.reduce((a, [y]) => a + Math.log(y), 0) / list.length;
  return 1 - list.reduce((a, [y, f]) => a + Math.log(y / f) ** 2, 0) / list.reduce((a, [y]) => a + (Math.log(y) - m) ** 2, 0);
};
const variantsFit: [string, (r: Row) => number][] = [
  ['dự báo hoàn toàn (không biết N)', (r) => r.center!.usd],
  ['biết N thật, delta và o đoán từ quá khứ', (r) => formulaWithN(pastOf(r.item).map((x) => x.item), r, r.item.n)],
];
for (const [name, f] of variantsFit) console.log(`R² công thức, ${name}: ${d(r2(both.map((r) => [r.item.usd, f(r)])), 2)}`);
