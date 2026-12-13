import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readAntigravityHistory } from '../src/antigravity.ts';
import { agStoreFile, type AgQuotaSample } from '../src/antigravity-quota.ts';
import {
  agIntervals,
  agStatusLineFull,
  forecastAgNext,
  learnAgConversion,
  modelGroupName,
} from '../src/antigravity-status.ts';
import { DEFAULTS } from '../src/config.ts';

const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const BASE = Date.parse('2026-12-13T17:00:00Z');
const atMin = (m: number) => new Date(BASE + m * 60_000).toISOString();
const RESET_5H = Math.floor((BASE + 4 * 3_600_000) / 1000);
const RESET_WK = Math.floor((BASE + 6 * 24 * 3_600_000) / 1000);

function sampleAt(min: number, g5h: number, gWk: number, t5h = 0, tWk = 0): AgQuotaSample {
  return {
    provider: 'antigravity',
    time: atMin(min),
    groups: [
      {
        name: 'Gemini Models',
        fiveHour: { id: 'gemini-5h', window: '5h', used: g5h, ...(g5h > 0 && { resetsAt: RESET_5H }) },
        weekly: { id: 'gemini-weekly', window: 'weekly', used: gWk, ...(gWk > 0 && { resetsAt: RESET_WK }) },
      },
      {
        name: 'Claude and GPT models',
        fiveHour: { id: '3p-5h', window: '5h', used: t5h, ...(t5h > 0 && { resetsAt: RESET_5H }) },
        weekly: { id: '3p-weekly', window: 'weekly', used: tWk, ...(tWk > 0 && { resetsAt: RESET_WK }) },
      },
    ],
  };
}

async function makeMockBrain(
  commands: { min: number; model: string; steps: { inTok: number; readTok: number; outTok: number }[] }[],
): Promise<{ root: string; cleanup: () => Promise<void> }> {
  const root = await mkdtemp(path.join(tmpdir(), 'tf-ag-status-'));
  const logsDir = path.join(root, 'conv-mock-001', '.system_generated', 'logs');
  await mkdir(logsDir, { recursive: true });
  const rows: string[] = [];
  let idx = 0;
  for (const cmd of commands) {
    rows.push(JSON.stringify({
      step_index: idx++,
      source: 'USER_EXPLICIT',
      type: 'USER_INPUT',
      status: 'DONE',
      created_at: atMin(cmd.min),
      content: 'mock task',
    }));
    cmd.steps.forEach((s, k) => {
      rows.push(JSON.stringify({
        step_index: idx++,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: atMin(cmd.min + k * 0.5 + 0.1),
        model: cmd.model,
        input_tokens: s.inTok,
        cache_read_tokens: s.readTok,
        output_tokens: s.outTok,
      }));
    });
  }
  await writeFile(path.join(logsDir, 'transcript.jsonl'), rows.join('\n') + '\n', 'utf8');
  return { root, cleanup: () => rm(root, { recursive: true, force: true }) };
}

test('agy status: hiệu chuẩn số thực từ 2 mốc cùng cửa sổ 5h (kể cả mô hình chưa có giá USD) và hiện dự báo 1 dòng', async () => {
  // Mô hình gemini-4-neon-high chưa có giá USD, tổng 1.000.000 token giữa phút 10 và phút 20 -> tăng đúng 1.5% (từ 6.6187% lên 8.1187%).
  const mock = await makeMockBrain([
    { min: 2, model: 'gemini-4-neon-high', steps: [{ inTok: 15_000, readTok: 0, outTok: 500 }, { inTok: 5_000, readTok: 15_000, outTok: 500 }] },
    { min: 12, model: 'gemini-4-neon-high', steps: [{ inTok: 100_000, readTok: 400_000, outTok: 5_000 }, { inTok: 95_000, readTok: 395_000, outTok: 5_000 }] },
  ]);
  try {
    const report = await readAntigravityHistory(mock.root);
    const samples = [
      sampleAt(10, 6.618714332580566, 9.288668632507324),
      sampleAt(20, 8.118714332580566, 9.488668632507324),
    ];

    const spans = agIntervals(samples, report.timeline, 'Gemini Models');
    assert.equal(spans.length, 1);
    assert.equal(spans[0]!.clean, true);
    assert.equal(spans[0]!.tokens, 1_000_000);
    assert.ok(Math.abs(spans[0]!.rise - 1.5) < 1e-9);

    const conv = learnAgConversion(spans);
    assert.equal(conv.method, 'rough');
    if (conv.method === 'rough') assert.ok(Math.abs(conv.perMillionTokens - 1.5) < 1e-9);

    const fc = forecastAgNext(report, 'Gemini Models', conv, new Date(atMin(21)));
    assert.ok(fc && fc.lo > 0 && fc.hi >= fc.lo);

    const out = agStatusLineFull(samples, report, DEFAULTS, new Date(atMin(21)));
    assert.equal(out.warn, false);
    assert.match(out.line, /^Gemini: 5h 8,1% \(đặt lại \d\d:\d\d\) · tuần 9,5% · lệnh tới ~.+% · còn lại ~.+%$/);
    assert.ok(!out.line.includes('Claude'), 'nhóm Claude/GPT ở 0% phải được tự động ẩn');
    assert.equal(out.line.split('\n').length, 1);
  } finally {
    await mock.cleanup();
  }
});

