import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { isBenchEnv, isBenchName, isBenchRecord } from '../src/bench.ts';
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

test('bench (hạn mức): mốc hạn mức gắn bench:true bị loại khỏi lịch sử thật của Claude Code', async () => {
  const store = await mkdtemp(path.join(tmpdir(), 'tf-bench-quota-'));
  try {
    const now = new Date(BASE);
    const resetSec = Math.floor((BASE + 4 * 3_600_000) / 1000);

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
