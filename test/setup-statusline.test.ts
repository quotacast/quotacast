import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runControl } from '../src/control.ts';
import { handleHook } from '../src/hooks.ts';
import {
  buildStatusLineCommand,
  defaultCliPath,
  isQuotacastStatusLine,
  removeStatusLine,
  setupStatusLine,
} from '../src/setup-statusline.ts';

const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));

test('setup-statusline (1): chưa có thư mục/file settings.json -> tự tạo mới định dạng 2 dấu cách', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'tf-sl-new-'));
  try {
    const settingsFile = path.join(root, '.claude', 'settings.json');
    const res = await setupStatusLine('en', { settingsFile });
    assert.equal(res.ok, true);
    assert.match(res.text, /Configured quotacast statusLine/);

    const raw = await readFile(settingsFile, 'utf8');
    assert.ok(raw.includes('\n  "statusLine": {\n'), 'phải thụt lề 2 dấu cách gọn gàng');
    const parsed = JSON.parse(raw);
    assert.deepEqual(parsed, {
      statusLine: { type: 'command', command: buildStatusLineCommand(defaultCliPath()) },
    });

    // Chạy lại lần hai -> báo đã cài sẵn.
    const again = await setupStatusLine('vi', { settingsFile });
    assert.equal(again.ok, true);
    assert.match(again.text, /đã được cài đúng sẵn/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('setup-statusline (2): file đã có sẵn các khóa khác -> thêm statusLine không làm mất khóa cũ', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'tf-sl-keep-'));
  try {
    const settingsFile = path.join(root, 'settings.json');
    const initial = { model: 'claude-sonnet-5-5', permissions: { allow: ['Read'] }, env: { FOO: '1' } };
    await writeFile(settingsFile, JSON.stringify(initial, null, 2), 'utf8');

    const res = await setupStatusLine('en', { settingsFile, cliPath: '/opt/quotacast/src/cli.ts' });
    assert.equal(res.ok, true);
    const parsed = JSON.parse(await readFile(settingsFile, 'utf8'));
    assert.equal(parsed.model, 'claude-sonnet-5-5');
    assert.deepEqual(parsed.permissions, { allow: ['Read'] });
    assert.deepEqual(parsed.env, { FOO: '1' });
    assert.deepEqual(parsed.statusLine, {
      type: 'command',
      command: 'node "/opt/quotacast/src/cli.ts" log-quota',
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('setup-statusline (3): đã có statusLine của quotacast đường dẫn cũ -> tự cập nhật sang đường dẫn mới', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'tf-sl-upd-'));
  try {
    const settingsFile = path.join(root, 'settings.json');
    await writeFile(settingsFile, JSON.stringify({
      theme: 'dark',
      statusLine: { type: 'command', command: 'node "/old/cache/quotacast/0.0.9/src/cli.ts" log-quota' },
    }, null, 2), 'utf8');

    const res = await setupStatusLine('vi', { settingsFile, cliPath: '/new/cache/quotacast/0.1.0/src/cli.ts' });
    assert.equal(res.ok, true);
    assert.match(res.text, /Đã cập nhật đường dẫn statusLine/);

    const parsed = JSON.parse(await readFile(settingsFile, 'utf8'));
    assert.equal(parsed.theme, 'dark');
    assert.equal(parsed.statusLine.command, 'node "/new/cache/quotacast/0.1.0/src/cli.ts" log-quota');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('setup-statusline (4): đã có statusLine của công cụ khác -> tuyệt đối KHÔNG ghi đè, giữ nguyên file và in dòng mẫu', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'tf-sl-other-'));
  try {
    const settingsFile = path.join(root, 'settings.json');
    const original = JSON.stringify({
      statusLine: { type: 'command', command: 'bash ~/.claude/my-custom-statusline.sh' },
      keepMe: true,
    }, null, 2) + '\n';
    await writeFile(settingsFile, original, 'utf8');

    const resEn = await setupStatusLine('en', { settingsFile, cliPath: '/opt/quotacast/src/cli.ts' });
    assert.equal(resEn.ok, false);
    assert.match(resEn.text, /already has a statusLine from another tool/);
    assert.ok(resEn.text.includes('"statusLine": {"type":"command","command":"node \\"/opt/quotacast/src/cli.ts\\" log-quota"}'));
    assert.equal(await readFile(settingsFile, 'utf8'), original, 'file gốc phải giữ nguyên từng byte');

    const resVi = await setupStatusLine('vi', { settingsFile, cliPath: '/opt/quotacast/src/cli.ts' });
    assert.equal(resVi.ok, false);
    assert.match(resVi.text, /công cụ khác nên quotacast không ghi đè/);
    assert.equal(await readFile(settingsFile, 'utf8'), original);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('setup-statusline & remove-statusline (5): file JSON lỗi cú pháp -> báo lỗi an toàn, không ghi đè file', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'tf-sl-badjson-'));
  try {
    const settingsFile = path.join(root, 'settings.json');
    const broken = '{ "model": "sonnet", broken json ';
    await writeFile(settingsFile, broken, 'utf8');

    const sEn = await setupStatusLine('en', { settingsFile });
    assert.equal(sEn.ok, false);
    assert.match(sEn.text, /invalid JSON/);
    assert.equal(await readFile(settingsFile, 'utf8'), broken);

    const rVi = await removeStatusLine('vi', { settingsFile });
    assert.equal(rVi.ok, false);
    assert.match(rVi.text, /JSON không hợp lệ/);
    assert.equal(await readFile(settingsFile, 'utf8'), broken);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('setup-statusline (6): đường dẫn chứa khoảng trắng (Windows & POSIX) được bọc ngoặc kép an toàn', () => {
  const winCmd = buildStatusLineCommand('C:\\Users\\Jane Doe\\My Plugins\\quotacast\\src\\cli.ts');
  assert.equal(winCmd, 'node "C:/Users/Jane Doe/My Plugins/quotacast/src/cli.ts" log-quota');
  assert.equal(isQuotacastStatusLine({ type: 'command', command: winCmd }), true);

  const posixCmd = buildStatusLineCommand('/Users/jane doe/Library/Application Support/quotacast/src/cli.ts');
  assert.equal(posixCmd, 'node "/Users/jane doe/Library/Application Support/quotacast/src/cli.ts" log-quota');
  assert.equal(isQuotacastStatusLine({ type: 'command', command: posixCmd }), true);

  // Nhận diện tên phụ cũ và không bắt nhầm công cụ khác.
  assert.equal(isQuotacastStatusLine({ type: 'command', command: 'node "C:\\dev\\quotacast\\src\\cli.ts" ghi-han-muc' }), true);
  assert.equal(isQuotacastStatusLine({ type: 'command', command: 'npx ccstatusline' }), false);
  assert.equal(isQuotacastStatusLine({ type: 'command', command: 'node "/opt/other/cli.ts" status' }), false);

  // Đường dẫn CLI mặc định tự khớp đuôi theo bản nguồn (.ts) hoặc bản build dist (.js).
  assert.ok(defaultCliPath().endsWith(`${path.sep}src${path.sep}cli.ts`));
  const distUrl = pathToFileURL(path.resolve('dist', 'setup-statusline.js')).href;
  assert.ok(defaultCliPath(distUrl).endsWith(`${path.sep}dist${path.sep}cli.js`));
});

test('remove-statusline (7) + nối /tf & CLI: chỉ xóa statusLine của quotacast, giữ nguyên của công cụ khác', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'tf-sl-rm-'));
  const store = await mkdtemp(path.join(tmpdir(), 'tf-sl-store-'));
  try {
    const settingsFile = path.join(root, 'settings.json');
    // 1. Chưa có file -> ok, không tạo file rác.
    const empty = await removeStatusLine('en', { settingsFile });
    assert.equal(empty.ok, true);
    assert.match(empty.text, /No statusLine setting found/);

    // 2. Có statusLine của công cụ khác -> từ chối xóa, giữ nguyên file.
    const foreign = JSON.stringify({ statusLine: { type: 'command', command: 'python3 ~/status.py' }, keep: 1 }, null, 2) + '\n';
    await writeFile(settingsFile, foreign, 'utf8');
    const keepOther = await removeStatusLine('en', { settingsFile });
    assert.equal(keepOther.ok, false);
    assert.match(keepOther.text, /belongs to another tool/);
    assert.equal(await readFile(settingsFile, 'utf8'), foreign);

    // 3. Qua runControl + /tf hook + CLI (dùng CLAUDE_CONFIG_DIR cô lập vào thư mục tạm).
    const claudeDir = path.join(root, 'isolated-claude');
    const isoSettings = path.join(claudeDir, 'settings.json');
    const rSetup = await runControl(['setup-statusline'], store, new Date(), { settingsFile: isoSettings });
    assert.equal(rSetup.ok, true);
    assert.equal(isQuotacastStatusLine(JSON.parse(await readFile(isoSettings, 'utf8')).statusLine), true);

    const rRemove = await runControl(['remove-statusline'], store, new Date(), { settingsFile: isoSettings });
    assert.equal(rRemove.ok, true);
    assert.equal(JSON.parse(await readFile(isoSettings, 'utf8')).statusLine, undefined);

    // 4. Kiểm tra đầu cuối qua CLI và hook /tf với CLAUDE_CONFIG_DIR cô lập.
    const prevDir = process.env.CLAUDE_CONFIG_DIR;
    try {
      process.env.CLAUDE_CONFIG_DIR = claudeDir;
      const hookOut = await handleHook(
        { hook_event_name: 'UserPromptSubmit', session_id: 's1', prompt: '/tf setup-statusline' },
        { store, now: new Date() },
      );
      assert.equal(hookOut?.decision, 'block');
      assert.match(hookOut?.reason ?? '', /Configured quotacast statusLine/);
      assert.equal(isQuotacastStatusLine(JSON.parse(await readFile(isoSettings, 'utf8')).statusLine), true);

      const cliOut = execFileSync(
        process.execPath,
        [cli, 'remove-statusline', '--kho', store],
        { encoding: 'utf8', env: { ...process.env, CLAUDE_CONFIG_DIR: claudeDir } },
      );
      assert.match(cliOut, /Removed quotacast statusLine/);
      assert.equal(JSON.parse(await readFile(isoSettings, 'utf8')).statusLine, undefined);
    } finally {
      if (prevDir === undefined) delete process.env.CLAUDE_CONFIG_DIR;
      else process.env.CLAUDE_CONFIG_DIR = prevDir;
    }
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(store, { recursive: true, force: true });
  }
});
