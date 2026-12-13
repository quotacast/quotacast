// Phân tích bài test chuẩn (bench). CHỈ ĐỌC, chỉ in con số, không in nội dung câu lệnh hay code.
// Chạy: node scripts/phan-tich-bench.ts <thư mục chỉ chứa 2 dự án bench> <projects của bản sao lưu> [kho hạn mức]
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { buildItems, runBacktest, score, type Item, type Row } from '../src/backtest.ts';
import { readHistory } from '../src/history.ts';
import { defaultStoreDir, readSamples } from '../src/limits.ts';
import { costUSD } from '../src/pricing.ts';
import type { Command, Project, Usage } from '../src/types.ts';

const [benchDir, backupDir, store = defaultStoreDir()] = process.argv.slice(2);
if (!benchDir || !backupDir) throw new Error('Thiếu đường dẫn, xem dòng đầu file.');

const clock = (iso: string) => new Date(iso).toLocaleTimeString('sv-SE');
const secs = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 1000;
const f = (v: number, d = 0) => v.toLocaleString('vi-VN', { maximumFractionDigits: d, minimumFractionDigits: d });
const table = (head: string[], rows: (string | number)[][]) =>
  [head, head.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');

interface RawStep extends Usage { time: string; model: string; tools: Set<string> }

/** Từng lượt của phiên chính, khử trùng theo cùng khóa với src/history.ts. */
async function rawSession(project: string) {
  const root = path.join(benchDir!, project);
  const names = await readdir(root, { recursive: true });
  const logs = names.filter((n) => n.endsWith('.jsonl'));
  const steps = new Map<string, RawStep>();
  const turnMs: number[] = [];
  let compactions = 0, claudeCost: any, lastTime = '';
  const turnIds = new Set<string>(), responses: { id: string; after: string }[] = [];
  for (const name of logs) {
    for (const line of (await readFile(path.join(root, name), 'utf8')).split('\n')) {
      if (!line.trim()) continue;
      const r = JSON.parse(line);
      if (r.timestamp) lastTime = r.timestamp;
      if (r.type === 'assistant') turnIds.add(r.message?.id);
      if (r.type === 'data-flow-records') for (const x of r.records) responses.push({ id: x.response_id, after: lastTime });
      if (r.type === 'system' && r.subtype === 'turn_duration') turnMs.push(r.durationMs);
      if ((r.type === 'system' && r.subtype === 'compact_boundary') || r.isCompactSummary) compactions++;
      if (r.type === 'cost-state') claudeCost = r;
      const u = r.type === 'assistant' ? r.message?.usage : undefined;
      if (!u) continue;
      const write1h = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
      const step: RawStep = {
        time: r.timestamp, model: r.message.model,
        input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, read: u.cache_read_input_tokens ?? 0,
        write1h, write5m: Math.max(0, (u.cache_creation_input_tokens ?? 0) - write1h), webSearches: 0,
        tools: new Set<string>(),
      };
      if (step.input + step.output + step.read + step.write1h + step.write5m === 0) continue;
      const key = `${r.message.id}\u0000${r.requestId}`;
      const seen = steps.get(key) ?? step;
      if (step.output > seen.output) Object.assign(seen, step, { time: seen.time, tools: seen.tools });
      for (const b of Array.isArray(r.message.content) ? r.message.content : []) if (b.type === 'tool_use') seen.tools.add(b.id);
      steps.set(key, seen);
    }
  }
  return {
    logs: logs.length, subagentLogs: logs.filter((n) => n.includes('subagents')).length,
    steps: [...steps.values()].sort((a, b) => a.time.localeCompare(b.time)),
    turnMs, compactions, claudeCost, responses: responses.length, unlogged: responses.filter((x) => !turnIds.has(x.id)),
  };
}

const context = (s: Usage) => s.input + s.read + s.write1h + s.write5m;
const sum = <T>(list: T[], get: (x: T) => number) => list.reduce((a, x) => a + get(x), 0);
function totals(steps: RawStep[]) {
  return {
    read: sum(steps, (s) => s.read), write: sum(steps, (s) => s.write1h + s.write5m),
    write5m: sum(steps, (s) => s.write5m),
    input: sum(steps, (s) => s.input), output: sum(steps, (s) => s.output),
    usd: sum(steps, (s) => costUSD(s.model, s, false)!),
    tools: sum(steps, (s) => s.tools.size),
  };
}
const delta = (steps: RawStep[]) =>
  (steps.length > 1 ? (context(steps.at(-1)!) - context(steps[0]!)) / (steps.length - 1) : null);

const bench = await readHistory(benchDir);
const projects = [...bench.projects].sort((a, b) => a.key.localeCompare(b.key));
if (projects.length !== 2) throw new Error('Thư mục bench phải chứa đúng 2 dự án.');
const label = (p: Project) => p.key.split('bench-').pop()!;
const samples = await readSamples(store);

for (const p of projects) {
  const s = await rawSession(p.key);
  const t = totals(s.steps);
  // Đối chiếu với bộ đọc chính.
  const main = p.totals;
  if (main.read !== t.read || main.output !== t.output || main.input !== t.input || main.write1h + main.write5m !== t.write) {
    throw new Error('Tổng từng bước lệch với src/history.ts');
  }
  console.log(`\n## Phiên ${label(p)}`);
  console.log(`file log: ${s.logs}, file subagent: ${s.subagentLogs}, lượt subagent: ${main.subagentTurns}, compact: ${s.compactions}, lượt ngoài lệnh: ${p.outside.turns}`);
  console.log(`mô hình: ${[...new Set(s.steps.map((x) => x.model))].join(', ')}; ghi đệm loại 5 phút: ${t.write5m}`);

  const rows = p.commands.map((c: Command, i) => {
    const mine = s.steps.filter((x) => x.time >= c.start && x.time <= c.end);
    const m = totals(mine), d = delta(mine), prev = p.commands[i - 1];
    return [i + 1, clock(c.start), prev ? f(secs(prev.end, c.start)) : '-', f(secs(c.start, c.end), 1), mine.length, m.tools,
      f(m.read), f(m.write), f(m.input), f(m.output), d === null ? '-' : f(d), f(m.usd, 4)];
  });
  const d = delta(s.steps);
  rows.push(['Cả phiên', '', '', f(secs(p.commands[0]!.start, p.commands.at(-1)!.end), 1), s.steps.length, t.tools,
    f(t.read), f(t.write), f(t.input), f(t.output), d === null ? '-' : f(d), f(t.usd, 4)]);
  console.log(table(['Lệnh', 'Bắt đầu', 'Nghỉ trước (s)', 'Chạy (s)', 'Bước', 'Gọi công cụ', 'Đọc đệm', 'Ghi đệm', 'Đầu vào', 'Đầu ra', 'Δ', 'USD'], rows));
  console.log(`tổng thời gian agent làm (turn_duration): ${f(sum(s.turnMs, (v) => v) / 1000, 1)} s qua ${s.turnMs.length} lượt`);

  console.log('\n### Từng bước (ghi đệm)');
  console.log(table(['Bước', 'Lệnh', 'Giờ', 'Cách bước trước (s)', 'Ngữ cảnh', 'Đọc đệm', 'Ghi đệm', 'Đầu ra', 'Đọc hụt so với ngữ cảnh trước'],
    s.steps.map((x, i) => {
      const prev = s.steps[i - 1];
      const command = p.commands.findIndex((c) => x.time >= c.start && x.time <= c.end) + 1;
      return [i + 1, command, clock(x.time), prev ? f(secs(prev.time, x.time), 1) : '-', f(context(x)), f(x.read), f(x.write1h + x.write5m), f(x.output),
        prev ? f(Math.max(0, context(prev) - x.read)) : '-'];
    })));

  const usdBy = (key: 'read' | 'write1h' | 'input' | 'output') =>
    sum(s.steps, (x) => costUSD(x.model, { input: 0, output: 0, read: 0, write1h: 0, write5m: 0, webSearches: 0, [key]: x[key] }, false)!);
  console.log(`\nUSD theo loại: đọc đệm ${f(usdBy('read'), 4)}, ghi đệm ${f(usdBy('write1h'), 4)}, đầu vào ${f(usdBy('input'), 4)}, đầu ra ${f(usdBy('output'), 4)}`);
  const noTool = s.steps.filter((x) => x.tools.size === 0);
  console.log(`bước không gọi công cụ (câu trả lời): ${noTool.length}, đầu ra ${f(sum(noTool, (x) => x.output))}; bước có gọi công cụ: đầu ra ${f(t.output - sum(noTool, (x) => x.output))}`);
  console.log(`ngữ cảnh: bước đầu ${f(context(s.steps[0]!))}, bước cuối ${f(context(s.steps.at(-1)!))}, trung bình ${f(sum(s.steps, context) / s.steps.length)}`);
  console.log(`phản hồi mô hình có mã: ${s.responses}; không có lượt tương ứng trong log: ${s.unlogged.length}`);
  for (const x of s.unlogged) {
    const step = s.steps.filter((y) => y.time <= x.after).at(-1)!;
    console.log(`  sau ${clock(x.after)}, ngữ cảnh bước trước đó ${f(context(step))}`);
  }
  if (s.claudeCost) {
    console.log(`Claude Code tự ghi (cost-state): ${f(s.claudeCost.totalCostUSD, 4)} USD, totalDuration ${f(s.claudeCost.totalDuration / 1000)} s`);
    for (const [model, u] of Object.entries<any>(s.claudeCost.modelUsage)) {
      console.log(`  ${model}: đọc đệm ${u.cacheReadInputTokens}, ghi đệm ${u.cacheCreationInputTokens}, đầu vào ${u.inputTokens}, đầu ra ${u.outputTokens}, USD ${f(u.costUSD, 4)}`);
    }
  }
}

console.log('\n## Hạn mức 5 giờ (các điểm ghi ngày 2026-12-05)');
const spans = projects.map((p) => ({ name: label(p), from: p.commands[0]!.start, to: p.commands.at(-1)!.end }));
console.log(table(['Giờ máy', '% 5 giờ', '% tuần', 'Đặt lại', 'Đang chạy'],
  samples.filter((s) => s.time.startsWith('2026-12-05')).map((s) => [
    clock(s.time), s.fiveHour?.used ?? '-', s.sevenDay?.used ?? '-', s.fiveHour ? clock(new Date(s.fiveHour.resetsAt * 1000).toISOString()) : '-',
    spans.find((x) => s.time >= x.from && s.time <= x.to)?.name ?? 'ngoài 2 phiên bench',
  ])));
for (const x of spans) {
  const before = samples.filter((s) => s.time <= x.from).at(-1);
  const inside = samples.filter((s) => s.time > x.from && s.time <= x.to);
  console.log(`${x.name}: ${clock(x.from)} đến ${clock(x.to)}; % biết lúc bắt đầu ${before?.fiveHour?.used} (ghi lúc ${before && clock(before.time)}); % ghi cuối trong phiên ${inside.at(-1)?.fiveHour?.used ?? 'không đổi'}`);
}

console.log('\n## Dự báo Cách B (không chỉnh)');
const old = await readHistory(backupDir);
const oldItems = buildItems(old).items;
const baseRows = runBacktest(oldItems, old.compactions);
const base = score(baseRows.filter((r) => r.a && r.b), 'b');
console.log(`Kiểm lại Việc 4 trên bản sao lưu: ${oldItems.length} lệnh, chấm ${base.n} (cả A và B có dự báo), trúng ${f(base.hit * 100, 1)}%, rộng trung vị ${f(base.widthMedian, 1)}×`);
const benchItems = buildItems(bench).items;
const compactions = [...old.compactions, ...bench.compactions];

function forecastTable(rows: Row[], pool: Item[]) {
  console.log(table(['Phiên', 'Lệnh', 'Khoảng USD', 'Rộng', 'Thật USD', 'Kết quả', 'Dự báo giữa', 'C₀ đoán', 'C₀ thật', 'N đoán', 'N thật', 'Mô hình lấy giá'],
    rows.map((r) => {
      const mine = benchItems.filter((i) => i.session === r.item.session);
      const index = mine.findIndex((i) => i.start === r.item.start) + 1;
      const past = pool.filter((i) => i.start < r.item.start && i.end <= r.item.start);
      const sameSession = past.filter((i) => i.session === r.item.session);
      const priceFrom = (sameSession.length ? sameSession : past).reduce((a, b) => (b.lastStep > a.lastStep ? b : a));
      const b = r.b!;
      const verdict = r.item.usd < b.lo ? 'trượt: thấp hơn' : r.item.usd > b.hi ? 'trượt: vượt trên' : 'TRÚNG';
      return [r.item.project.split('bench-').pop()!, index, `${f(b.lo, 4)} – ${f(b.hi, 4)}`, `${f(b.hi / b.lo, 1)}×`, f(r.item.usd, 4), verdict,
        f(r.center!.usd, 4), f(r.center!.c0), f(r.item.c0), f(r.center!.n, 1), r.item.n, priceFrom.model];
    })));
  console.log(`trúng ${rows.filter((r) => r.item.usd >= r.b!.lo && r.item.usd <= r.b!.hi).length}/${rows.length}`);
}
const pool = [...oldItems, ...benchItems];
const isBench = (r: Row) => benchItems.some((i) => i.session === r.item.session);
forecastTable(runBacktest(pool, compactions).filter(isBench), pool);
console.log('\n### Soi thêm: 2A khi KHÔNG cho học từ 1A');
const only2A = [...oldItems, ...benchItems.filter((i) => i.project.endsWith('2A'))];
forecastTable(runBacktest(only2A, compactions).filter(isBench), only2A);