test('agy status: chưa đủ mốc (1 mốc hoặc 0% chênh lệch hoặc không có token cục bộ) thì không tự đoán', async () => {
  const mock = await makeMockBrain([
    { min: 2, model: 'gemini-4-neon-high', steps: [{ inTok: 15_000, readTok: 0, outTok: 500 }] },
  ]);
  try {
    const report = await readAntigravityHistory(mock.root);

    // Chỉ có 1 mốc -> chưa hiệu chuẩn.
    const oneSample = [sampleAt(10, 8.2, 9.4)];
    assert.equal(learnAgConversion(agIntervals(oneSample, report.timeline, 'Gemini Models')).method, 'none');
    const out1 = agStatusLineFull(oneSample, report, DEFAULTS, new Date(atMin(11)));
    assert.equal(out1.warn, false);
    assert.match(out1.line, /^Gemini: 5h 8,2% \(đặt lại \d\d:\d\d\) · tuần 9,4% · \(cần thêm mốc % để dự báo lệnh tới\)$/);

    // 2 mốc nhưng 0% chênh lệch -> không tự đoán.
    const flatSamples = [sampleAt(10, 8.2, 9.4), sampleAt(20, 8.2, 9.4)];
    assert.equal(learnAgConversion(agIntervals(flatSamples, report.timeline, 'Gemini Models')).method, 'none');

    // 2 mốc có tăng % nhưng không có token nào phát sinh giữa 2 mốc (dùng ở ngoài) -> không dùng để học.
    const externalSamples = [sampleAt(10, 8.2, 9.4), sampleAt(20, 10.5, 9.8)];
    const spans = agIntervals(externalSamples, report.timeline, 'Gemini Models');
    assert.equal(spans.length, 1);
    assert.equal(spans[0]!.external, true);
    assert.equal(spans[0]!.clean, false);
    assert.equal(learnAgConversion(spans).method, 'none');
  } finally {
    await mock.cleanup();
  }
});

test('agy status: ẩn nhóm 0%, hiện dòng gọn khi tất cả đều 0%, và tách riêng từng nhóm khi cả 2 cùng có phát sinh', async () => {
  const allZero = [sampleAt(10, 0, 0, 0, 0)];
  const outZero = agStatusLineFull(allZero, null, DEFAULTS, new Date(atMin(11)));
  assert.equal(outZero.warn, false);
  assert.match(outZero.line, /tất cả nhóm 0%/);

  // Cả 2 nhóm đều > 0%: hiện cả Gemini và Claude/GPT trên cùng 1 dòng, mỗi nhóm tự hiệu chuẩn riêng.
  const bothActive = [sampleAt(10, 12.4, 20.1, 3.5, 5.0)];
  const outBoth = agStatusLineFull(bothActive, null, DEFAULTS, new Date(atMin(11)));
  assert.match(outBoth.line, /^Gemini: 5h 12,4% .+ \| Claude\/GPT: 5h 3,5% /);
  assert.equal(modelGroupName('gemini-4-neon-high'), 'Gemini Models');
  assert.equal(modelGroupName('claude-sonnet-5-5'), 'Claude and GPT models');
  assert.equal(modelGroupName('unknown-local'), '');
});

test('agy status: tự gắn ⚠ khi hạn mức 5h còn ≤ 20% HOẶC lệnh tới ngốn ≥ 25% phần còn lại', async () => {
  const mock = await makeMockBrain([
    // Mỗi lệnh ~200k token; giữa phút 10..20 chạy 1 lệnh 200k token làm tăng 10% -> dự báo lệnh tới sẽ rất lớn (vượt 25% phần còn lại).
    { min: 12, model: 'gemini-4-neon-high', steps: [{ inTok: 100_000, readTok: 95_000, outTok: 5_000 }] },
  ]);
  try {
    const report = await readAntigravityHistory(mock.root);

    // Trường hợp 1: hạn mức 5h còn 18% (<= 20%) dù chưa hiệu chuẩn -> phải gắn ⚠.
    const lowSamples = [sampleAt(10, 82, 40)];
    const lowOut = agStatusLineFull(lowSamples, report, DEFAULTS, new Date(atMin(11)));
    assert.equal(lowOut.warn, true);
    assert.ok(lowOut.line.startsWith('⚠ Gemini: 5h 82%'));

    // Trường hợp 2: hạn mức 5h còn tận 80% (> 20%), nhưng lệnh tới dự kiến (cận trên) >= 25% phần còn lại (>= 20%) -> phải gắn ⚠.
    const heavySamples = [
      sampleAt(10, 10, 10),
      sampleAt(20, 20, 12), // 200k token ngốn 10% -> cận trên WIDE 6x ~60% >= 25% * 80% (= 20%)
    ];
    const heavyOut = agStatusLineFull(heavySamples, report, DEFAULTS, new Date(atMin(21)));
    assert.equal(heavyOut.warn, true);
    assert.ok(heavyOut.line.startsWith('⚠ Gemini: 5h 20%'));
    assert.match(heavyOut.line, /lệnh tới ~.+% · còn lại ~.+%/);
  } finally {
    await mock.cleanup();
  }
});

