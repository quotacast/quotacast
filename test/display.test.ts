import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { batteryDue, bigCommand, isBloated, promptHash } from '../src/alerts.ts';
import { DEFAULTS, readConfig } from '../src/config.ts';
import { controlLine } from '../src/control.ts';
import { isPlanUser } from '../src/limits.ts';
import type { Forecast } from '../src/forecast.ts';
import { handleHook, readState, stateFile } from '../src/hooks.ts';
import { emptyMix } from '../src/percent.ts';
import { approx, percentSpan } from '../src/messages.ts';
import { statusLine } from '../src/statusline.ts';
import { learnAll, writeJson } from '../src/store.ts';

const projects = fileURLToPath(new URL('./fixtures/hook', import.meta.url));
const transcript = path.join(projects, 'du-an', 'cu.jsonl');
const start = Date.parse('2026-04-01T08:00:00Z');
const resetsAt = start / 1000 + 5 * 3600;
const now = new Date('2026-04-01T12:00:00Z');
const line = (minute: number, used: number) => JSON.stringify({ time: new Date(start + minute * 60_000 + 30_000).toISOString(), fiveHour: { used, resetsAt } });

/** Kho giả: học từ lịch sử giả, thêm các điểm % đủ để quy đổi, % hiện tại = used. */
async function withStore(used: number, run: (store: string) => Promise<void>, config: object = {}) {
  const store = await mkdtemp(path.join(tmpdir(), 'tf-d-'));
  try {
    await learnAll(projects, store);
    await writeFile(path.join(store, 'han-muc.jsonl'), [...Array.from({ length: 8 }, (_, i) => line(i * 6, i + 1)), line(238, used)].join('\n') + '\n');
    await writeFile(path.join(store, 'cau-hinh.json'), JSON.stringify(config));
    await run(store);
  } finally { await rm(store, { recursive: true, force: true }); }
}
const send = (store: string, prompt: string, at = now) =>
  handleHook({ hook_event_name: 'UserPromptSubmit', session_id: 'cu', transcript_path: transcript, prompt }, { store, now: at, projectsDir: projects });

test('lệnh lớn bị chặn một lần; gửi lại đúng lệnh đó thì chạy', () => withStore(99.9, async (store) => {
  const first = await send(store, 'LENH-BI-MAT lam het di');
  assert.equal(first!.decision, 'block');
  assert.match(first!.reason!, /send the exact same prompt again/);
  assert.ok(!(await readFile(stateFile(store, 'cu'), 'utf8')).includes('LENH-BI-MAT'));
  const other = await send(store, 'lệnh khác');
  assert.equal(other!.decision, 'block', 'lệnh khác vẫn bị hỏi');
  const again = await send(store, 'lệnh khác');
  assert.equal(again?.decision, undefined);
  assert.ok((await readState(store, 'cu')).mark);
}));

test('"đừng hỏi tôi": chỉ báo, không chặn; thông báo tiếng Anh theo cấu hình', () => withStore(99.9, async (store) => {
  const out = await send(store, 'x');
  assert.equal(out!.decision, undefined);
  assert.match(out!.systemMessage!, /ALMOST OUT[\s\S]*may use[\s\S]*left afterwards[\s\S]*\/tf dont-ask off/);
}, { dung_hoi_toi: true, ngon_ngu: 'en' }));

test('còn nhiều hạn mức và lệnh nhỏ thì im lặng', () => withStore(10, async (store) => {
  const out = await send(store, 'x');
  assert.equal(out!.systemMessage, undefined);
  assert.equal(out!.decision, undefined);
}));

test('pin yếu: mỗi mức một lần mỗi chu kỳ', async () => {
  const store = await mkdtemp(path.join(tmpdir(), 'tf-pin-'));
  try {
    const ask = (used: number, reset = 1000) => batteryDue(store, DEFAULTS, { used, resetsAt: reset });
    assert.equal(await ask(50), null);
    assert.equal(await ask(81), 19);
    assert.equal(await ask(85), null);
    assert.equal(await ask(91), 9);
    assert.equal(await ask(95), null);
    assert.equal(await ask(95, 2000), 5, 'chu kỳ mới; tụt qua hai mức chỉ báo một lần');
    assert.equal(await ask(96, 2000), null);
  } finally { await rm(store, { recursive: true, force: true }); }
});

