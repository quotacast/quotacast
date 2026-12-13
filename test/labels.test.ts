import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { commandNames, shellWrites } from '../src/actions.ts';
import { areaOf } from '../src/auto-label.ts';
import { handleHook } from '../src/hooks.ts';
import { labelStats, labelText } from '../src/label-stats.ts';
import { INTERACTIONS } from '../src/labels.ts';
import { intentOf, parseLabels } from '../src/labels.ts';
import { AREA_CODE, INTENTS, MACHINE_CODE, outgoing, RECORD_FIELDS } from '../src/privacy.ts';
import { MODELS } from '../src/pricing.ts';
import { languageOf } from '../src/signals.ts';
import { buildPayload, readIds, resetIds } from '../src/telemetry.ts';
import { runControl } from '../src/control.ts';
import { ruleSection } from '../src/overhead.ts';
import { typeOf, type CommandRecord, type Digest } from '../src/records.ts';
import { loadDataset, readDigests, refreshSession, writeJson } from '../src/store.ts';

// Dữ liệu GIẢ, tạo ngay trong thư mục tạm.
const CWD = '/gia/du-an';
const t = (m: number, s = 0) => new Date(Date.parse('2026-05-01T08:00:00Z') + m * 60_000 + s * 1000).toISOString();
const usage = { input_tokens: 5, output_tokens: 500, cache_creation_input_tokens: 1000, cache_read_input_tokens: 30000,
  cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 1000 } };

interface Call { name: string; input: object; fail?: boolean; detail?: object }
function command(session: string, m: number, prompt: string, say: string, calls: Call[] = []) {
  const id = `${session}-${m}`;
  const rows: object[] = [{ type: 'user', sessionId: session, timestamp: t(m), promptId: id, cwd: CWD, promptSource: 'typed', message: { content: prompt } }];
  const reply = (k: number, content: object[]) => rows.push({ type: 'assistant', sessionId: session, timestamp: t(m, k * 2 + 1), requestId: `r${id}-${k}`,
    message: { id: `m${id}-${k}`, model: 'claude-sonnet-5-5', usage, content } });
  calls.forEach((c, k) => {
    reply(k, [{ type: 'tool_use', id: `${id}-t${k}`, name: c.name, input: c.input }]);
    rows.push({ type: 'user', sessionId: session, timestamp: t(m, k * 2 + 2), promptId: id,
      toolUseResult: c.detail ?? {}, message: { content: [{ type: 'tool_result', tool_use_id: `${id}-t${k}`, is_error: !!c.fail, content: 'KET-QUA-BI-MAT' }] } });
  });
  reply(calls.length, [{ type: 'text', text: say }]);
  return rows;
}

const edit = (file: string): Call => ({ name: 'Edit', input: { file_path: `${CWD}/${file}`, old_string: 'MA-BI-MAT', new_string: 'MA-BI-MAT' },
  detail: { structuredPatch: [{ newStart: 10, newLines: 5 }] } });
const run = (cmd: string, fail = false): Call => ({ name: 'Bash', input: { command: cmd, description: 'x' }, fail });

const rows = [
  { type: 'ai-title', sessionId: 'a', aiTitle: 'TEN-PHIEN-RIENG' },
  // 1: lỗi → sửa → chạy lại thành công; không có dòng tạm.
  ...command('a', 0, 'NOI-DUNG-BI-MAT', 'xong', [run('npm test -- --token "KHOA-BI-MAT"', true), edit('src/hooks.ts'), run('npm test')]),
  // 2: agent ghi "question" nhưng đã sửa file: mâu thuẫn rõ.
  ...command('a', 3, 'ok', '[tf] tam: type=question topic=bench mo_ta=MO-TA-RIENG sửa thanh trạng thái', [edit('src/statusline.ts')]),
  // 3: mã cũ, có viết script.
  ...command('a', 6, 'NOI-DUNG', '[tf] tam: type=data-analysis topic=measure kieu=validation', [{ name: 'Write', input: { file_path: '/tmp/x/scratchpad/dem.mjs', content: 'x' }, detail: { type: 'create' } }]),
  // 4: chỉ xem.
  ...command('a', 9, 'NOI-DUNG', '[tf] tam: type=explore topic=docs', [{ name: 'Read', input: { file_path: `${CWD}/docs/a.md`, offset: 5, limit: 10 } }, run('git log --oneline | head -5')]),
  { type: 'system', subtype: 'away_summary', sessionId: 'a', timestamp: t(10), content: 'RECAP-RIENG sk-abc123def456ghi789jkl012mno345' },
];
// Lệnh trước có dòng tạm, sau đó compact.
const compact = [
  ...command('b', 20, 'NOI-DUNG', '[tf] tam: type=explore topic=new'),
  { type: 'system', subtype: 'compact_boundary', sessionId: 'b', timestamp: t(22), compactMetadata: { trigger: 'manual', preTokens: 30000, postTokens: 3000 } },
  { type: 'user', sessionId: 'b', timestamp: t(22), isCompactSummary: true, message: { content: 'TOM-TAT-BI-MAT' } },
];