test('agy status: từ 30 khoảng sạch chuyển sang hồi quy 4 loại token (nonNegativeFit) và lệnh CLI statusline chạy đúng', async () => {
  // Tạo 30 khoảng sạch giả lập để kiểm tra nhánh weights.
  const intervals = Array.from({ length: 30 }, (_, i) => ({
    resetsAt: RESET_5H,
    from: BASE + i * 60_000,
    to: BASE + (i + 1) * 60_000,
    rise: 0.5 + (i % 3) * 0.25,
    mix: { read: 500_000, write: 0, input: 100_000 * ((i % 3) + 1), output: 10_000 },
    tokens: 510_000 + 100_000 * ((i % 3) + 1),
    external: false,
    clean: true,
  }));
  const conv = learnAgConversion(intervals);
  assert.equal(conv.method, 'weights');
  assert.equal(conv.points, 30);

  // Kiểm tra lệnh CLI `statusline --provider antigravity` trên kho & brain giả lập.
  const nowMs = Date.now();
  const store = await mkdtemp(path.join(tmpdir(), 'tf-ag-cli-sl-'));
  const brain = await mkdtemp(path.join(tmpdir(), 'tf-ag-cli-br-'));
  try {
    const logsDir = path.join(brain, 'conv-cli', '.system_generated', 'logs');
    await mkdir(logsDir, { recursive: true });
    const t1 = new Date(nowMs - 10 * 60_000).toISOString();
    const tTurn = new Date(nowMs - 5 * 60_000).toISOString();
    const t2 = new Date(nowMs - 1 * 60_000).toISOString();
    const resetFuture = Math.floor((nowMs + 3 * 3_600_000) / 1000);

    await writeFile(
      path.join(logsDir, 'transcript.jsonl'),
      [
        JSON.stringify({ step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', created_at: tTurn, content: 'test' }),
        JSON.stringify({ step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', created_at: tTurn, model: 'gemini-4-neon-high', input_tokens: 50_000, cache_read_tokens: 450_000, output_tokens: 2_000 }),
      ].join('\n') + '\n',
      'utf8',
    );
    const s1: AgQuotaSample = {
      provider: 'antigravity',
      time: t1,
      groups: [
        { name: 'Gemini Models', fiveHour: { id: 'gemini-5h', window: '5h', used: 5.0, resetsAt: resetFuture }, weekly: { id: 'gemini-weekly', window: 'weekly', used: 8.0, resetsAt: resetFuture + 86400 } },
        { name: 'Claude and GPT models', fiveHour: { id: '3p-5h', window: '5h', used: 0 }, weekly: { id: '3p-weekly', window: 'weekly', used: 0 } },
      ],
    };
    const s2: AgQuotaSample = {
      provider: 'antigravity',
      time: t2,
      groups: [
        { name: 'Gemini Models', fiveHour: { id: 'gemini-5h', window: '5h', used: 5.8, resetsAt: resetFuture }, weekly: { id: 'gemini-weekly', window: 'weekly', used: 8.1, resetsAt: resetFuture + 86400 } },
        { name: 'Claude and GPT models', fiveHour: { id: '3p-5h', window: '5h', used: 0 }, weekly: { id: '3p-weekly', window: 'weekly', used: 0 } },
      ],
    };
    await writeFile(agStoreFile(store), `${JSON.stringify(s1)}\n${JSON.stringify(s2)}\n`, 'utf8');

    const line = execFileSync(process.execPath, [cli, 'statusline', '--provider', 'antigravity', '--kho', store, '--dir', brain], { encoding: 'utf8' }).trim();
    assert.equal(line.split('\n').length, 1);
    assert.match(line, /^Gemini: 5h 5,8% \(đặt lại \d\d:\d\d\) · tuần 8,1% · lệnh tới ~.+% · còn lại ~.+%$/);
    assert.ok(!line.includes('Claude'));
  } finally {
    await rm(store, { recursive: true, force: true });
    await rm(brain, { recursive: true, force: true });
  }
});
