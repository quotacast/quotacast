import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readAntigravityHistory } from '../src/antigravity.ts';
import { parseAgUsage, readAgSamples, saveAgSample } from '../src/antigravity-quota.ts';
import { agIntervals, forecastAgNext, learnAgConversion } from '../src/antigravity-status.ts';
import { BENCH_MARKER_FILE, isBenchEnv, isBenchName, isBenchRecord } from '../src/bench.ts';
import { experimentText, NEW_SINCE, overallNew } from '../src/experiment.ts';
import { forecast, startOf, startStats, typical } from '../src/forecast.ts';
import { readHistory } from '../src/history.ts';
import type { Mark } from '../src/hooks.ts';
import { current, parseStatus, readSamples, saveSample } from '../src/limits.ts';
import { digests } from '../src/records.ts';
import { combine, learnAll, learnable } from '../src/store.ts';

const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const BASE = Date.parse('2026-12-04T08:00:00Z');
const atMin = (m: number) => new Date(BASE + m * 60_000).toISOString();

test('bench: nhận diện đúng tên dự án/phiên bench và biến môi trường, không bắt nhầm dự án thật', () => {
  for (const name of ['tf-bench', 'bench', 'bench-1A', 'bench-2A', 'bench-1T', 'bench-2T', 'plugin-test', 'C--Users-x-bench-1A', 'C--work-tf-bench']) {
    assert.equal(isBenchName(name), true, `phải nhận diện bench: ${name}`);
  }
  for (const real of ['quotacast-public', 'token-forecast', 'du-an-mau', 'v119-work', 'conv-mock-001', 'benchmark-app']) {
    assert.equal(isBenchName(real), false, `không được bắt nhầm dự án thật: ${real}`);
  }
  assert.equal(isBenchEnv({ QUOTACAST_BENCH: '1' }), true);
  assert.equal(isBenchEnv({ QUOTACAST_BENCH: 'true' }), true);
  assert.equal(isBenchEnv({ QUOTACAST_BENCH: '0' }), false);
  assert.equal(isBenchEnv({}), false);
  // Dự án thật dù gắn topic=bench vẫn KHÔNG bị coi là bản ghi bài test.
  assert.equal(isBenchRecord({ project: 'quotacast-public', session: 's1' }), false);
  assert.equal(isBenchRecord({ project: 'quotacast-public', session: 's1', bench: true }), true);
});