test('số rất nhỏ viết "dưới 0,1"', () => {
  assert.equal(percentSpan('vi', 0.01, 0.05), 'dưới 0,1%');
  assert.equal(percentSpan('vi', 0.01, 0.4), 'dưới 0,1–0,4%');
  assert.equal(percentSpan('vi', 1.2, 9.5), '1,2–9,5%');
  assert.equal(percentSpan('en', 0.01, 0.05), 'under 0.1%');
  assert.equal(approx(percentSpan('vi', 0.01, 0.4)), 'dưới 0,1–0,4%');
  assert.equal(approx(percentSpan('vi', 1.2, 9.5)), '~1,2–9,5%');
});

test('ngưỡng lệnh lớn và việc phình', () => {
  assert.equal(bigCommand(DEFAULTS, 10, 50), null);
  assert.deepEqual(bigCommand(DEFAULTS, 20, 50), { left: 50, over: false });
  assert.deepEqual(bigCommand(DEFAULTS, 60, 50), { left: 50, over: true });
  const e = (usd: number) => ({ usd, mix: emptyMix() });
  const f = { hi: e(1) } as Forecast;
  const rough = { method: 'rough' as const, points: 9, perUSD: 5 };
  assert.equal(isBloated(DEFAULTS, rough, f, e(1.2)), false, 'nhích 1 điểm %: im lặng');
  assert.equal(isBloated(DEFAULTS, rough, f, e(2)), true);
  assert.equal(isBloated(DEFAULTS, { method: 'none', points: 0 }, f, e(1.3)), true);
  assert.equal(promptHash('s', '<pasted_content id="a">\nx\n</pasted_content id="a">'), promptHash('s', '<pasted_content id="b">\nx\n</pasted_content id="b">'));
});

const input = (used: number, session = 'cu', file = transcript) =>
  JSON.stringify({ session_id: session, transcript_path: file, rate_limits: { five_hour: { used_percentage: used, resets_at: resetsAt } } });