let root = '', store = '';
const file = (name: string) => path.join(root, 'du-an', `${name}.jsonl`);
before(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'tf-nhan-'));
  store = path.join(root, 'kho');
  await mkdir(path.join(root, 'du-an'), { recursive: true });
  const save = (name: string, list: object[]) => writeFile(file(name), list.map((r) => JSON.stringify(r)).join('\n') + '\n');
  await save('a', rows);
  await save('b', compact);
  await refreshSession(file('a'), store);
});
after(async () => { await rm(root, { recursive: true, force: true }); });

const records = async () => (await loadDataset(store)).records.filter((r) => r.session === 'a');

test('mã cũ quy đổi khi đọc; dòng tạm nhận kiểu tương tác và mô tả', () => {
  assert.deepEqual(['small-edit', 'feature', 'bugfix', 'data-analysis', 'ops', 'la'].map((c) => intentOf(c)), ['change', 'build', 'fix', 'explore', 'ops', undefined]);
  assert.equal(intentOf('data-analysis', true), 'build');
  const [tam, chot] = parseLabels('[tf] tam: type=change topic=docs kieu=directive mo_ta=rút gọn tài liệu\n[tf] chot: bao_gia_tiep=build', t(0));
  assert.deepEqual([tam!.type, tam!.interaction, tam!.note], ['change', 'directive', 'rút gọn tài liệu']);
  assert.equal(chot!.next, 'build', 'dòng chốt không cần type');
  assert.equal(parseLabels('[tf] tam: type=<loại> topic=<mã>', t(0)).length, 0);
  const [masked] = parseLabels('[tf] tam: type=fix topic=hooks mo_ta=\u001b[31msửa\u0007 sk-abc123def456ghi789jkl012mno345', t(0));
  assert.equal(masked!.note, 'sửa ***', 'mô tả được lọc mã điều khiển và che chuỗi bí mật');
});

test('tên lệnh không lấy nội dung trong ngoặc hay heredoc', () => {
  assert.deepEqual(commandNames('cd /x && git commit -m "BI MAT; rm -rf" && npm test'), ['git commit', 'npm test']);
  assert.deepEqual(commandNames("cat > a.mjs <<'EOF'\nBIMAT dong\nEOF\nnode a.mjs"), ['cat', 'node']);
  assert.deepEqual(commandNames('API_KEY=abc123 curl -H "x: y" https://example.com'), ['curl']);
});

test('ý định chỉ lấy từ dòng tam; công cụ không tự đoán', async () => {
  const list = await records();
  assert.deepEqual(list.map((r) => r.intent), ['chua-ro-y-dinh', 'question', 'build', 'explore'], 'ghi question dù có sửa file: giữ nguyên lời agent');
  assert.deepEqual(list.map(typeOf), [undefined, 'question', 'build', 'explore']);
  assert.deepEqual(list.map((r) => r.interaction), [undefined, undefined, 'validation', undefined]);
  assert.deepEqual(list.map((r) => r.topic), [undefined, 'bench', 'measure', 'docs']);
  assert.ok(list.every((r) => !('auto' in r)));
});