test('bench (Claude Code): dữ liệu bench cực đoan không làm lệch startStats, typical, errorRatios, widening và forecast', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'tf-bench-claude-'));
  try {
    const makeRows = (session: string, startMin: number, count: number, stepsPerCmd: number, c0: number, cwd: string) => {
      const rows: string[] = [];
      for (let i = 0; i < count; i++) {
        const m = startMin + i * 5;
        const pid = `${session}-p${i}`;
        rows.push(JSON.stringify({
          type: 'user', sessionId: session, timestamp: atMin(m), promptId: pid, promptSource: 'typed', cwd,
          message: { content: 'sửa file src/a.ts giúp tôi' },
        }));
        for (let k = 0; k < stepsPerCmd; k++) {
          const read = k === 0 ? Math.round(c0 * 0.5) : c0 + (k - 1) * 1500;
          const write1h = k === 0 ? Math.round(c0 * 0.5) : 1500;
          rows.push(JSON.stringify({
            type: 'assistant', sessionId: session, timestamp: atMin(m + k * 0.2 + 0.1), requestId: `r-${pid}-${k}`, cwd,
            message: {
              id: `m-${pid}-${k}`, model: 'claude-sonnet-5-5',
              usage: {
                input_tokens: 10, output_tokens: 400,
                cache_creation_input_tokens: write1h,
                cache_read_input_tokens: read,
                cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: write1h },
              },
              content: [{ type: 'text', text: 'ok' }],
            },
          }));
        }
      }
      return rows.join('\n') + '\n';
    };

    // Dự án thật: 35 lệnh ổn định (C₀ = 20k, N = 2).
    await mkdir(path.join(root, 'C--work-du-an-that'), { recursive: true });
    await writeFile(path.join(root, 'C--work-du-an-that', 's-real.jsonl'), makeRows('s-real', 0, 35, 2, 20_000, '/work/du-an-that'));

    const cleanReport = await readHistory(root);
    const cleanData = combine(digests(cleanReport), []);
    const cleanPast = cleanData.records.filter(learnable);

    // Thêm 25 lệnh bench cực đoan (C₀ = 400k, N = 25) ở thư mục bench-1A và plugin-test.
    await mkdir(path.join(root, 'C--work-bench-1A'), { recursive: true });
    await writeFile(path.join(root, 'C--work-bench-1A', 's-bench.jsonl'), makeRows('s-bench', 2, 20, 25, 400_000, '/work/bench-1A'));
    await mkdir(path.join(root, 'C--work-plugin-test'), { recursive: true });
    await writeFile(path.join(root, 'C--work-plugin-test', 's-pt.jsonl'), makeRows('s-pt', 3, 5, 1, 500_000, '/work/plugin-test'));

    const mixedReport = await readHistory(root);
    const mixedData = combine(digests(mixedReport), []);
    const mixedPast = mixedData.records.filter(learnable);

    // Số lượng và kết quả startStats / typical / forecast phải Y HỆT nhau!
    assert.equal(mixedPast.length, cleanPast.length);
    assert.deepEqual(startStats(mixedPast), startStats(cleanPast));
    assert.deepEqual(typical(mixedPast), typical(cleanPast));

    const nowIso = atMin(300);
    const startClean = startOf(cleanPast, 's-new', [], nowIso)!;
    const startMixed = startOf(mixedPast, 's-new', [], nowIso)!;
    assert.deepEqual(startMixed, startClean);

    const fClean = forecast(cleanPast, startClean)!;
    const fMixed = forecast(mixedPast, startMixed)!;
    assert.equal(fMixed.lo!.usd, fClean.lo!.usd);
    assert.equal(fMixed.hi!.usd, fClean.hi!.usd);

    // overallNew mặc định loại bỏ bench -> số lệnh chấm không bị đội lên bởi 25 lệnh bench.
    const [beforeMixed] = overallNew(mixedData.records, [], NEW_SINCE);
    const [beforeClean] = overallNew(cleanData.records, [], NEW_SINCE);
    assert.equal(beforeMixed![1].n, beforeClean![1].n);
    const [withBench] = overallNew(mixedData.records, [], NEW_SINCE, '9999', undefined, true);
    assert.ok(withBench![1].n > beforeClean![1].n, 'khi bật includeBench=true mới tính gộp lệnh bench');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('bench (Antigravity): hội thoại gắn .quotacast-bench hoặc tên bench-* không làm lệch forecastAgNext', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'tf-bench-ag-'));
  try {
    const writeConv = async (convId: string, startMin: number, count: number, stepsPerCmd: number, c0: number, marker = false) => {
      const convDir = path.join(root, convId);
      const logsDir = path.join(convDir, '.system_generated', 'logs');
      await mkdir(logsDir, { recursive: true });
      if (marker) await writeFile(path.join(convDir, BENCH_MARKER_FILE), 'bench\n', 'utf8');
      const rows: string[] = [];
      let idx = 0;
      for (let i = 0; i < count; i++) {
        const m = startMin + i * 5;
        rows.push(JSON.stringify({ step_index: idx++, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', created_at: atMin(m), content: 'kiểm tra giúp tôi' }));
        for (let k = 0; k < stepsPerCmd; k++) {
          rows.push(JSON.stringify({
            step_index: idx++, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE',
            created_at: atMin(m + k * 0.1 + 0.05), model: 'gemini-4-neon-high',
            input_tokens: k === 0 ? c0 : 2000,
            cache_read_tokens: k === 0 ? 0 : c0 + (k - 1) * 2000,
            output_tokens: 400,
          }));
        }
      }
      await writeFile(path.join(logsDir, 'transcript.jsonl'), rows.join('\n') + '\n', 'utf8');
    };

    // Lịch sử thật: 10 lệnh nhẹ (C₀ = 15k, N = 2).
    await writeConv('11111111-real-0001', 0, 10, 2, 15_000, false);
    const conv = { method: 'rough' as const, points: 3, perMillionTokens: 1.0 };
    const cleanReport = await readAntigravityHistory(root);
    const fcClean = forecastAgNext(cleanReport, 'Gemini Models', conv, new Date(atMin(100)), 20, { conversationId: 'conv-new' })!;

    // Thêm 2 hội thoại bench cực nặng (1 bằng tên bench-1A, 1 bằng file .quotacast-bench).
    await writeConv('bench-1A', 1, 15, 30, 500_000, false);
    await writeConv('22222222-marked-bench', 2, 15, 25, 450_000, true);

    const mixedReport = await readAntigravityHistory(root);
    const fcMixed = forecastAgNext(mixedReport, 'Gemini Models', conv, new Date(atMin(100)), 20, { conversationId: 'conv-new' })!;

    assert.equal(fcMixed.c0, fcClean.c0);
    assert.equal(fcMixed.commands, fcClean.commands);
    assert.equal(fcMixed.lo, fcClean.lo);
    assert.equal(fcMixed.hi, fcClean.hi);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('bench (hạn mức): mốc hạn mức gắn bench:true bị loại khỏi lịch sử thật ở cả Claude Code và Antigravity', async () => {
  const store = await mkdtemp(path.join(tmpdir(), 'tf-bench-quota-'));
  try {
    const now = new Date(BASE);
    const resetSec = Math.floor((BASE + 4 * 3_600_000) / 1000);
    const resetIso = new Date(resetSec * 1000).toISOString();

    // Claude Code: ghi 1 mốc thật (20%) và 1 mốc bench (95%).
    const realClaude = parseStatus(JSON.stringify({ rate_limits: { five_hour: { used_percentage: 20, resets_at: resetSec } } }), now)!;
    const benchClaude = parseStatus(JSON.stringify({ rate_limits: { five_hour: { used_percentage: 95, resets_at: resetSec } } }), new Date(BASE + 60_000), { bench: true })!;
    assert.equal(benchClaude.bench, true);
    await saveSample(store, realClaude);
    await saveSample(store, benchClaude);

    const claudeReal = await readSamples(store);
    assert.equal(claudeReal.length, 1);
    assert.equal(current(claudeReal, 'fiveHour', now)!.used, 20);
    assert.equal((await readSamples(store, { includeBench: true })).length, 2);

    // Antigravity: ghi 2 mốc thật (5% -> 6%) và 1 mốc bench (90%) ở giữa.
    const makeAg = (rem: number) => JSON.stringify({
      status: 'SUCCESS',
      command: { data: { groups: [{ name: 'Gemini Models', buckets: [{ id: 'gemini-5h', window: '5h', remaining_fraction: rem, reset_time: resetIso }] }] } },
    });
    const ag1 = parseAgUsage(makeAg(0.95), now)!;
    const agBench = parseAgUsage(makeAg(0.10), new Date(BASE + 30_000), { bench: true })!;
    const ag2 = parseAgUsage(makeAg(0.94), new Date(BASE + 120_000))!;
    await saveAgSample(store, ag1);
    await saveAgSample(store, agBench);
    await saveAgSample(store, ag2);

    const agReal = await readAgSamples(store);
    assert.equal(agReal.length, 2);
    assert.equal((await readAgSamples(store, { includeBench: true })).length, 3);

    // Kiểm tra agIntervals cũng tự lọc mốc bench nếu truyền mảng lẫn vào bộ nhớ.
    const turns = [{
      time: new Date(BASE + 60_000).toISOString(), usd: 0, key: 'k1', sessionId: 's1', commandId: 'c1',
      model: 'gemini-4-neon-high', usage: { input: 100_000, output: 10_000, write5m: 0, write1h: 0, read: 890_000, webSearches: 0 },
    }];
    const spans = agIntervals([ag1, agBench, ag2], turns, 'Gemini Models');
    assert.equal(spans.length, 1);
    assert.ok(Math.abs(spans[0]!.rise - 1.0) < 1e-6);
    const conv = learnAgConversion(spans);
    assert.equal(conv.method, 'rough');
    if (conv.method === 'rough') assert.ok(Math.abs(conv.perMillionTokens - 1.0) < 1e-6);
  } finally {
    await rm(store, { recursive: true, force: true });
  }
});

test('bien-so --tu: lọc đúng cả lệnh mới lẫn liveScore theo mốc thời gian', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'tf-tu-root-'));
  const store = await mkdtemp(path.join(tmpdir(), 'tf-tu-store-'));
  try {
    const rows: string[] = [];
    for (let i = 0; i < 36; i++) {
      const m = i * 5;
      const pid = `p${i}`;
      rows.push(JSON.stringify({
        type: 'user', sessionId: 's-tu', timestamp: atMin(m), promptId: pid, promptSource: 'typed', cwd: '/work/real-app',
        message: { content: 'check module' },
      }));
      for (let k = 0; k < 2; k++) {
        rows.push(JSON.stringify({
          type: 'assistant', sessionId: 's-tu', timestamp: atMin(m + k * 0.2 + 0.1), requestId: `r-${pid}-${k}`, cwd: '/work/real-app',
          message: {
            id: `m-${pid}-${k}`, model: 'claude-sonnet-5-5',
            usage: { input_tokens: 10, output_tokens: 400, cache_creation_input_tokens: 1500, cache_read_input_tokens: 20_000, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 1500 } },
            content: [{ type: 'text', text: 'ok' }],
          },
        }));
      }
    }
    await mkdir(path.join(root, 'C--work-real-app'), { recursive: true });
    await writeFile(path.join(root, 'C--work-real-app', 's-tu.jsonl'), rows.join('\n') + '\n');

    await learnAll(root, store);
    const data = combine(digests(await readHistory(root)), []);
    const past = data.records.slice(0, 32);
    const sampleFc = forecast(past, startOf(past, 's-tu', [], atMin(160))!)!;
    const oldMark: Mark = { time: atMin(160), session: 's-tu', forecast: sampleFc };
    const newMark: Mark = { time: atMin(175), session: 's-tu', forecast: sampleFc };
    await writeFile(path.join(store, 'moc.jsonl'), `${JSON.stringify(oldMark)}\n${JSON.stringify(newMark)}\n`, 'utf8');

    const cutoff = atMin(170);
    const txt = experimentText(data, [oldMark, newMark], cutoff);
    assert.ok(txt.includes(`Lệnh mới: từ ${cutoff}.`), 'phải hiện đầy đủ mốc ISO --tu');
    assert.match(txt, /Dự báo thật đã đặt lúc gửi lệnh: 1 lệnh/, 'chỉ tính mark sau mốc --tu, bỏ mark cũ');

    const cliOut = execFileSync(process.execPath, [cli, 'bien-so', '--kho', store, '--tu', cutoff], { encoding: 'utf8' });
    assert.ok(cliOut.includes(`Lệnh mới: từ ${cutoff}.`));
    assert.match(cliOut, /Dự báo thật đã đặt lúc gửi lệnh: 1 lệnh/);
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(store, { recursive: true, force: true });
  }
});
