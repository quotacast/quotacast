import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));

test('cli: --help và lỗi tham số hỗ trợ đúng en (mặc định) và vi (qua cấu hình)', async () => {
  const enStore = await mkdtemp(path.join(tmpdir(), 'tf-cli-lang-en-'));
  const viStore = await mkdtemp(path.join(tmpdir(), 'tf-cli-lang-vi-'));
  try {
    await writeFile(path.join(viStore, 'cau-hinh.json'), JSON.stringify({ ngon_ngu: 'vi' }), 'utf8');

    // 1. --help: mặc định en, đổi cấu hình sang vi thì in HELP_VI.
    const helpEn = execFileSync(process.execPath, [cli, '--help', '--kho', enStore], { encoding: 'utf8' });
    assert.match(helpEn, /^quotacast: token usage & quota forecast/);
    assert.match(helpEn, /setup-statusline\s+add or update quotacast statusLine/);

    const helpVi = execFileSync(process.execPath, [cli, '--help', '--kho', viStore], { encoding: 'utf8' });
    assert.match(helpVi, /^quotacast: bảng chi phí token/);
    assert.match(helpVi, /setup-statusline\s+tự thêm statusLine/);

    // 2. Sai cờ / lỗi parseArgs (khối catch ngoài cùng): Error: vs Lỗi:.
    const badFlagEn = spawnSync(process.execPath, [cli, '--kho', enStore, '--unknown-flag'], { encoding: 'utf8' });
    assert.equal(badFlagEn.status, 1);
    assert.match(badFlagEn.stderr, /^Error: /);

    const badFlagVi = spawnSync(process.execPath, [cli, '--kho', viStore, '--unknown-flag'], { encoding: 'utf8' });
    assert.equal(badFlagVi.status, 1);
    assert.match(badFlagVi.stderr, /^Lỗi: /);

    // 3. Lệnh không hợp lệ -> in bảng help đúng ngôn ngữ.
    const badCmdEn = spawnSync(process.execPath, [cli, 'khong-ton-tai', '--kho', enStore], { encoding: 'utf8' });
    assert.equal(badCmdEn.status, 1);
    assert.match(badCmdEn.stderr, /^quotacast: token usage & quota forecast/);

    const badCmdVi = spawnSync(process.execPath, [cli, 'khong-ton-tai', '--kho', viStore], { encoding: 'utf8' });
    assert.equal(badCmdVi.status, 1);
    assert.match(badCmdVi.stderr, /^quotacast: bảng chi phí token/);
  } finally {
    await rm(enStore, { recursive: true, force: true });
    await rm(viStore, { recursive: true, force: true });
  }
});