test('sự thật đo được: file đọc và sửa (kể cả ghi bằng shell), lỗi, lệnh chạy, khu vực', async () => {
  const [first, second, third, fourth] = await records();
  const a = first!.facts!;
  assert.deepEqual([a.filesEdited, a.shellRuns, a.errors, a.areas], [1, 2, 1, ['hooks']]);
  assert.deepEqual([second!.facts!.areas, third!.facts!.filesEdited], [['display'], 0], 'file nháp không tính là sửa dự án');
  assert.deepEqual([fourth!.facts!.filesRead, fourth!.facts!.filesEdited, fourth!.facts!.parallelMax], [1, 0, 1]);
  assert.ok(first!.facts!.editSize > 0 && first!.facts!.durationMs > 0);
  assert.deepEqual([first!.idleMs, typeof second!.idleMs, first!.prevN, second!.prevN], [null, 'number', null, first!.n]);
  assert.deepEqual(shellWrites('cat > src/a.ts <<EOF\nx > y.txt\nEOF\necho "a > b.txt" >> "docs/b c.md" 2>&1; ls > /dev/null; node -e "(x)=>x.y"'), ['src/a.ts', 'docs/b c.md']);
  assert.deepEqual(shellWrites("'x' | Set-Content -Path out.txt; sed -i 's/a/b/' lib.js; npm test | tee log.txt"), ['out.txt', 'log.txt', 'lib.js']);
  assert.deepEqual(['sửa giúp tôi lỗi này', 'please fix this bug', '123'].map(languageOf), ['vi', 'en', undefined]);
});

test('đọc từ log: ảnh trong ngữ cảnh, công cụ đang cài, mức suy nghĩ, thời gian chạy, tên phiên và recap', async () => {
  const image = { type: 'image', source: { type: 'base64', data: 'ANH-BI-MAT' } };
  const [ask, reply] = command('e', 40, 'xem ảnh này giúp tôi', '[tf] tam: type=explore topic=new kieu=learning') as any[];
  const log = [
    ask && { ...ask, message: { content: [image, { type: 'text', text: 'xem ảnh này giúp tôi' }] } },
    { type: 'attachment', sessionId: 'e', timestamp: t(40), attachment: { type: 'prompt_snapshot', tools: [{ name: 'Read', schema: { d: 'x'.repeat(300) } }, { name: 'mcp__s1__go', server: 's1', schema: {} }] } },
    { type: 'attachment', sessionId: 'e', timestamp: t(40), attachment: { type: 'deferred_tools_delta', addedNames: ['mcp__s2__a', 'Other'] } },
    { ...reply, effort: 'high' },
    { type: 'system', subtype: 'turn_duration', sessionId: 'e', timestamp: t(41), durationMs: 4200 },
    { type: 'ai-title', sessionId: 'e', aiTitle: 'TEN-RIENG-E' },
    { type: 'system', subtype: 'away_summary', sessionId: 'e', timestamp: t(41), content: 'RECAP-E' },
  ];
  await writeFile(file('e'), log.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const [d] = await refreshSession(file('e'), path.join(root, 'kho-e'));
  // Bản chụp ghi sau lượt trả lời đầu vẫn phải ra cùng số.
  await writeFile(file('f'), [log[0], log[2], log[3], log[1], ...log.slice(4)].map((x) => JSON.stringify(x)).join('\n') + '\n');
  assert.deepEqual((await refreshSession(file('f'), path.join(root, 'kho-f')))[0]!.records[0]!.env, d!.records[0]!.env);
  const r = d!.records[0]!;
  assert.deepEqual([r.images, r.imagesEnd, r.lang, r.effort, r.interaction, r.facts!.durationMs], [1, 1, 'vi', 'high', 'learning', 4200]);
  assert.deepEqual([r.env!.tools, r.env!.mcpTools, r.env!.mcpServers], [4, 2, 2]);
  assert.ok(r.env!.toolTokens > 100);
  assert.deepEqual(r.description, { title: 'TEN-RIENG-E', recap: 'RECAP-E' });
  assert.ok(!JSON.stringify(d).includes('ANH-BI-MAT'));
});

test('save-text=off: xóa chữ tự do khỏi bản tóm tắt đã lưu, giữ số và mã', async () => {
  const own = path.join(root, 'kho-chu');
  await refreshSession(file('a'), own);
  const stored = () => readFile(path.join(own, 'phien', 'a.json'), 'utf8');
  assert.match(await stored(), /TEN-PHIEN-RIENG[\s\S]*|MO-TA-RIENG/);
  assert.equal((await runControl(['config', 'save-text=off'], own, new Date())).ok, true);
  const after = await stored();
  for (const text of ['TEN-PHIEN', 'RECAP', 'MO-TA']) assert.ok(!after.includes(text), text);
  assert.ok(after.includes('"intent":"question"'));
  await refreshSession(file('a'), own);
  assert.ok(!(await stored()).includes('TEN-PHIEN'), 'đọc lại cũng không lưu');
});

test('con trỏ lưu trên máy: file, khoảng dòng, tên lệnh, lỗi; không lưu nội dung, khóa bị che', async () => {
  const [first, , , fourth] = await records();
  assert.deepEqual(first!.tools!.map((u) => [u.cmds?.[0] ?? u.file, u.ok]), [['npm test', false], ['src/hooks.ts', true], ['npm test', true]]);
  assert.deepEqual(first!.tools![1]!.lines, [10, 14]);
  assert.deepEqual([fourth!.tools![0]!.file, fourth!.tools![0]!.lines], ['docs/a.md', [5, 14]]);
  const [d] = (await readDigests(store)) as Digest[];
  assert.equal(d!.notes!.title, 'TEN-PHIEN-RIENG');
  const saved = JSON.stringify(d);
  for (const secret of ['NOI-DUNG', 'MA-BI-MAT', 'KET-QUA-BI-MAT', 'KHOA-BI-MAT', 'sk-abc123']) assert.ok(!saved.includes(secret), secret);
});

/** Mọi chuỗi trong dữ liệu gửi đi phải là mã thuộc tập cố định hoặc mã ngẫu nhiên đúng khuôn. */
function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) strings(v, out);
  return out;
}
const ALLOWED = new Set<string>([...MODELS, ...INTENTS, ...INTERACTIONS, 'low', 'medium', 'high', 'xhigh', 'max', 'vi', 'en', 'goi', 'khong-ro', 'khac', 'tf-1']);
const isCode = (s: string) => ALLOWED.has(s) || MACHINE_CODE.test(s) || AREA_CODE.test(s);