const plain = (s: string) => s.replace(/\u001b\[\d+m/g, '');
const colorOf = (s: string) => s.match(/^\u001b\[(\d+)m/)?.[1];

test('thanh trạng thái: đang chờ thì hiện lệnh tới và phần còn lại; đang chạy thì hiện khoảng của lệnh', () => withStore(10, async (store) => {
  const waiting = await statusLine(input(10), store, now, true, projects);
  assert.equal(colorOf(waiting), '2', 'bình thường thì màu nhạt');
  assert.match(plain(waiting), /^5h 10% \(resets \d\d:\d\d\) · next ~[\d.]+–[\d.]+% · left after ~[\d.]+(–[\d.]+)?% \(.*rough.*\)$/);
  assert.ok(plain(waiting).length < 110, plain(waiting));
  await send(store, 'x');
  assert.match(plain(await statusLine(input(10), store, now, true, projects)), / · task ~[\d.]+–[\d.]+% \(.*rough.*\)$/);
  await handleHook({ hook_event_name: 'Stop', session_id: 'cu', transcript_path: transcript }, { store, now, projectsDir: projects });
  assert.match(plain(await statusLine(input(10), store, now, true, projects)), /next/);
}));

test('việc tiếp theo trong dòng chốt gần nhất được dùng cho dự báo lúc chờ', () => withStore(10, async (store) => {
  const line = await statusLine(input(10, 'gia', path.join(projects, 'du-an', 'bao-gia.jsonl')), store, now, false, projects);
  assert.match(line, /next change (~|under )/);
}));

test('sắp cạn thì ⚠ và đổi màu; hook không chặn lệnh lớn nếu chưa vượt phần còn lại', () => withStore(60, async (store) => {
  const line = await statusLine(input(60), store, now, true, projects);
  assert.equal(colorOf(line), '33', plain(line));
  assert.match(plain(line), /⚠ next/);
  const out = await send(store, 'x');
  assert.equal(out?.decision, undefined);
  assert.equal(out?.systemMessage, undefined, 'lệnh lớn chỉ báo trên thanh trạng thái');
  assert.equal(colorOf(await statusLine(input(95), store, now, true, projects)), '31');
}, { nguong_lenh_lon: 0.05 }));

test('số hạn mức cũ hơn 7 ngày: thanh trạng thái và hook cùng hiện USD', () => withStore(10, async (store) => {
  const later = new Date(now.getTime() + 9 * 24 * 3600 * 1000);
  const noLimits = JSON.stringify({ session_id: 'gia', transcript_path: path.join(projects, 'du-an', 'bao-gia.jsonl') });
  const line = await statusLine(noLimits, store, later, false, projects);
  assert.match(line, /next change ~\$[\d.]+–[\d.]+/);
  assert.ok(!line.includes('%'), line);
  const out = await handleHook({ hook_event_name: 'Stop', session_id: 'gia', transcript_path: path.join(projects, 'du-an', 'bao-gia.jsonl') }, { store, now: later, projectsDir: projects });
  assert.match(out!.systemMessage!, /change.*\$/);
  assert.ok(!out!.systemMessage!.includes('%'));
  assert.equal(isPlanUser([{ time: now.toISOString(), fiveHour: { used: 1, resetsAt } }], now), true);
  assert.equal(isPlanUser([{ time: now.toISOString(), fiveHour: { used: 1, resetsAt } }], later), false);
}));

test('"/tf ..." được xử lý trên máy và bị chặn, không gửi tới mô hình', () => withStore(10, async (store) => {
  const tf = async (line: string) => (await send(store, line))!;
  const on = await tf('/tf dont-ask on');
  assert.equal(on.decision, 'block');
  assert.equal(on.hookSpecificOutput!.suppressOriginalPrompt, true);
  assert.equal((await readConfig(store)).dung_hoi_toi, true);
  await tf('/tf dont-ask off');
  assert.equal((await tf('/tf config big-command=0.01')).reason, '[token-forecast] Changed the big-command threshold to 0.01.');
  await tf('/tf config big-command=0.4');
  assert.equal((await tf('/tf config battery=off')).reason, '[token-forecast] Turned off the battery warning levels.');
  assert.equal((await tf('/tf cau-hinh ngon_ngu=vi')).reason, '[token-forecast] Đã đổi ngôn ngữ thành tiếng Việt.');
  assert.equal((await tf('/tf config big-command=0.4')).reason, '[token-forecast] Đã đổi ngưỡng lệnh lớn thành 0,4.');
  assert.equal((await tf('/tf cau-hinh ngon_ngu=en')).reason, '[token-forecast] Changed the language to English.');
  assert.match((await tf('/tf config')).reason!, /cau-hinh\.json\n[\s\S]*big-command\s+= 0\.4/, 'xem cả bảng');
  const config = await readConfig(store);
  assert.deepEqual([config.dung_hoi_toi, config.nguong_lenh_lon, config.muc_pin, config.ngon_ngu], [false, 0.4, [], 'en']);
  assert.match((await tf('/tf quota')).reason!, /5-hour limit/);
  assert.match((await tf('/tf labels')).reason!, /label/i);
  assert.match((await tf('/tf config constructor=1')).reason!, /Unknown/);
  assert.match((await tf('/tf')).reason!, /Commands:/);
  assert.equal((await readState(store, 'cu')).mark, undefined, '/tf không đặt mốc dự báo');
  assert.equal(controlLine('xem giúp /tf quota'), null);
  assert.equal(controlLine('/tf quota\nrồi sửa lỗi'), null, 'lời gửi nhiều dòng không bị nuốt');
  assert.equal(controlLine('/tfx'), null);
}));

test('trong lúc chạy: tiêu vượt cận trên thì báo một lần', () => withStore(40, async (store) => {
  const e = { usd: 0.001, mix: emptyMix() };
  // Mốc đặt trước các lượt của lệnh cuối trong lịch sử giả, với cận trên rất thấp.
  const mark = { time: new Date(start + 117 * 60_000).toISOString(), session: 'cu', forecast: { status: 'ok', min: e, lo: e, hi: e } };
  await writeJson(stateFile(store, 'cu'), { mark });
  const batch = () => handleHook({ hook_event_name: 'PostToolBatch', session_id: 'cu', transcript_path: transcript }, { store, now, projectsDir: projects });
  assert.match((await batch())!.systemMessage!, /larger than expected.*About 60% of the 5-hour limit left/);
  assert.equal(await batch(), null);
}, { phinh_diem: 0.1 }));
