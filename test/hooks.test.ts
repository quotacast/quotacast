import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { safeTranscript } from '../src/history.ts';
import { handleHook, isMachinePrompt, readState } from '../src/hooks.ts';
import { labelStats, labelText } from '../src/label-stats.ts';
import { finalLabel, topicOf } from '../src/labels.ts';
import { newPolicy, oldPolicy, overhead, ruleSection } from '../src/overhead.ts';
import { learnAll, loadDataset } from '../src/store.ts';

const projects = fileURLToPath(new URL('./fixtures/hook', import.meta.url));
const transcript = (name: string) => path.join(projects, 'du-an', `${name}.jsonl`);
const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const now = new Date('2026-04-01T12:00:00Z');
let store = '';
before(async () => { store = await mkdtemp(path.join(tmpdir(), 'tf-hook-')); await learnAll(projects, store); });
after(async () => { await rm(store, { recursive: true, force: true }); });

const stop = (name: string, session: string, extra = {}) =>
  handleHook({ hook_event_name: 'Stop', session_id: session, transcript_path: transcript(name), ...extra }, { store, now, projectsDir: projects });

test('gửi lệnh: chèn một dòng nhắc ngắn và đặt mốc dự báo', async () => {
  assert.equal(safeTranscript(path.join(projects, '..', 'ngoai.jsonl'), projects), undefined);
  assert.equal(safeTranscript(path.join(projects, 'du-an', 'khong-phai.txt'), projects), undefined);
  assert.equal(safeTranscript(transcript('thieu'), projects), path.resolve(transcript('thieu')));
  const out = await handleHook({ hook_event_name: 'UserPromptSubmit', session_id: 'thieu', transcript_path: transcript('thieu'), prompt: 'NOI-DUNG-BI-MAT moi' }, { store, now, projectsDir: projects });
  const line = out!.hookSpecificOutput!.additionalContext!;
  assert.ok(line.startsWith('[tf]') && !line.includes('\n') && line.length < 260);
  assert.equal(line, '[tf] tam (CLAUDE.md)', 'lệnh trước thiếu dòng tạm');
  const { mark } = await readState(store, 'thieu');
  assert.equal(mark!.forecast!.status, 'ok');
  assert.ok(mark!.forecast!.lo!.usd < mark!.forecast!.hi!.usd);
});

test('tin máy tự gửi và /usage, /clear không đặt mốc', async () => {
  for (const prompt of ['<task-notification>x', '/usage', '/clear']) {
    assert.equal(isMachinePrompt(prompt), true);
    assert.equal(await handleHook({ hook_event_name: 'UserPromptSubmit', session_id: 'm', prompt }, { store, now }), null);
  }
  assert.equal(isMachinePrompt('sửa lỗi này'), false);
  assert.deepEqual(await readState(store, 'm'), {});
});

test('bật bổ sung nhãn: thiếu dòng tạm thì yêu cầu đúng một lần; mặc định tắt', async () => {
  assert.equal(await stop('thieu', 'tat'), null, 'mặc định tắt');
  await writeFile(path.join(store, 'cau-hinh.json'), '{"bo_sung_nhan":true}');
  const first = await stop('thieu', 'thieu');
  assert.equal(first!.decision, 'block');
  assert.ok(first!.reason!.includes('[tf] tam:'));
  assert.equal(await stop('thieu', 'thieu'), null, 'không hỏi lần hai');
  await rm(path.join(store, 'trang-thai', 'thieu.json'), { force: true });
  assert.equal(await stop('thieu', 'thieu', { stop_hook_active: true }), null);
  assert.equal(await stop('thieu', 'thieu', { last_assistant_message: '[tf] tam: type=fix topic=new' }), null);
  await rm(path.join(store, 'cau-hinh.json'));
});

test('lệnh không dùng công cụ không bị bắt bổ sung', async () => {
  assert.equal(await stop('khong-cong-cu', 'khong'), null);
});

test('có đề xuất việc tiếp theo thì báo giá bằng khoảng (chưa có % thì dùng USD)', async () => {
  const out = await stop('bao-gia', 'gia');
  assert.match(out!.systemMessage!, /change.*~\$\d+\.\d+–\d+\.\d+/);
});

test('kho chỉ có số và mã; đo nhãn đếm đúng', async () => {
  const walk = async (d: string): Promise<string[]> => (await Promise.all((await readdir(d)).map(async (n) => {
    const f = path.join(d, n);
    return (await stat(f)).isDirectory() ? walk(f) : [await readFile(f, 'utf8')];
  }))).flat();
  assert.ok(!(await walk(store)).join('').includes('NOI-DUNG-BI-MAT'));
  const s = labelStats((await loadDataset(store)).records);
  assert.deepEqual([s.commands, s.missingDraft, s.needed, s.neededMissing, s.intents['chua-ro-y-dinh']], [43, 43, 42, 42, 43], 'dòng chốt không phải nguồn ý định');
  const records = (await loadDataset(store)).records;
  const topics = new Set(records.map((r) => finalLabel(r.labels)?.topic).filter(Boolean));
  assert.ok(topics.has('display') && !topics.has('giao-dien'), 'tên cũ được quy đổi khi đọc');
  assert.deepEqual(['du-bao-hien-thi', 'hooks', 'la-hoac'].map(topicOf), ['display', 'hooks', 'new']);
});

test('lệnh hook: đầu vào hỏng vẫn thoát bình thường và không in nội dung', async () => {
  await writeFile(path.join(store, 'x'), '');
  const run = spawnSync(process.execPath, [cli, 'hook', '--kho', store], { input: 'NOI-DUNG-BI-MAT{', encoding: 'utf8' });
  assert.equal(run.status, 0);
  assert.equal(run.stdout, '');
  assert.ok(!run.stderr.includes('NOI-DUNG'));
});

test('chi phí của chính công cụ: tính được, tăng theo tỷ lệ phải bổ sung nhãn', async () => {
  const records = (await loadDataset(store)).records;
  const rule = ruleSection('13. Khac\n\nx\n\n14. Nhãn [tf] (x)\n\n- dong mot\n');
  assert.ok(rule.startsWith('14. Nhãn') && rule.includes('dong mot'));
  const none = overhead(records, rule, oldPolicy(0)), all = overhead(records, rule, oldPolicy(1));
  assert.ok(none.share > 0 && all.share > none.share);
  assert.equal(none.parts.retry, 0);
  const now = overhead(records, rule, newPolicy(0.2, 0, 0));
  assert.ok(now.parts.retry === 0 && now.parts.reminder < none.parts.reminder);
});