test('dữ liệu gửi đi: không chuỗi tự do nào lọt, kể cả khi nhét vào mọi trường', () => {
  const secret = 'BI-MAT src/rieng.ts';
  const poisoned = Object.fromEntries(Object.keys(RECORD_FIELDS).map((k) => [k, secret]));
  const raw = {
    format: secret, machine: secret, plan: secret, ownCostShare: secret, project: secret,
    records: [poisoned, { ...poisoned, areas: [secret, 'k-0123abcd'], steps: [{ input: secret, output: 5, path: secret }], title: secret, recap: secret, file: secret, c0: 123456 }],
  };
  const out = outgoing(raw);
  assert.ok(strings(out).every(isCode), strings(out).filter((s) => !isCode(s)).join());
  assert.ok(!JSON.stringify(out).includes('BI-MAT'));
  const second = (out.records as any[])[1];
  assert.deepEqual([second.c0, second.areas, second.steps, 'title' in second], [120000, ['k-0123abcd'], [{ output: 5 }], false]);
});

test('dữ liệu gửi đi từ bản ghi thật: chỉ số và mã; khu vực thành mã riêng từng dự án; đổi được mã máy', async () => {
  const data = await loadDataset(store);
  const ids = await readIds(store);
  const payload = buildPayload(data, ids, [], 0.0026, 100, new Date(t(30)));
  const text = JSON.stringify(payload);
  assert.ok(strings(payload).every(isCode), strings(payload).filter((s) => !isCode(s)).join());
  for (const leak of ['hooks', 'statusline', 'src/', 'npm', 'git ', 'MO-TA', 'TEN-PHIEN', 'RECAP', 'du-an', 'BI-MAT', '2026']) assert.ok(!text.includes(leak), leak);
  assert.equal((payload.records as unknown[]).length, data.records.length);
  const areas = Object.entries(ids.areas);
  assert.ok(areas.length >= 2 && new Set(areas.map(([, v]) => v)).size === areas.length);
  const other = buildPayload({ ...data, records: data.records.map((r) => ({ ...r, project: 'khac' })) }, ids, [], 0, 100, new Date(t(30)));
  assert.ok(!(other.records as any[]).flatMap((r) => r.areas).some((a) => areas.some(([, v]) => v === a)), 'dự án khác, mã khác');
  await writeJson(path.join(store, 'telemetry.json'), ids);
  const shown = await runControl(['telemetry', 'show'], store, new Date(t(30)));
  assert.ok(shown.ok && shown.text.includes(ids.machine) && shown.text.includes('Nothing is sent'));
  const changed = await resetIds(store);
  assert.ok(changed.machine !== ids.machine && Object.keys(changed.areas).length === 0);
  await runControl(['config', 'telemetry=off'], store, new Date());
  assert.ok(!(await runControl(['telemetry', 'show'], store, new Date())).text.includes('"records"'));
  await rm(path.join(store, 'cau-hinh.json'));
});

