import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { current, parseStatus, readSamples, saveSample } from '../src/limits.ts';

const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const NOW = new Date('2026-12-03T10:00:00Z');
const later = (hours: number) => Math.floor(NOW.getTime() / 1000) + hours * 3600;

const input = (used: number, resets = later(3)) => JSON.stringify({
  session_name: 'BI-MAT', cwd: '/BI-MAT', transcript_path: '/BI-MAT.jsonl',
  rate_limits: { five_hour: { used_percentage: used, resets_at: resets }, seven_day: { used_percentage: 12, resets_at: later(100) } },
});

async function withStore(run: (dir: string) => void | Promise<void>) {
  const dir = mkdtempSync(path.join(tmpdir(), 'tf-'));
  try { await run(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('chỉ trích con số hạn mức, bỏ mọi thứ khác', () => {
  assert.deepEqual(parseStatus('﻿' + input(23.5), NOW), {
    time: NOW.toISOString(),
    fiveHour: { used: 23.5, resetsAt: later(3) },
    sevenDay: { used: 12, resetsAt: later(100) },
  });
});

test('thiếu hoặc hỏng dữ liệu thì không có mẫu', () => {
  for (const bad of ['', 'không phải json', 'null', '{}', '{"rate_limits":{}}',
    '{"rate_limits":{"five_hour":{"used_percentage":"5","resets_at":1}}}']) {
    assert.equal(parseStatus(bad, NOW), null, bad);
  }
});

test('chỉ ghi khi có tin mới; số cũ từ phiên khác không đè số mới', () => withStore(async (dir) => {
  const save = (used: number, resets?: number) => saveSample(dir, parseStatus(input(used, resets), NOW)!);
  assert.equal(await save(20), true);
  assert.equal(await save(20), false);
  assert.equal(await save(15), false);
  assert.equal(await save(30), true);
  assert.equal(current(await readSamples(dir), 'fiveHour', NOW)!.used, 30);
  assert.equal(await save(2, later(8)), true);
  assert.equal(current(await readSamples(dir), 'fiveHour', NOW)!.used, 2);
}));

test('cửa sổ đã qua giờ đặt lại thì không dùng', () => {
  const sample = parseStatus(input(90, later(1)), NOW)!;
  assert.equal(current([sample], 'fiveHour', new Date(NOW.getTime() + 2 * 3600_000)), undefined);
});

test('dòng ghi dở trong kho được bỏ qua', () => withStore(async (dir) => {
  writeFileSync(path.join(dir, 'han-muc.jsonl'), '{"time":"x"}\n{"time":\n');
  assert.equal((await readSamples(dir)).length, 1);
}));

test('lệnh ghi-han-muc: in một dòng, lưu số, không lưu nội dung', () => withStore((dir) => {
  const future = Math.floor(Date.now() / 1000) + 3600;
  const run = (command: string, stdin = '') =>
    execFileSync(process.execPath, [cli, command, '--kho', dir], { input: stdin, encoding: 'utf8' });
  // Bỏ mã màu của thanh trạng thái trước khi so.
  const line = run('ghi-han-muc', input(34, future)).replace(/\u001b\[\d+m/g, '');
  assert.match(run('log-quota', input(34, future)), /5h 34%/, 'tên tiếng Anh');
  assert.match(run('quota'), /66% left/);
  assert.match(line, /^5h 34% \(resets \d\d:\d\d\)/);
  assert.equal(line.trim().split('\n').length, 1);
  assert.doesNotMatch(line + readFileSync(path.join(dir, 'han-muc.jsonl'), 'utf8'), /BI-MAT/);
  assert.match(run('han-muc'), /34% used, 66% left/);
  assert.match(run('ghi-han-muc', 'rác'), /34%/);
}));

test('chưa có số nào thì nói rõ', () => withStore((dir) => {
  const run = (command: string) => execFileSync(process.execPath, [cli, command, '--kho', dir], { input: '{}', encoding: 'utf8' });
  assert.match(run('ghi-han-muc'), /no data yet/);
  assert.match(run('han-muc'), /No limit numbers recorded/);
}));