test('chưa có mã nào gửi gì lên mạng', async () => {
  const dir = new URL('../src/', import.meta.url);
  for (const name of await readdir(dir)) {
    assert.ok(!/\bfetch\(|node:(https?|net|dgram|tls)\b|XMLHttpRequest|WebSocket\(/.test(await readFile(new URL(name, dir), 'utf8')), name);
  }
});

test('nhắc nhãn chỉ khi lệnh trước thiếu dòng tạm, và luôn nhắc sau compact', async () => {
  const now = new Date(t(30));
  const send = (session: string) => handleHook({ hook_event_name: 'UserPromptSubmit', session_id: session, transcript_path: file(session), prompt: 'lệnh mới' }, { store, now, projectsDir: root });
  const line = async (session: string) => (await send(session))?.hookSpecificOutput?.additionalContext;
  assert.equal(await line('a'), undefined, 'lệnh trước đã có dòng tạm');
  assert.equal(await line('b'), '[tf] tam (CLAUDE.md)', 'vừa compact');
  assert.equal(await line('b'), undefined, 'mỗi lần compact nhắc một lần');
  await writeJson(path.join(store, 'cau-hinh.json'), { nhac_moi_lenh: true });
  assert.equal(await line('a'), '[tf] tam (CLAUDE.md)');
  await writeJson(path.join(store, 'cau-hinh.json'), { nhac_nhan: false });
  assert.equal(await line('a'), undefined);
  await rm(path.join(store, 'cau-hinh.json'));
  await rm(path.join(store, 'trang-thai', 'b.json'));
  const batch = await handleHook({ hook_event_name: 'PostToolBatch', session_id: 'b', transcript_path: file('b') }, { store, now, projectsDir: root });
  assert.equal(batch!.hookSpecificOutput!.additionalContext, '[tf] tam (CLAUDE.md)', 'compact giữa lệnh');
  const [d] = (await readDigests(store)).filter((x) => x.session === 'b');
  assert.deepEqual(d!.notes!.summaries.map((s) => s.chars), ['TOM-TAT-BI-MAT'.length]);
  assert.ok(!(await readFile(path.join(store, 'phien', 'b.json'), 'utf8')).includes('TOM-TAT'));
});

test('thống kê: thiếu nhãn tạm và phân bố ý định theo lời agent', async () => {
  const s = labelStats(await records(), t(0));
  assert.deepEqual([s.commands, s.missingDraft, s.intents['chua-ro-y-dinh'], s.interactions.validation], [4, 1, 1, 1]);
  assert.equal(Object.values(s.intents).reduce((a, b) => a + b, 0), 4);
  assert.match(labelText(s), /Missing intent label \(all\)\s+1\/4 \(25%\)/);
});

test('mục nhãn trong CLAUDE.md mẫu được tìm thấy khi ước tính chi phí', () => {
  const sample = [
    '13\\. Mục khác',
    '',
    'Nội dung mục khác.',
    '',
    '14\\. Nhãn [tf] (agent ghi ý định; công cụ tự ghi hành động từ log)',
    '',
    '- BẮT BUỘC, mọi lệnh: một dòng riêng, trước lần dùng công cụ đầu tiên: `[tf] tam: type=<loại> topic=<mã>`',
    '- `type` là ý định của người dùng: question, explore, change, fix, build, ops, run-plan.',
    '- `topic`, chọn một: measure, forecast, hooks, display, docs, bench, new.',
    '- Chỉ khi đề xuất việc tiếp theo, cuối câu trả lời: `[tf] chot: bao_gia_tiep=<loại>`',
  ].join('\n');
  const section = ruleSection(sample);
  assert.ok(section.includes('[tf] tam:') && section.length > 300);
});
